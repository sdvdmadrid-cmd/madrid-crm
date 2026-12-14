"use client";

import { useEffect, useRef, useState } from "react";
import { buildExtrusionMeshes, sceneBoundsFromMeshes } from "@/lib/cad-geometry-3d";
import { shapePoints, listShapes } from "@/lib/cad-geometry";
import { isBuildingShape } from "@/lib/cad-building";
import { isBedShape, isDeckShape } from "@/lib/cad-outdoor";
import { planPolygonToEnu, planToEnuMeters, INCH_TO_M } from "@/lib/cad-plan-to-enu";
import { apiFetch } from "@/lib/client-auth";
import styles from "./studio/studio.module.css";

/**
 * 3D view:
 * 1) Preferred — Google Photorealistic 3D Tiles (real house) + CAD landscape overlay.
 * 2) Fallback — extruded massing from the 2D plan.
 */
export default function CadView3D({ geometry }) {
  const canvasHostRef = useRef(null);
  const [banner, setBanner] = useState("Cargando vista 3D…");

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let renderer = null;
    let controls = null;
    let resizeObserver = null;
    let animationId = 0;
    let tilesRenderer = null;

    const site = geometry?.site || null;

    (async () => {
      try {
        const THREE = await import("three");
        if (disposed) return;

        let tilesOk = false;
        let tilesMessage = "";
        let clientToken = "";
        if (site?.lat && site?.lng) {
          try {
            const res = await apiFetch("/api/cad/site/tiles3d?status=1", { timeoutMs: 15000 });
            const body = await res.json().catch(() => null);
            tilesOk = Boolean(body?.data?.ok);
            tilesMessage = body?.data?.message || "";
            clientToken = String(body?.data?.clientToken || "").trim();
            if (tilesOk && !clientToken) {
              tilesOk = false;
              tilesMessage = "Map Tiles OK pero falta la llave para el navegador";
            }
          } catch (error) {
            tilesOk = false;
            tilesMessage = error.message || "No se pudo verificar Map Tiles API";
          }
        } else {
          tilesMessage = "Importa un sitio con dirección para ver la casa real en 3D";
        }

        if (disposed) return;

        if (tilesOk) {
          setBanner("Cargando casa real de Google (3D Tiles)…");
          try {
            const ctx = await runGoogleTilesScene(THREE, host, geometry, site, clientToken, {
              isDisposed: () => disposed,
              setBanner,
            });
            renderer = ctx.renderer;
            controls = ctx.controls;
            resizeObserver = ctx.resizeObserver;
            animationId = ctx.animationId;
            tilesRenderer = ctx.tiles;
            host.__cad3dStop = ctx.stop;
            setBanner("3D Google · conectando Photorealistic Tiles…");
            return;
          } catch (error) {
            console.error("[cad-3d] google tiles failed", error);
            window.__cad3dLastError = String(error?.message || error);
            setBanner(`3D Google falló: ${error.message || "error"}. Usando vista simplificada.`);
          }
        } else {
          setBanner(`3D simplificado · ${tilesMessage}`);
        }

        const ctx = await runMassingScene(THREE, host, geometry, { isDisposed: () => disposed });
        renderer = ctx.renderer;
        controls = ctx.controls;
        resizeObserver = ctx.resizeObserver;
        animationId = ctx.animationId;
        host.__cad3dStop = ctx.stop;
      } catch (error) {
        console.error("[cad-3d] fatal", error);
        window.__cad3dLastError = String(error?.message || error);
        setBanner(`No se pudo abrir el 3D: ${error.message || "error"}`);
      }
    })();

    return () => {
      disposed = true;
      try {
        host.__cad3dStop?.();
      } catch {
        /* ignore */
      }
      delete host.__cad3dStop;
      cancelAnimationFrame(animationId);
      resizeObserver?.disconnect();
      if (tilesRenderer) {
        try {
          tilesRenderer.dispose?.();
        } catch {
          /* ignore */
        }
      }
      if (renderer && controls) {
        renderer.domElement.removeEventListener("pointerdown", controls.onPointerDown);
        renderer.domElement.removeEventListener("pointerup", controls.onPointerUp);
        renderer.domElement.removeEventListener("pointermove", controls.onPointerMove);
        renderer.domElement.removeEventListener("wheel", controls.onWheel);
      }
      if (renderer) {
        try {
          renderer.dispose();
        } catch {
          /* ignore */
        }
      }
      host.innerHTML = "";
    };
  }, [geometry]);

  return (
    <div className={styles.view3d} data-testid="cad-view-3d" style={{ position: "relative" }}>
      <div
        data-testid="cad-view-3d-banner"
        style={{
          position: "absolute",
          left: 12,
          top: 12,
          zIndex: 3,
          maxWidth: "72%",
          padding: "6px 10px",
          borderRadius: 6,
          background: "rgba(15,23,42,0.82)",
          color: "#e2e8f0",
          fontSize: 12,
          lineHeight: 1.35,
          pointerEvents: "none",
        }}
      >
        {banner}
      </div>
      <div ref={canvasHostRef} style={{ position: "absolute", inset: 0 }} />
    </div>
  );
}

