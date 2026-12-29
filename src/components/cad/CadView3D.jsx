"use client";

import { useEffect, useRef, useState } from "react";
import { buildExtrusionMeshes, sceneBoundsFromMeshes } from "@/lib/cad-geometry-3d";
import { shapePoints, listShapes } from "@/lib/cad-geometry";
import { isBuildingShape } from "@/lib/cad-building";
import { isBedShape, isDeckShape } from "@/lib/cad-outdoor";
import { planPolygonToEnu, planToEnuMeters, INCH_TO_M } from "@/lib/cad-plan-to-enu";
import styles from "./studio/studio.module.css";

/**
 * 3D view. With a real address this is Google's photorealistic scan of the house,
 * mounted once per location so drawing edits do not restart the neighborhood.
 * Without an address it falls back to an extruded plan on the aerial photo.
 */
export default function CadView3D({ geometry }) {
  const canvasHostRef = useRef(null);
  const geometryRef = useRef(geometry);
  geometryRef.current = geometry;
  const [banner, setBanner] = useState("Cargando la casa…");
  const site = geometry?.site;
  const siteKey = site?.lat && site?.lng ? `${Number(site.lat).toFixed(5)},${Number(site.lng).toFixed(5)}` : "";

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return undefined;
    let disposed = false;

    (async () => {
      try {
        const THREE = await import("three");
        if (disposed) return;
        let ctx = null;
        if (siteKey && geometryRef.current?.site?.lat) {
          try {
            ctx = await runGoogleTilesScene(THREE, host, geometryRef, geometryRef.current.site, {
              isDisposed: () => disposed,
              setBanner,
            });
          } catch (error) {
            console.error("[cad-3d] tiles", error);
            window.__cad3dLastError = String(error?.message || error);
            setBanner(`No se pudo abrir la casa real: ${error.message || "error"}`);
          }
        }
        if (disposed) {
          ctx?.stop?.();
          return;
        }
        if (!ctx) {
          setBanner(
            geometryRef.current?.site?.imageUrl
              ? "3D · foto del terreno y la casa · arrastra para girar"
              : "3D del diseño · arrastra para girar",
          );
          ctx = await runMassingScene(THREE, host, geometryRef.current, { isDisposed: () => disposed });
        }
        if (disposed) {
          ctx?.stop?.();
          return;
        }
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
      delete host.__cad3dSetOverlay;
      host.innerHTML = "";
    };
    // A located property keeps the same scan while the drawing changes.
    // A drawing with no address still rebuilds the simple massing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, siteKey ? 0 : geometry]);

  useEffect(() => {
    canvasHostRef.current?.__cad3dSetOverlay?.();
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
      {siteKey ? (
        <div
          style={{
            position: "absolute",
            right: 10,
            bottom: 8,
            zIndex: 3,
            color: "#e2e8f0",
            fontSize: 11,
            textShadow: "0 1px 2px rgba(0,0,0,0.8)",
            pointerEvents: "none",
          }}
        >
          3D © Google
        </div>
      ) : null}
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

async function runGoogleTilesScene(THREE, host, geometryRef, site, { isDisposed, setBanner }) {
  const { apiFetch } = await import("@/lib/client-auth");
  setBanner?.("Cargando la casa real…");
  let apiToken = "";
  try {
    const res = await apiFetch("/api/cad/site/tiles3d?fast=1", { timeoutMs: 5000 });
    const body = await res.json();
    apiToken = String(body?.data?.clientToken || "");
    if (!body?.data?.ok || !apiToken) {
      setBanner?.(body?.data?.message || "La casa real de Google no está activa");
      return null;
    }
  } catch (error) {
    setBanner?.("No pude conectar el 3D de Google");
    window.__cad3dLastError = String(error?.message || error);
    return null;
  }
  if (isDisposed()) return null;

  const { TilesRenderer } = await import("3d-tiles-renderer/three");
  const plugins = await import("3d-tiles-renderer/three/plugins");
  const { GoogleCloudAuthPlugin, ReorientationPlugin, TileCompressionPlugin, TilesFadePlugin, GLTFExtensionsPlugin } = plugins;
  const { DRACOLoader } = await import("three/examples/jsm/loaders/DRACOLoader.js");
  const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");

  if (isDisposed()) return null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a0b8);

  // Start above a typical suburb so the first frame already shows the block.
  // A guessed street-level camera falls inside the earth and only the underside shows.
  const camera = new THREE.PerspectiveCamera(50, 1, 0.25, 80000);
  camera.position.set(48, 420, 48);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x87a0b8, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.innerHTML = "";
  host.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 1.15));
  const sun = new THREE.DirectionalLight(0xfff1d6, 0.85);
  sun.position.set(200, 400, 120);
  scene.add(sun);

  const lat = (Number(site.lat) * Math.PI) / 180;
  const lon = (Number(site.lng) * Math.PI) / 180;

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
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken, autoRefreshToken: true, useRecommendedSettings: false }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new TilesFadePlugin());
  tiles.registerPlugin(
    new GLTFExtensionsPlugin({
      dracoLoader: new DRACOLoader().setDecoderPath(
        "https://www.gstatic.com/draco/versioned/decoders/1.5.7/",
      ),
    }),
  );
  // height 0 keeps the origin on the ellipsoid. The mesh sits at real terrain height;
  // the camera is placed on it after a raycast, never at a guessed elevation.
  tiles.registerPlugin(new ReorientationPlugin({ lat, lon, height: 0 }));
  // Coarse enough for a first complete house, then tightened once the camera is on the property.
  tiles.errorTarget = 24;
  // Keep the coarse house on screen while finer tiles arrive, so the mesh does not open holes.
  tiles.displayActiveTiles = true;
  tiles.parseQueue.maxJobs = 8;
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  scene.add(tiles.group);

  const landscape = new THREE.Group();
  scene.add(landscape);
  const clearGroup = (group) => {
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse((obj) => {
        obj.geometry?.dispose?.();
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const material of materials) material?.dispose?.();
      });
    }
  };
  const rebuildOverlay = () => {
    const y = landscape.position.y;
    clearGroup(landscape);
    const next = buildLandscapeEnuGroup(THREE, geometryRef.current, site);
    while (next.children.length) landscape.add(next.children[0]);
    landscape.position.y = y;
  };
  rebuildOverlay();
  host.__cad3dSetOverlay = () => {
    if (isDisposed()) return;
    rebuildOverlay();
  };

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 80, 0);
  controls.minDistance = 55;
  controls.maxDistance = 2500;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 0.85;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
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
  let framedAt = 0;
  let groundY = 0;

  const frameAboveGround = (y) => {
    groundY = y;
    // High oblique. A street-level camera asks for every tile to the horizon
    // and the block stays a blur of floating pieces until they all arrive.
    controls.target.set(0, y + 2, 0);
    camera.position.set(46, y + 72, 46);
    controls.update();
    framed = true;
    framedAt = frames;
    landscape.position.y = y + 0.08;
    tiles.errorTarget = 4.5;
  };

  const tryFrameFromRaycast = () => {
    if ((tiles.visibleTiles?.size || 0) < 4) return false;
    const samples = [];
    for (const [x, z] of [
      [0, 0],
      [8, 0],
      [-8, 0],
      [0, 8],
      [0, -8],
      [14, 10],
      [-14, 10],
    ]) {
      from.set(x, 2500, z);
      raycaster.set(from, down);
      const hits = raycaster.intersectObject(tiles.group, true);
      // Hits far below the ellipsoid are the underside of a coarse tile, not the ground.
      const y = hits[0]?.point?.y;
      if (Number.isFinite(y) && y > -30 && y < 900) samples.push(y);
    }
    if (samples.length < 3) return false;
    samples.sort((a, b) => a - b);
    frameAboveGround(samples[Math.floor(samples.length / 2)]);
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
    const dist = Math.max(60, Math.min(180, offset.length() * 0.62));
    offset.setLength(dist);
    if (offset.y < 48) offset.y = 48;
    camera.position.copy(controls.target).add(offset);
    controls.update();
    return true;
  };

  const onDblClick = (event) => {
    if (zoomToPointer(event.clientX, event.clientY)) {
      setBanner?.("Casa real · más cerca · rueda para afinar · doble clic en otro punto");
    }
  };
  renderer.domElement.addEventListener("dblclick", onDblClick);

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
  let announcedSharp = false;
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

    if (!framed && frames % 8 === 0) tryFrameFromRaycast();
    if (framed) {
      const desired = camDist < 45 ? 3 : camDist < 200 ? 4.5 : 8;
      if (Math.abs(tiles.errorTarget - desired) > 0.3) tiles.errorTarget = desired;
    }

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
        errorTarget: tiles.errorTarget,
        groundY: Math.round(groundY * 10) / 10,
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

    if (!sawVisible && framed && draws > 0) {
      sawVisible = true;
      setBanner?.("Afinando la casa… se pone más nítida sola");
    } else if (
      sawVisible &&
      !announcedSharp &&
      framed &&
      frames - framedAt > 40 &&
      (downloading + parsing < 3 || frames - framedAt > 180)
    ) {
      announcedSharp = true;
      setBanner?.("Casa real · arrastra para girar · doble clic para acercarte");
    } else if (!sawVisible && frames === 420) {
      setBanner?.(
        `La casa real no terminó de llegar${loadErrors[0] ? ` · ${loadErrors[0]}` : ""}`,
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
  const focus = meshes.filter((mesh) => mesh.kind !== "ground-photo" && mesh.kind !== "meta");
  const bounds = sceneBoundsFromMeshes(focus.length ? focus : meshes);
  const span = Math.max(48, bounds.span);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#1b2a3d");
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 100000);
  camera.position.set(bounds.cx + span * 1.35, span * 1.05, bounds.cy + span * 1.35);
  camera.lookAt(bounds.cx, 0, bounds.cy);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.innerHTML = "";
  host.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.05);
  sun.position.set(span, span * 1.4, span * 0.4);
  scene.add(sun);

  const hasPhoto = meshes.some((mesh) => mesh.kind === "ground-photo" && mesh.imageUrl);
  if (!hasPhoto) {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 2.4, span * 2.4),
      new THREE.MeshStandardMaterial({ color: "#3b5236", roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(bounds.cx, -0.5, bounds.cy);
    scene.add(ground);
  }

  const group = new THREE.Group();
  for (const mesh of meshes) {
    if (mesh.kind === "meta") continue;
    if (mesh.kind === "ground-photo" && mesh.imageUrl) {
      const tex = new THREE.TextureLoader().load(mesh.imageUrl);
      tex.colorSpace = THREE.SRGBColorSpace;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.max(1, mesh.widthIn), Math.max(1, mesh.heightIn)),
        new THREE.MeshBasicMaterial({ map: tex }),
      );
      // Shape extrusions use (planX, -planY) then rotateX(-90), so world z = plan y.
      // Flip local Y so the north edge of the photo stays north.
      plane.scale.y = -1;
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(mesh.x + mesh.widthIn / 2, -0.6, mesh.y + mesh.heightIn / 2);
      group.add(plane);
      continue;
    }
    if (mesh.kind === "ground-photo") continue;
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
    scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) {
        material?.map?.dispose?.();
        material?.dispose?.();
      }
    });
    renderer.dispose();
    host.innerHTML = "";
  };
  return { renderer, controls, resizeObserver, animationId, stop };
}