function buildLandscapeEnuGroup(THREE, geometry, site) {
  const group = new THREE.Group();
  const shapes = listShapes(geometry).filter((s) => !isBuildingShape(s));
  for (const shape of shapes) {
    const pts = shapePoints(shape);
    if (pts.length < 3 && shape.type !== "block") continue;

    if (shape.type === "block" || shape.symbol === "tree") {
      const at = planToEnuMeters(site, shape.x, shape.y, 0);
      const r = Math.max(0.15, (Number(shape.r) || 22) * INCH_TO_M);
      const h = Math.max(1, 48 * INCH_TO_M);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r * 0.7, h, 10),
        new THREE.MeshStandardMaterial({ color: "#22c55e", roughness: 0.9 }),
      );
      mesh.position.set(at.x, h / 2, at.z);
      group.add(mesh);
      continue;
    }

    const enu = planPolygonToEnu(site, pts, 0);
    if (enu.length < 3) continue;
    const shape2d = new THREE.Shape();
    enu.forEach((p, i) => {
      if (i === 0) shape2d.moveTo(p.x, p.z);
      else shape2d.lineTo(p.x, p.z);
    });
    shape2d.closePath();

    let heightM = 0.08;
    let color = "#94a3b8";
    let baseM = 0.02;
    if (isDeckShape(shape)) {
      heightM = Math.max(0.05, (Number(shape.deckHeightIn) || 24) * INCH_TO_M);
      color = "#b8935a";
      baseM = 0.01;
    } else if (isBedShape(shape)) {
      heightM = 0.12;
      color = "#5b3a1e";
    } else if (String(shape.hardscapeRole || "").startsWith("border")) {
      heightM = 0.1;
      color = "#8c3b2a";
    } else if (shape.layerId === "layer-hardscape" || shape.hardscapeGroupId) {
      heightM = 0.06;
      color = shape.color && String(shape.color).startsWith("#") ? shape.color : "#8b9098";
    } else if (shape.siteRole === "property" || shape.type === "drainage") {
      heightM = 0.03;
      color = "#38bdf8";
    } else {
      continue;
    }

    const geo = new THREE.ExtrudeGeometry(shape2d, { depth: heightM, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, baseM, 0);
    group.add(
      new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.85,
          metalness: 0.05,
          transparent: true,
          opacity: 0.92,
        }),
      ),
    );
  }
  return group;
}

async function runGoogleTilesScene(THREE, host, geometry, site, apiToken, { isDisposed, setBanner }) {
  const { TilesRenderer } = await import("3d-tiles-renderer/three");
  const plugins = await import("3d-tiles-renderer/three/plugins");
  const { GoogleCloudAuthPlugin, ReorientationPlugin, TileCompressionPlugin, TilesFadePlugin, GLTFExtensionsPlugin } = plugins;
  const { DRACOLoader } = await import("three/examples/jsm/loaders/DRACOLoader.js");
  const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");

  if (isDisposed()) throw new Error("disposed");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a0b8);

  // Near plane low enough for walking up to the facade; far plane for the neighborhood.
  const camera = new THREE.PerspectiveCamera(60, 1, 0.35, 1600000);
  camera.position.set(55, 35, 55);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setClearColor(0x87a0b8, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.innerHTML = "";
  host.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.35);
  sun.position.set(200, 400, 120);
  scene.add(sun);

  const lat = (Number(site.lat) * Math.PI) / 180;
  const lon = (Number(site.lng) * Math.PI) / 180;
  // Ellipsoid height of ground (m). Midwestern suburbs are often ~200–300 m; site may carry alt.
  const siteAltM = Number(site.alt ?? site.elevation ?? site.heightM);
  const ellipsoHeight = Number.isFinite(siteAltM) ? siteAltM : 240;

  // Embedded GLB JPEGs are exposed as blob: URLs. In this browser fetch(blob:) always fails, so
  // Three's ImageBitmapLoader (used by GLTFLoader) never attaches textures → solid white meshes.
  // Forcing TextureLoader (HTML Image) by hiding createImageBitmap for the lifetime of this view.
  const prevCreateImageBitmap = window.createImageBitmap;
  try {
    // eslint-disable-next-line no-undefined
    delete window.createImageBitmap;
  } catch {
    window.createImageBitmap = undefined;
  }

  const tiles = new TilesRenderer();
  tiles.fetchOptions = { mode: "cors" };
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken, autoRefreshToken: true }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new TilesFadePlugin());
  tiles.registerPlugin(
    new GLTFExtensionsPlugin({
      dracoLoader: new DRACOLoader().setDecoderPath(
        "https://www.gstatic.com/draco/versioned/decoders/1.5.7/",
      ),
    }),
  );
  // Put the origin on the terrain, not the bare ellipsoid (avoids camera sitting under the mesh).
  tiles.registerPlugin(new ReorientationPlugin({ lat, lon, height: ellipsoHeight }));
  tiles.errorTarget = 6;
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  scene.add(tiles.group);

  const landscape = buildLandscapeEnuGroup(THREE, geometry, site);
  scene.add(landscape);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 4, 0);
  // Allow walking up to the facade (~2 m) and street-level pitch.
  controls.minDistance = 2;
  controls.maxDistance = 8000;
  controls.minPolarAngle = 0.05;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  camera.position.set(45, 28, 45);
  controls.update();

  const loadErrors = [];
  tiles.addEventListener("load-error", (event) => {
    const msg = String(event?.error?.message || event?.error || "load-error");
    if (loadErrors.length < 12) loadErrors.push(msg);
    window.__cad3dLastError = msg;
  });
  tiles.addEventListener("tile-error", (event) => {
    const msg = String(event?.error?.message || event?.error || "tile-error");
    if (loadErrors.length < 12) loadErrors.push(msg);
  });

  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const down = new THREE.Vector3(0, -1, 0);
  const from = new THREE.Vector3();
  let framed = false;
  let groundY = 0;

  const frameAboveGround = (y, { close = false } = {}) => {
    groundY = y;
    const eye = close ? 18 : 42;
    const height = close ? 12 : 26;
    controls.target.set(0, y + 2.5, 0);
    camera.position.set(eye, y + height, eye);
    controls.update();
    framed = true;
    landscape.position.y = y;
  };

  const tryFrameFromRaycast = (close = false) => {
    if ((tiles.visibleTiles?.size || 0) < 2) return false;
    from.set(0, 4000, 0);
    raycaster.set(from, down);
    const hits = raycaster.intersectObject(tiles.group, true);
    if (!hits.length) return false;
    frameAboveGround(hits[0].point.y, { close });
    return true;
  };

  const zoomToPointer = (clientX, clientY) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(tiles.group, true);
    if (!hits.length) return false;
    const hit = hits[0].point;
    controls.target.copy(hit);
    const offset = camera.position.clone().sub(controls.target);
    const dist = Math.max(3.5, Math.min(28, offset.length() * 0.35));
    offset.setLength(dist);
    // Prefer a slightly street-level look when zooming in.
    if (offset.y < dist * 0.25) offset.y = dist * 0.35;
    camera.position.copy(controls.target).add(offset);
    controls.update();
    return true;
  };

  const onDblClick = (event) => {
    if (zoomToPointer(event.clientX, event.clientY)) {
      setBanner?.("3D Google · cerca de la casa · rueda para acercar más · doble clic en otro punto");
    }
  };
  renderer.domElement.addEventListener("dblclick", onDblClick);

  tiles.addEventListener("load-tile-set", () => {
    setTimeout(() => {
      // Start close on the property, not the whole neighborhood.
      frameAboveGround(0, { close: true });
    }, 80);
  });

  const resize = () => {
    const w = host.clientWidth || 800;
    const h = host.clientHeight || 600;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    tiles.setResolutionFromRenderer(camera, renderer);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  let animationId = 0;
  let frames = 0;
  let sawVisible = false;
  let refinedFrame = false;
  const tick = () => {
    if (isDisposed()) return;
    animationId = requestAnimationFrame(tick);
    controls.update();
    camera.updateMatrixWorld();
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    try {
      tiles.update();
    } catch (error) {
      if (frames === 0) setBanner?.(`Tiles update: ${error.message || "error"}`);
    }
    frames += 1;

    const visible = tiles.visibleTiles?.size || 0;
    const downloading = tiles.stats?.downloading || 0;
    const parsing = tiles.stats?.parsing || 0;
    const draws = renderer.info?.render?.calls || 0;
    const camDist = camera.position.distanceTo(controls.target);
    // Closer camera → demand finer tiles (lower geometric error target).
    tiles.errorTarget = camDist < 20 ? 2 : camDist < 60 ? 4 : camDist < 150 ? 6 : 10;

    if (!refinedFrame && frames % 45 === 0 && tryFrameFromRaycast(true)) {
      refinedFrame = true;
    }
    if (!framed && frames === 60) frameAboveGround(0, { close: true });

    if (frames % 60 === 0 || !window.__cad3dDebug) {
      let meshes = 0;
      let withMap = 0;
      let withColor = 0;
      let sampleColor = null;
      let sampleName = null;
      tiles.group.traverse((obj) => {
        if (!obj.isMesh || meshes > 40) return;
        meshes += 1;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (!mat) return;
        if (mat.map) withMap += 1;
        if (mat.color) {
          withColor += 1;
          if (!sampleColor) {
            sampleColor = `#${mat.color.getHexString()}`;
            sampleName = mat.type;
          }
        }
      });
      window.__cad3dDebug = {
        frames,
        framed,
        refinedFrame,
        groundY: Math.round(groundY * 10) / 10,
        ellipsoHeight,
        visible,
        downloading,
        parsing,
        draws,
        memory: {
          geoms: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        },
        mats: { meshes, withMap, withColor, sampleColor, sampleName },
        loadErrors: loadErrors.slice(),
        cam: camera.position.toArray().map((n) => Math.round(n)),
        target: controls.target.toArray().map((n) => Math.round(n)),
        landscapeKids: landscape.children.length,
      };
      window.__cad3d = { tiles, camera, controls, scene, renderer };
    }

    if (!sawVisible && visible > 0 && draws > 0) {
      sawVisible = true;
      setBanner?.("3D Google · casa real · rueda acerca · doble clic acerca al punto · Street View en la barra");
    } else if (!sawVisible && frames === 360) {
      setBanner?.(
        `3D Google: visibles ${visible} draws ${draws}${
          loadErrors[0] ? ` · ${loadErrors[0]}` : " · sin mallas aún"
        }`,
      );
    }

    renderer.render(scene, camera);
  };
  tick();

  const stop = () => {
    cancelAnimationFrame(animationId);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener("dblclick", onDblClick);
    controls.dispose();
    try {
      tiles.dispose();
    } catch {
      /* ignore */
    }
    renderer.dispose();
    host.innerHTML = "";
    delete window.__cad3dDebug;
    delete window.__cad3d;
    if (prevCreateImageBitmap) {
      window.createImageBitmap = prevCreateImageBitmap;
    }
  };

  // Synthetic controls object so cleanup in useEffect stays compatible.
  const controlsCompat = {
    onPointerDown: () => {},
    onPointerUp: () => {},
    onPointerMove: () => {},
    onWheel: () => {},
  };

  return { renderer, controls: controlsCompat, resizeObserver, animationId, tiles, stop };
}

async function runMassingScene(THREE, host, geometry, { isDisposed }) {
  const meshes = buildExtrusionMeshes(geometry);
  const bounds = sceneBoundsFromMeshes(meshes);
  const span = Math.max(48, bounds.span);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#1b2a3d");
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 100000);
  camera.position.set(bounds.cx + span * 1.35, span * 1.05, bounds.cy + span * 1.35);
  camera.lookAt(bounds.cx, 0, bounds.cy);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.innerHTML = "";
  host.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.05);
  sun.position.set(span, span * 1.4, span * 0.4);
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(span * 2.4, span * 2.4),
    new THREE.MeshStandardMaterial({ color: "#3b5236", roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(bounds.cx, -0.5, bounds.cy);
  scene.add(ground);

  const group = new THREE.Group();
  for (const mesh of meshes) {
    if (mesh.kind === "ground-photo" || mesh.kind === "meta") continue;
    if (mesh.kind === "trimesh") {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(mesh.positions, 3));
      geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: mesh.color, side: THREE.DoubleSide })));
      continue;
    }
    if (mesh.kind === "cylinder") {
      const geo = new THREE.CylinderGeometry(mesh.r, mesh.r, mesh.heightIn, 14);
      const obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: mesh.color }));
      obj.position.set(mesh.cx, mesh.heightIn / 2, mesh.cy);
      group.add(obj);
      continue;
    }
    if (!mesh.points?.length) continue;
    const shape2d = new THREE.Shape();
    mesh.points.forEach((p, i) => {
      if (i === 0) shape2d.moveTo(p.x, -p.y);
      else shape2d.lineTo(p.x, -p.y);
    });
    shape2d.closePath();
    const geo = new THREE.ExtrudeGeometry(shape2d, { depth: Math.max(0.5, mesh.heightIn), bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    if (mesh.baseIn) geo.translate(0, mesh.baseIn, 0);
    group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: mesh.color, roughness: 0.75 })));
  }
  scene.add(group);

  const state = {
    theta: Math.PI / 4,
    phi: Math.PI / 3.2,
    radius: span * 1.9,
    target: new THREE.Vector3(bounds.cx, 0, bounds.cy),
    dragging: false,
    lastX: 0,
    lastY: 0,
  };
  const placeCamera = () => {
    const sinPhi = Math.sin(state.phi);
    camera.position.set(
      state.target.x + state.radius * sinPhi * Math.cos(state.theta),
      state.target.y + state.radius * Math.cos(state.phi),
      state.target.z + state.radius * sinPhi * Math.sin(state.theta),
    );
    camera.lookAt(state.target);
  };
  placeCamera();

  const onPointerDown = (e) => {
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
  };
  const onPointerUp = () => {
    state.dragging = false;
  };
  const onPointerMove = (e) => {
    if (!state.dragging) return;
    state.theta -= (e.clientX - state.lastX) * 0.01;
    state.phi = Math.min(Math.PI * 0.48, Math.max(0.12, state.phi + (e.clientY - state.lastY) * 0.01));
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    placeCamera();
  };
  const onWheel = (e) => {
    e.preventDefault();
    state.radius = Math.min(span * 6, Math.max(span * 0.35, state.radius * (e.deltaY > 0 ? 1.08 : 0.92)));
    placeCamera();
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

  const resize = () => {
    const w = host.clientWidth || 800;
    const h = host.clientHeight || 600;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  let animationId = 0;
  const tick = () => {
    if (isDisposed()) return;
    animationId = requestAnimationFrame(tick);
    renderer.render(scene, camera);
  };
  tick();

  const controls = { onPointerDown, onPointerUp, onPointerMove, onWheel };
  const stop = () => {
    cancelAnimationFrame(animationId);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("wheel", onWheel);
    renderer.dispose();
    host.innerHTML = "";
  };
  return { renderer, controls, resizeObserver, animationId, stop };
}
