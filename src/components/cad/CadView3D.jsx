"use client";

import { useEffect, useRef, useState } from "react";
import { buildingWalls, listBuildings, pointsBox } from "@/lib/cad-building";
import { buildExtrusionMeshes, sceneBoundsFromMeshes } from "@/lib/cad-geometry-3d";
import { buildDesignGroup, disposeDesignGroup, geographicViewKey, replaceDesignGroup } from "@/lib/cad-design-scene";
import {
  assessFoundation,
  buildingSightPoints,
  chainShaderHook,
  corridorViewPoses,
  DESIGN_CLEARANCE_CAP_M,
  DESIGN_CLEARANCE_M,
  DESIGN_GROUND_CLEARANCE_M,
  designCameraPose,
  footprintClipPrism,
  foundationSamplePlan,
  planVertexToEnu,
  restoreClipMaterials,
  restoreShaderHooks,
  roofOnlyForNeighbors,
  selectCorridorPose,
  shellDistance,
  sightRayBlocked,
} from "@/lib/cad-plan-to-enu";
import styles from "./studio/studio.module.css";

const CAMERA_VIEWS = [
  ["front", "Frente"],
  ["rear", "Fondo"],
  ["left", "Izquierda"],
  ["right", "Derecha"],
  ["aerial", "Aérea"],
  ["top", "Planta"],
];

function buildingFrame(geometry) {
  const site = geometry?.site || { x: 0, y: 0, widthIn: 1, heightIn: 1 };
  const buildings = listBuildings(geometry || {});
  const building = buildings.find((item) => item.buildingType === "house") || buildings[0];
  const box = building?.points?.length
    ? pointsBox(building.points)
    : { x: Number(site.x || 0), y: Number(site.y || 0), width: Number(site.widthIn || 1), height: Number(site.heightIn || 1) };
  const centerPlan = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  let frontPlan = { x: 0, y: 1 };
  if (building) {
    let best = -Infinity;
    for (const wall of buildingWalls(building)) {
      if (wall.ny > best) {
        best = wall.ny;
        frontPlan = { x: wall.nx, y: wall.ny };
      }
    }
  }
  const spanM = Math.max(box.width, box.height) * 0.0254;
  const radius = Math.max(18, Math.min(80, spanM * 2.2));
  const wallM = Math.max(1.5, Number(building?.wallHeightIn || 108) * Math.max(1, Number(building?.stories || 1)) * 0.0254);
  const runM = Math.max(0.5, Math.min(box.width, box.height) * 0.0254 * 0.5);
  const pitch = building?.roofType === "flat" ? 0 : Number(building?.roofPitch || 6);
  const topM = wallM + runM * (pitch / 12);
  return { site, building, box, centerPlan, frontPlan, radius, wallM, topM };
}

function viewPose(geometry, view, space) {
  const frame = buildingFrame(geometry);
  return designCameraPose({
    site: frame.site,
    centerPlan: frame.centerPlan,
    frontPlan: frame.frontPlan,
    view,
    radius: frame.radius,
    targetUpM: 2.4,
    space,
  });
}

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
  const [picked, setPicked] = useState(null);
  const [clipMode, setClipMode] = useState("design");
  const clipModeRef = useRef("design");
  useEffect(() => {
    const onPart = (event) => setPicked(event.detail || null);
    window.addEventListener("fieldbase-cad-part", onPart);
    return () => window.removeEventListener("fieldbase-cad-part", onPart);
  }, []);
  const pickedPart = (() => {
    if (!picked?.partId) return null;
    for (const layer of geometry?.layers || []) {
      for (const shape of layer.shapes || []) {
        const found = (shape.parts || []).find((part) => part.id === picked.partId);
        if (found) return found;
      }
    }
    return null;
  })();
  const site = geometry?.site;
  const siteKey = geographicViewKey(site);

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
              initialClip: clipModeRef.current,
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
          setBanner("3D · arrastra para girar · clic en un muro, una pendiente o el garage");
          ctx = await runMassingScene(THREE, host, geometryRef, { isDisposed: () => disposed });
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
      delete host.__cad3dSetClip;
      host.innerHTML = "";
    };
    // The scan mounts once per coordinate. Drawing edits replace only the design group.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);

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
      <div
        data-testid="cad-camera-views"
        style={{
          position: "absolute",
          right: 12,
          top: 12,
          zIndex: 4,
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          maxWidth: 360,
          justifyContent: "flex-end",
        }}
      >
        {[
          ["design", "Diseño", "cad-clip-design"],
          ["context", "Contexto", "cad-clip-context"],
        ].map(([id, label, testId]) => (
          <button
            key={id}
            type="button"
            data-testid={testId}
            onClick={() => {
              clipModeRef.current = id;
              setClipMode(id);
              canvasHostRef.current?.__cad3dSetClip?.(id);
            }}
            style={{
              border: 0,
              borderRadius: 6,
              padding: "4px 8px",
              background: clipMode === id ? "#1d4ed8" : "rgba(15,23,42,0.82)",
              color: "#e2e8f0",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
        {CAMERA_VIEWS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`cad-camera-${id}`}
            onClick={() => canvasHostRef.current?.__cad3dSetView?.(id)}
            style={{
              border: 0,
              borderRadius: 6,
              padding: "4px 8px",
              background: "rgba(15,23,42,0.82)",
              color: "#e2e8f0",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={canvasHostRef} style={{ position: "absolute", inset: 0 }} />
      {pickedPart ? (
        <form
          data-testid="cad-part-editor"
          style={{
            position: "absolute",
            left: 12,
            bottom: 12,
            zIndex: 4,
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: "8px 10px",
            borderRadius: 8,
            background: "rgba(15,23,42,0.92)",
            color: "#e2e8f0",
            fontSize: 12,
          }}
          onSubmit={(event) => event.preventDefault()}
        >
          <span>
            {pickedPart.part === "wall"
              ? `Muro ${Number(pickedPart.wallIndex) + 1}`
              : pickedPart.part === "roof"
                ? `Techo ${pickedPart.section}`
                : pickedPart.part === "ridge"
                  ? "Cumbrera"
                  : pickedPart.part === "eave"
                    ? `Alero ${Number(pickedPart.wallIndex) + 1}`
                    : pickedPart.part === "fascia"
                      ? `Fascia ${Number(pickedPart.wallIndex) + 1}`
                      : pickedPart.part === "soffit"
                        ? `Soffit ${Number(pickedPart.wallIndex) + 1}`
                        : pickedPart.part === "trim"
                          ? pickedPart.member === "casing"
                            ? "Marco"
                            : `Esquinero ${Number(pickedPart.wallIndex) + 1}`
                          : pickedPart.part === "garage"
                            ? "Garage"
                            : pickedPart.part === "window"
                              ? "Ventana"
                              : pickedPart.part === "door"
                                ? "Puerta"
                                : "Pieza"}
            {pickedPart.estimated || pickedPart.heightEstimated ? " · estimado" : " · medido"}
          </span>
          {pickedPart.part === "wall" ? (
            <>
              <label>
                Altura in
                <input
                  data-testid="cad-part-height"
                  type="number"
                  min="60"
                  max="720"
                  defaultValue={pickedPart.heightIn}
                  key={`${pickedPart.id}-${pickedPart.heightIn}`}
                  style={{ width: 72, marginLeft: 6 }}
                  onChange={(event) => {
                    const heightIn = Number(event.target.value);
                    if (heightIn >= 60 && heightIn <= 720) window.__fieldbaseCadEditPart?.({ heightIn });
                  }}
                />
              </label>
              <button type="button" onClick={() => window.__fieldbaseCadEditPart?.({ offsetIn: 6 })}>
                +6 in
              </button>
              <button type="button" onClick={() => window.__fieldbaseCadEditPart?.({ offsetIn: -6 })}>
                −6 in
              </button>
            </>
          ) : null}
          {pickedPart.part === "roof" || pickedPart.part === "ridge" ? (
            <label>
              Pendiente
              <input
                data-testid="cad-part-pitch"
                type="number"
                min="1"
                max="18"
                step="1"
                defaultValue={pickedPart.pitch || 6}
                key={`${pickedPart.id}-${pickedPart.pitch}`}
                style={{ width: 56, marginLeft: 6 }}
                onChange={(event) => {
                  const pitch = Number(event.target.value);
                  if (pitch >= 1 && pitch <= 18) window.__fieldbaseCadEditPart?.({ pitch });
                }}
              />
            </label>
          ) : null}
          {pickedPart.part === "eave" || pickedPart.part === "fascia" || pickedPart.part === "soffit" ? (
            <label>
              Alero in
              <input
                data-testid="cad-part-overhang"
                type="number"
                min="0"
                max="48"
                defaultValue={pickedPart.overhangIn ?? 12}
                key={`${pickedPart.id}-${pickedPart.overhangIn}`}
                style={{ width: 64, marginLeft: 6 }}
                onChange={(event) => {
                  const overhangIn = Number(event.target.value);
                  if (overhangIn >= 0 && overhangIn <= 48) window.__fieldbaseCadEditPart?.({ overhangIn });
                }}
              />
            </label>
          ) : null}
          {pickedPart.part === "trim" ? (
            <label>
              Ancho in
              <input
                data-testid="cad-part-trim"
                type="number"
                min="2"
                max="12"
                defaultValue={pickedPart.widthIn ?? 4}
                key={`${pickedPart.id}-${pickedPart.widthIn}`}
                style={{ width: 64, marginLeft: 6 }}
                onChange={(event) => {
                  const widthIn = Number(event.target.value);
                  if (widthIn >= 2 && widthIn <= 12) window.__fieldbaseCadEditPart?.({ widthIn });
                }}
              />
            </label>
          ) : null}
          {pickedPart.part === "door" || pickedPart.part === "window" || pickedPart.part === "garage" ? (
            <label>
              Ancho in
              <input
                data-testid="cad-part-width"
                type="number"
                min="12"
                max="240"
                defaultValue={pickedPart.widthIn}
                key={`${pickedPart.id}-${pickedPart.widthIn}`}
                style={{ width: 72, marginLeft: 6 }}
                onChange={(event) => {
                  const widthIn = Number(event.target.value);
                  if (widthIn >= 12 && widthIn <= 240) window.__fieldbaseCadEditPart?.({ widthIn });
                }}
              />
            </label>
          ) : null}
        </form>
      ) : null}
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

function publishPartSelection(data) {
  window.__fieldbaseCadSelection = data;
  window.dispatchEvent(new CustomEvent("fieldbase-cad-part", { detail: data }));
  if (typeof window.__fieldbaseCadSelectPart === "function") window.__fieldbaseCadSelectPart(data);
}

function paintSelection(root) {
  const selected = window.__fieldbaseCadSelection?.partId || "";
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.userData?.partId || !obj.material?.emissive) return;
    const on = obj.userData.partId === selected;
    obj.material.emissive.set(on ? 0xf59e0b : 0x000000);
    obj.material.emissiveIntensity = on ? 0.55 : 0;
  });
}

function pickPart(THREE, renderer, camera, root, event) {
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(root, true).find((item) => item.object?.userData?.partId);
  if (!hit) return;
  const data = hit.object.userData;
  publishPartSelection({
    buildingId: data.buildingId,
    partId: data.partId,
    part: data.part,
    openingId: data.openingId || "",
  });
}

async function runGoogleTilesScene(THREE, host, geometryRef, site, { isDisposed, setBanner, initialClip }) {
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
  renderer.localClippingEnabled = false;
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

  const designAnchor = new THREE.Group();
  designAnchor.name = "fieldbase-design-anchor";
  scene.add(designAnchor);
  let designGroup = null;
  const clipStore = new Map();
  const isoStore = new Map();
  const clipPlanes = [];
  const shellVectors = Array.from({ length: 12 }, () => new THREE.Vector4());
  const neighborVectors = Array.from({ length: 8 }, () => new THREE.Vector4());
  const isoUniforms = {
    tIsoDepth: { value: null },
    isoResolution: { value: new THREE.Vector2() },
    isoNear: { value: camera.near },
    isoFar: { value: camera.far },
    isoFoundation: { value: 0 },
    isoMargin: { value: DESIGN_CLEARANCE_M },
    isoCap: { value: DESIGN_CLEARANCE_CAP_M },
    isoShell: { value: shellVectors },
    isoShellCount: { value: 0 },
    isoNeighbors: { value: neighborVectors },
    isoNeighborCount: { value: 0 },
  };
  const drawSize = new THREE.Vector2();
  const prevViewport = new THREE.Vector4();
  const prevScissor = new THREE.Vector4();
  const projectVec = new THREE.Vector3();
  const designBox = new THREE.Box3();
  const hiddenMeshes = [];
  const depthOverrideMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const ROOF_PARTS = new Set(["roof", "ridge", "eave", "fascia", "soffit"]);
  let depthTarget = null;
  let depthTargetCreations = 0;
  let depthTargetResizes = 0;
  let depthCalls = 0;
  let depthPasses = 0;
  let designMeshes = [];
  let neighborWorld = [];
  let roofOnly = false;
  let clipMode = initialClip === "context" ? "context" : "design";
  let clipCompiled = false;
  let clipSeen = false;
  let clipArmed = false;
  let clipToggleRender = false;
  let clipStatus = { ok: false, reason: "pending" };
  const ISO_FRAGMENT_HEADER = `
varying vec3 vIsoWorld;
uniform sampler2D tIsoDepth;
uniform vec2 isoResolution;
uniform float isoNear;
uniform float isoFar;
uniform float isoFoundation;
uniform float isoMargin;
uniform float isoCap;
uniform vec4 isoShell[12];
uniform float isoShellCount;
uniform vec4 isoNeighbors[8];
uniform float isoNeighborCount;
float isoOutsideShell(vec3 p) {
  float outside = 0.0;
  for (int i = 0; i < 12; i++) {
    if (float(i) < isoShellCount) {
      outside = max(outside, dot(isoShell[i].xyz, p) + isoShell[i].w);
    }
  }
  return outside;
}
bool isoInsideNeighbor(vec3 p) {
  for (int i = 0; i < 8; i++) {
    if (float(i) < isoNeighborCount) {
      vec4 b = isoNeighbors[i];
      if (p.x >= b.x && p.z >= b.y && p.x <= b.z && p.z <= b.w) return true;
    }
  }
  return false;
}
`;
  const ISO_FRAGMENT_BODY = `
if (isoShellCount > 0.0 && isoResolution.x > 0.0) {
  float designDepth = texture2D(tIsoDepth, gl_FragCoord.xy / isoResolution).x;
  if (designDepth < 0.999999) {
    float designViewZ = perspectiveDepthToViewZ(designDepth, isoNear, isoFar);
    float fragViewZ = perspectiveDepthToViewZ(gl_FragCoord.z, isoNear, isoFar);
    if (vIsoWorld.y > isoFoundation && isoOutsideShell(vIsoWorld) <= isoCap && !isoInsideNeighbor(vIsoWorld) && fragViewZ > designViewZ - isoMargin) {
      discard;
    }
  }
}
`;
  const injectIsolation = (shader) => {
    shader.uniforms.tIsoDepth = isoUniforms.tIsoDepth;
    shader.uniforms.isoResolution = isoUniforms.isoResolution;
    shader.uniforms.isoNear = isoUniforms.isoNear;
    shader.uniforms.isoFar = isoUniforms.isoFar;
    shader.uniforms.isoFoundation = isoUniforms.isoFoundation;
    shader.uniforms.isoMargin = isoUniforms.isoMargin;
    shader.uniforms.isoCap = isoUniforms.isoCap;
    shader.uniforms.isoShell = isoUniforms.isoShell;
    shader.uniforms.isoShellCount = isoUniforms.isoShellCount;
    shader.uniforms.isoNeighbors = isoUniforms.isoNeighbors;
    shader.uniforms.isoNeighborCount = isoUniforms.isoNeighborCount;
    if (!shader.vertexShader.includes("vIsoWorld")) {
      shader.vertexShader = `varying vec3 vIsoWorld;\n${shader.vertexShader}`;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vec4 isoWorldPos = vec4(transformed, 1.0);
#ifdef USE_BATCHING
isoWorldPos = batchingMatrix * isoWorldPos;
#endif
#ifdef USE_INSTANCING
isoWorldPos = instanceMatrix * isoWorldPos;
#endif
vIsoWorld = (modelMatrix * isoWorldPos).xyz;`,
      );
    }
    if (!shader.fragmentShader.includes("perspectiveDepthToViewZ") && !shader.fragmentShader.includes("#include <packing>")) {
      shader.fragmentShader = `#include <packing>\n${shader.fragmentShader}`;
    }
    if (!shader.fragmentShader.includes("tIsoDepth")) {
      shader.fragmentShader = shader.fragmentShader
        .replace(/void\s+main\s*\(/, (match) => `${ISO_FRAGMENT_HEADER}\n${match}`)
        .replace("#include <dithering_fragment>", `${ISO_FRAGMENT_BODY}\n#include <dithering_fragment>`);
    }
  };

  const publishClip = () => {
    window.__cad3dClip = {
      mode: clipMode,
      ok: clipStatus.ok,
      reason: clipStatus.reason,
      planes: clipPlanes.length,
      materials: isoStore.size,
      neighbors: isoUniforms.isoNeighborCount.value,
      compileMs: window.__cad3dClipCompileMs || 0,
      toggleMs: window.__cad3dClipToggleMs || 0,
      toggleRenderMs: window.__cad3dClipToggleRenderMs || 0,
      depthMs: window.__cad3dDepthMs || 0,
      depthCalls,
      depthPasses,
      depthTargetCreations,
      depthTargetResizes,
      depthTargetSize: depthTarget ? [depthTarget.width, depthTarget.height] : null,
      roofOnly,
      capM: DESIGN_CLEARANCE_CAP_M,
    };
    if (window.__cad3dDebug) {
      window.__cad3dDebug.clipMode = clipMode;
      window.__cad3dDebug.clipReason = clipStatus.reason;
      window.__cad3dDebug.clipPlanes = clipPlanes.length;
      window.__cad3dDebug.roofOnly = roofOnly;
      window.__cad3dDebug.depthMs = window.__cad3dDepthMs || 0;
    }
  };
  const collectClipEntries = (root) => {
    const entries = [];
    if (!root?.traverse) return entries;
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      let design = obj.userData?.sceneRole === "design";
      let node = obj.parent;
      while (node && !design) {
        if (node.userData?.sceneRole === "design" || node.name === "fieldbase-design-anchor" || node.name === "fieldbase-design") {
          design = true;
        }
        node = node.parent;
      }
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of list) {
        if (!material) continue;
        entries.push({ material, design: design || material.userData?.sceneRole === "design" });
      }
    });
    return entries;
  };
  const prismFromGeometry = () => {
    const rings = [];
    let overhangM = 0;
    for (const building of listBuildings(geometryRef.current)) {
      if (!Array.isArray(building?.points) || building.points.length < 3) continue;
      rings.push(building.points.map((point) => {
        const enu = planVertexToEnu(site, point.x, point.y, 0);
        return { x: enu.x, z: enu.z };
      }));
      const overhang = Number(building.roofOverhangIn) * 0.0254;
      if (Number.isFinite(overhang) && overhang > overhangM) overhangM = overhang;
    }
    return footprintClipPrism({
      rings,
      foundationY: designAnchor.position.y,
      marginM: overhangM,
      groundClearanceM: DESIGN_GROUND_CLEARANCE_M,
    });
  };
  const refreshShell = () => {
    const prism = prismFromGeometry();
    clipStatus = { ok: prism.ok, reason: prism.ok ? "isolation" : prism.reason };
    isoUniforms.isoFoundation.value = designAnchor.position.y + DESIGN_GROUND_CLEARANCE_M;
    isoUniforms.isoMargin.value = DESIGN_CLEARANCE_M;
    isoUniforms.isoCap.value = DESIGN_CLEARANCE_CAP_M;
    isoUniforms.isoNear.value = camera.near;
    isoUniforms.isoFar.value = camera.far;
    clipPlanes.length = 0;
    if (!prism.ok || !prism.planes) {
      isoUniforms.isoShellCount.value = 0;
      isoUniforms.isoNeighborCount.value = 0;
      neighborWorld = [];
      return prism;
    }
    let count = 0;
    for (const plane of prism.planes) {
      if (Math.abs(plane.normal.y) > 0.5) continue;
      if (count >= shellVectors.length) {
        isoUniforms.isoShellCount.value = 0;
        isoUniforms.isoNeighborCount.value = 0;
        clipStatus = { ok: false, reason: "shell" };
        return prism;
      }
      shellVectors[count].set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      clipPlanes.push(plane);
      count += 1;
    }
    isoUniforms.isoShellCount.value = count;
    neighborWorld = [];
    let neighborCount = 0;
    const obstacles = geometryRef.current?.site?.placementObstacles || [];
    for (const ring of obstacles) {
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const points = [];
      let sx = 0;
      let sz = 0;
      let minX = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxZ = -Infinity;
      for (const point of ring) {
        const enu = planVertexToEnu(site, point.x, point.y, 0);
        points.push({ x: enu.x, z: enu.z });
        sx += enu.x;
        sz += enu.z;
        if (enu.x < minX) minX = enu.x;
        if (enu.z < minZ) minZ = enu.z;
        if (enu.x > maxX) maxX = enu.x;
        if (enu.z > maxZ) maxZ = enu.z;
      }
      const center = { x: sx / points.length, y: designAnchor.position.y, z: sz / points.length };
      const distance = shellDistance(clipPlanes, center);
      neighborWorld.push({ points, distance });
      if (neighborCount < neighborVectors.length && distance <= DESIGN_CLEARANCE_CAP_M + 10) {
        neighborVectors[neighborCount].set(minX, minZ, maxX, maxZ);
        neighborCount += 1;
      }
    }
    isoUniforms.isoNeighborCount.value = neighborCount;
    return prism;
  };
  const refreshDesignMeshes = () => {
    designMeshes = [];
    designAnchor.traverse((obj) => {
      if (obj.isMesh) designMeshes.push(obj);
    });
    designBox.setFromObject(designAnchor);
  };
  const installIsolation = (root) => {
    let added = 0;
    for (const entry of collectClipEntries(root)) {
      if (entry.design) continue;
      if (chainShaderHook(entry.material, injectIsolation)) {
        entry.material.needsUpdate = true;
        isoStore.set(entry.material, true);
        added += 1;
      }
    }
    if (added > 0 && !clipCompiled) clipArmed = true;
    return added;
  };
  const clearIsolation = () => {
    restoreShaderHooks([...isoStore.keys()]);
    for (const material of isoStore.keys()) material.needsUpdate = true;
    isoStore.clear();
    restoreClipMaterials(clipStore);
  };
  const syncClip = () => {
    const prism = refreshShell();
    refreshDesignMeshes();
    if (clipMode !== "design" || !prism.ok || isoUniforms.isoShellCount.value < 3) {
      clearIsolation();
      publishClip();
      return;
    }
    ensureDepthTarget();
    installIsolation(tiles.group);
    publishClip();
  };
  const onClipModel = ({ scene: modelScene } = {}) => {
    if (isDisposed() || clipMode !== "design" || isoUniforms.isoShellCount.value < 3) return;
    installIsolation(modelScene);
    publishClip();
  };
  const onDisposeModel = ({ scene: modelScene } = {}) => {
    if (!modelScene || !isoStore.size) return;
    const disposed = [];
    for (const entry of collectClipEntries(modelScene)) {
      if (isoStore.delete(entry.material)) disposed.push(entry.material);
      clipStore.delete(entry.material);
    }
    if (disposed.length) {
      restoreShaderHooks(disposed);
      publishClip();
    }
  };
  function ensureDepthTarget() {
    renderer.getDrawingBufferSize(drawSize);
    const width = Math.max(1, Math.floor(drawSize.x));
    const height = Math.max(1, Math.floor(drawSize.y));
    if (!depthTarget) {
      const depthTexture = new THREE.DepthTexture(width, height);
      depthTexture.format = THREE.DepthFormat;
      depthTexture.type = THREE.UnsignedIntType;
      depthTarget = new THREE.WebGLRenderTarget(width, height, {
        depthTexture,
        depthBuffer: true,
        stencilBuffer: false,
      });
      depthTarget.texture.minFilter = THREE.NearestFilter;
      depthTarget.texture.magFilter = THREE.NearestFilter;
      depthTarget.texture.generateMipmaps = false;
      isoUniforms.tIsoDepth.value = depthTexture;
      depthTargetCreations += 1;
    } else if (depthTarget.width !== width || depthTarget.height !== height) {
      depthTarget.setSize(width, height);
      depthTargetResizes += 1;
    }
    isoUniforms.isoResolution.value.set(width, height);
  }
  const projectPixel = (x, y, z) => {
    projectVec.set(x, y, z).project(camera);
    return {
      x: (projectVec.x * 0.5 + 0.5) * drawSize.x,
      y: (-projectVec.y * 0.5 + 0.5) * drawSize.y,
      ahead: projectVec.z < 1,
    };
  };
  const rectFromPixels = (pixels) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const pixel of pixels) {
      if (!pixel.ahead) continue;
      count += 1;
      if (pixel.x < minX) minX = pixel.x;
      if (pixel.y < minY) minY = pixel.y;
      if (pixel.x > maxX) maxX = pixel.x;
      if (pixel.y > maxY) maxY = pixel.y;
    }
    return count ? { minX, minY, maxX, maxY } : null;
  };
  const updateRoofFallback = () => {
    roofOnly = false;
    if (!neighborWorld.length || designBox.isEmpty()) return;
    const x0 = designBox.min.x;
    const x1 = designBox.max.x;
    const y0 = designBox.min.y;
    const y1 = designBox.max.y;
    const z0 = designBox.min.z;
    const z1 = designBox.max.z;
    const designRect = rectFromPixels([
      projectPixel(x0, y0, z0),
      projectPixel(x0, y1, z0),
      projectPixel(x1, y0, z1),
      projectPixel(x1, y1, z1),
      projectPixel(x0, y0, z1),
      projectPixel(x0, y1, z1),
      projectPixel(x1, y0, z0),
      projectPixel(x1, y1, z0),
    ]);
    const neighbors = [];
    for (const neighbor of neighborWorld) {
      const pixels = [];
      for (const point of neighbor.points) {
        pixels.push(projectPixel(point.x, y0, point.z));
        pixels.push(projectPixel(point.x, y1, point.z));
      }
      neighbors.push({ distance: neighbor.distance, rect: rectFromPixels(pixels) });
    }
    roofOnly = roofOnlyForNeighbors({ designRect, neighbors });
    if (roofOnly) clipStatus = { ...clipStatus, reason: "roof" };
  };
  const renderDesignDepth = () => {
    if (clipMode !== "design" || isoUniforms.isoShellCount.value < 3 || !designMeshes.length) {
      window.__cad3dDepthMs = 0;
      depthCalls = 0;
      roofOnly = false;
      return;
    }
    const started = performance.now();
    ensureDepthTarget();
    updateRoofFallback();
    hiddenMeshes.length = 0;
    if (roofOnly) {
      for (const mesh of designMeshes) {
        if (!mesh.visible || ROOF_PARTS.has(mesh.userData?.part)) continue;
        hiddenMeshes.push(mesh);
        mesh.visible = false;
      }
    }
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const previousXrEnabled = renderer.xr.enabled;
    const previousScissorTest = renderer.getScissorTest();
    renderer.getViewport(prevViewport);
    renderer.getScissor(prevScissor);
    const previousTilesVisible = tiles.group.visible;
    const previousBackground = scene.background;
    const previousOverride = scene.overrideMaterial;
    try {
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.xr.enabled = false;
      renderer.setScissorTest(false);
      renderer.setRenderTarget(depthTarget);
      renderer.clearDepth();
      tiles.group.visible = false;
      scene.background = null;
      scene.overrideMaterial = depthOverrideMaterial;
      designAnchor.updateMatrixWorld(true);
      renderer.render(scene, camera);
      depthCalls = renderer.info.render.calls;
      depthPasses += 1;
    } finally {
      scene.overrideMaterial = previousOverride;
      scene.background = previousBackground;
      tiles.group.visible = previousTilesVisible;
      renderer.setRenderTarget(previousTarget);
      renderer.setViewport(prevViewport);
      renderer.setScissor(prevScissor);
      renderer.setScissorTest(previousScissorTest);
      renderer.shadowMap.autoUpdate = previousShadowAutoUpdate;
      renderer.xr.enabled = previousXrEnabled;
      renderer.autoClear = previousAutoClear;
      for (const mesh of hiddenMeshes) mesh.visible = true;
      hiddenMeshes.length = 0;
    }
    window.__cad3dDepthMs = Math.round((performance.now() - started) * 100) / 100;
    if (window.__cad3dDebug) window.__cad3dDebug.depthMs = window.__cad3dDepthMs;
    if (window.__cad3dClip) {
      window.__cad3dClip.depthMs = window.__cad3dDepthMs;
      window.__cad3dClip.depthCalls = depthCalls;
      window.__cad3dClip.depthPasses = depthPasses;
      window.__cad3dClip.depthTargetCreations = depthTargetCreations;
      window.__cad3dClip.depthTargetResizes = depthTargetResizes;
      window.__cad3dClip.roofOnly = roofOnly;
    }
  };
  tiles.addEventListener("load-model", onClipModel);
  tiles.addEventListener("dispose-model", onDisposeModel);

  const rebuildOverlay = () => {
    const y = designAnchor.position.y;
    const next = buildDesignGroup(THREE, geometryRef.current, { space: "enu", site });
    designGroup = replaceDesignGroup(designAnchor, designGroup, next);
    designAnchor.position.y = y;
    syncClip();
  };
  rebuildOverlay();
  host.__cad3dSetOverlay = () => {
    if (isDisposed()) return;
    rebuildOverlay();
  };
  host.__cad3dSetClip = (mode) => {
    if (isDisposed()) return;
    const started = performance.now();
    clipMode = mode === "context" ? "context" : "design";
    syncClip();
    const elapsed = Math.round((performance.now() - started) * 10) / 10;
    if (clipSeen) {
      window.__cad3dClipToggleMs = elapsed;
      clipToggleRender = true;
      clipCompiled = true;
    } else {
      window.__cad3dClipPrepareMs = elapsed;
    }
    publishClip();
  };

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 80, 0);
  controls.minDistance = 4;
  controls.maxDistance = 400;
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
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
  const aimFrom = new THREE.Vector3();
  const aimDir = new THREE.Vector3();
  let framed = false;
  let framedAt = 0;
  let groundY = 0;
  let trustworthyY = null;
  let elevationConfidence = "low";
  let foundationReason = "preview";
  let navigation = "loading";
  let activeView = null;
  let viewMotion = null;
  let corridorRays = 0;
  let corridorClear = false;
  let corridorBlocked = 0;

  const showBanner = (text) => {
    const prefix = elevationConfidence === "high" ? "" : "Elevación estimada · confianza baja. ";
    setBanner?.(prefix + text);
  };
  const noteViewState = () => {
    const prev = window.__cad3dDebug || {};
    window.__cad3dDebug = {
      ...prev,
      groundY: Math.round((trustworthyY ?? groundY) * 10) / 10,
      anchorY: Math.round(designAnchor.position.y * 10) / 10,
      groundConfidence: elevationConfidence,
      groundEstimated: elevationConfidence !== "high",
      foundationReason,
      corridorRays,
      corridorClear,
      corridorBlocked,
      activeView,
      navigation,
      viewMs: window.__cad3dLastViewMs || 0,
    };
  };
  const cancelViewMotion = () => {
    viewMotion = null;
    controls.enableDamping = true;
  };
  const steerByUser = () => {
    cancelViewMotion();
    navigation = "user";
  };

  const frameAboveGround = (y) => {
    groundY = y;
    // Loading preview only. This median is not a confirmed foundation.
    elevationConfidence = trustworthyY == null ? "low" : elevationConfidence;
    foundationReason = trustworthyY == null ? "preview" : foundationReason;
    controls.target.set(0, y + 2, 0);
    camera.position.set(46, y + 72, 46);
    controls.update();
    framed = true;
    framedAt = frames;
    if (trustworthyY == null) designAnchor.position.y = y + 0.08;
    syncClip();
    tiles.errorTarget = 4.5;
    noteViewState();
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

  const applyNamedView = (name) => {
    const started = performance.now();
    const frame = buildingFrame(geometryRef.current);
    const poses = corridorViewPoses({
      site: frame.site,
      centerPlan: frame.centerPlan,
      frontPlan: frame.frontPlan,
      view: name,
      radius: frame.radius,
      targetUpM: 2.4,
      space: "enu",
    });
    const lift = designAnchor.position.y;
    const foundationKnown = trustworthyY != null;
    const origin = poses[0]?.target || { x: 0, y: 0, z: 0 };
    const sights = buildingSightPoints({
      center: origin,
      halfWestM: frame.box.width * 0.0254 * 0.5,
      halfNorthM: frame.box.height * 0.0254 * 0.5,
      massMidY: frame.wallM * 0.55,
      massTopY: Math.max(frame.wallM * 0.85, frame.topM * 0.92),
    });
    let rays = 0;
    const results = [];
    for (const pose of poses) {
      if (rays + 1 > 30) break;
      const camY = pose.position.y + lift;
      from.set(pose.position.x, camY + 40, pose.position.z);
      raycaster.set(from, down);
      rays += 1;
      const cover = raycaster.intersectObject(tiles.group, true)[0];
      const under = Number.isFinite(cover?.point?.y) && cover.point.y > camY + 0.4;
      if (under) {
        results.push({ pose, blocked: sights.length, under: true });
        continue;
      }
      if (rays + sights.length > 30) break;
      let blocked = 0;
      let near = false;
      for (const sight of sights) {
        rays += 1;
        const ay = sight.point.y + lift;
        aimDir.set(sight.point.x - pose.position.x, ay - camY, sight.point.z - pose.position.z);
        const buildingDistance = aimDir.length();
        if (buildingDistance < 0.05) continue;
        aimDir.multiplyScalar(1 / buildingDistance);
        aimFrom.set(pose.position.x, camY, pose.position.z);
        raycaster.set(aimFrom, aimDir);
        const hit = raycaster.intersectObject(tiles.group, true)[0];
        const obstructed = sightRayBlocked({
          hitDistance: hit?.distance,
          buildingDistance,
          hitY: hit?.point?.y,
          aimY: ay,
          foundationY: lift,
          foundationKnown,
        });
        if (obstructed) blocked += 1;
        if (obstructed && hit?.distance < 6) near = true;
      }
      results.push({ pose, blocked, under: near });
      if (blocked === 0) break;
    }
    corridorRays = rays;
    window.__cad3dCorridor = results.map((item) => ({
      blocked: item.blocked,
      under: Boolean(item.under),
      y: Math.round(item.pose.position.y * 10) / 10,
    }));
    const chosen = selectCorridorPose(results);
    corridorBlocked = chosen?.blocked ?? 0;
    window.__cad3dLastViewMs = Math.round((performance.now() - started) * 10) / 10;
    if (!chosen?.pose) {
      noteViewState();
      return;
    }
    corridorClear = chosen.clear;
    activeView = name;
    navigation = "named";
    const pose = chosen.pose;
    viewMotion = {
      startPos: camera.position.clone(),
      startTarget: controls.target.clone(),
      endPos: new THREE.Vector3(pose.position.x, pose.position.y + lift, pose.position.z),
      endTarget: new THREE.Vector3(pose.target.x, pose.target.y + lift, pose.target.z),
      t0: performance.now(),
    };
    controls.enableDamping = false;
    noteViewState();
  };
  host.__cad3dSetView = (name) => {
    if (isDisposed()) return;
    applyNamedView(name);
  };

  // Exterior samples may replace the preview anchor. The camera is not shifted with them.
  // At most eight rays per frame, and at most two passes, so the check is not a long task.
  let groundRefined = false;
  let groundAttempts = 0;
  let groundJob = null;
  const beginGroundJob = () => {
    const frame = buildingFrame(geometryRef.current);
    const points = frame.building?.points;
    if (!points || points.length < 3) return false;
    const plan = foundationSamplePlan(points);
    if (plan.exterior.length < 4) return false;
    groundJob = {
      queue: [
        ...plan.exterior.map((sample) => ({ ...sample, kind: "exterior" })),
        ...plan.interior.map((sample) => ({ ...sample, kind: "interior" })),
      ],
      index: 0,
      exterior: [],
      interior: [],
      frame,
      started: performance.now(),
    };
    return true;
  };
  const finishGroundJob = (job) => {
    window.__cad3dGroundMs = Math.round((performance.now() - job.started) * 10) / 10;
    if (job.exterior.length < 4) {
      if (groundAttempts >= 2) groundRefined = true;
      return;
    }
    const center = planVertexToEnu(site, job.frame.centerPlan.x, job.frame.centerPlan.y, 0);
    const assessed = assessFoundation({
      samples: job.exterior,
      interior: job.interior,
      center: { x: center.x, z: center.z },
    });
    foundationReason = assessed.reason;
    window.__cad3dGroundSample = {
      reason: assessed.reason,
      confidence: assessed.confidence,
      sectors: assessed.sectors,
      exterior: job.exterior.map((sample) => ({ y: Math.round(sample.y * 10) / 10, sector: sample.sector })),
      interior: job.interior.map((sample) => Math.round(sample.y * 10) / 10),
    };
    if (assessed.confidence !== "high" || !Number.isFinite(assessed.elevation)) {
      elevationConfidence = "low";
      if (groundAttempts >= 2) groundRefined = true;
      noteViewState();
      showBanner("Casa real · arrastra para girar · doble clic para acercarte");
      return;
    }
    elevationConfidence = "high";
    trustworthyY = assessed.elevation;
    designAnchor.position.y = assessed.elevation;
    groundY = assessed.elevation;
    groundRefined = true;
    syncClip();
    if (navigation === "named" && activeView) applyNamedView(activeView);
    noteViewState();
    showBanner("Casa real · arrastra para girar · doble clic para acercarte");
  };
  const stepGroundJob = () => {
    if (!groundJob) return;
    const end = Math.min(groundJob.queue.length, groundJob.index + 8);
    for (; groundJob.index < end; groundJob.index += 1) {
      const sample = groundJob.queue[groundJob.index];
      const enu = planVertexToEnu(site, sample.x, sample.y, 0);
      from.set(enu.x, 2500, enu.z);
      raycaster.set(from, down);
      const y = raycaster.intersectObject(tiles.group, true)[0]?.point?.y;
      if (!Number.isFinite(y) || y <= -30 || y >= 900) continue;
      const hit = { x: enu.x, z: enu.z, y, sector: sample.sector };
      if (sample.kind === "exterior") groundJob.exterior.push(hit);
      else groundJob.interior.push(hit);
    }
    if (groundJob.index < groundJob.queue.length) return;
    const job = groundJob;
    groundJob = null;
    finishGroundJob(job);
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
    const dist = Math.max(4, Math.min(400, offset.length() * 0.62));
    offset.setLength(dist);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    return true;
  };

  const onDblClick = (event) => {
    steerByUser();
    if (zoomToPointer(event.clientX, event.clientY)) {
      showBanner("Casa real · más cerca · rueda para afinar · doble clic en otro punto");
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
  let frameStamp = performance.now();
  let sawVisible = false;
  let announcedSharp = false;
  const tick = () => {
    if (isDisposed()) return;
    animationId = requestAnimationFrame(tick);
    if (viewMotion) {
      const t = Math.min(1, (performance.now() - viewMotion.t0) / 400);
      const k = t * t * (3 - 2 * t);
      camera.position.lerpVectors(viewMotion.startPos, viewMotion.endPos, k);
      controls.target.lerpVectors(viewMotion.startTarget, viewMotion.endTarget, k);
      if (t >= 1) cancelViewMotion();
    }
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
    if (groundJob) stepGroundJob();
    else if (!groundRefined && framed && frames > framedAt + 45 && frames % 30 === 0 && tiles.errorTarget <= 8) {
      const busy = downloading + parsing;
      const detailed = visible >= 48 && (busy < 2 || frames > framedAt + 180);
      if (detailed && groundAttempts < 2) {
        groundAttempts += 1;
        if (!beginGroundJob() && groundAttempts >= 2) groundRefined = true;
      }
    }
    if (framed) {
      const offset = camera.position.clone().sub(controls.target);
      const polar = Math.acos(Math.min(1, Math.max(-1, offset.y / Math.max(0.001, offset.length()))));
      const byDistance = camDist < 45 ? 3 : camDist < 200 ? 4.5 : 8;
      const desired = polar > 1.15 ? Math.max(byDistance, 12) : byDistance;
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
        groundY: Math.round((trustworthyY ?? groundY) * 10) / 10,
        anchorY: Math.round(designAnchor.position.y * 10) / 10,
        groundConfidence: elevationConfidence,
        groundEstimated: elevationConfidence !== "high",
        foundationReason,
        corridorRays,
        corridorClear,
        corridorBlocked,
        activeView,
        navigation,
        viewMs: window.__cad3dLastViewMs || 0,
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
        designKids: designAnchor.children.length,
        clipMode,
        clipReason: clipStatus.reason,
        clipPlanes: clipPlanes.length,
        roofOnly,
        depthMs: window.__cad3dDepthMs || 0,
      };
      window.__cad3d = { tiles, camera, controls, scene, renderer };
    }

    if (!sawVisible && framed && draws > 0) {
      sawVisible = true;
      showBanner("Afinando la casa… se pone más nítida sola");
    } else if (
      sawVisible &&
      !announcedSharp &&
      framed &&
      frames - framedAt > 40 &&
      (downloading + parsing < 3 || frames - framedAt > 180)
    ) {
      announcedSharp = true;
      showBanner("Casa real · arrastra para girar · doble clic para acercarte");
    } else if (!sawVisible && frames === 420) {
      setBanner?.(
        `La casa real no terminó de llegar${loadErrors[0] ? ` · ${loadErrors[0]}` : ""}`,
      );
    }

    paintSelection(designAnchor);
    renderDesignDepth();
    const renderStarted = performance.now();
    renderer.render(scene, camera);
    const now = performance.now();
    if (clipArmed) {
      const elapsed = Math.round((now - renderStarted) * 10) / 10;
      window.__cad3dClipCompileMs = Math.max(window.__cad3dClipCompileMs || 0, elapsed);
      clipArmed = false;
      clipSeen = true;
      publishClip();
    } else if (clipToggleRender) {
      window.__cad3dClipToggleRenderMs = Math.round((now - renderStarted) * 10) / 10;
      clipToggleRender = false;
      publishClip();
    }
    host.__cad3dFrameStats = {
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      renderMs: Math.round((now - renderStarted) * 100) / 100,
      frameMs: Math.round((now - frameStamp) * 100) / 100,
    };
    frameStamp = now;
  };
  tick();

  let downX = 0;
  let downY = 0;
  let moved = false;
  const onPickDown = (event) => {
    steerByUser();
    downX = event.clientX;
    downY = event.clientY;
    moved = false;
  };
  const onWheel = () => {
    steerByUser();
  };
  const onPickMove = (event) => {
    if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) moved = true;
  };
  const onPickUp = (event) => {
    if (!moved) pickPart(THREE, renderer, camera, designAnchor, event);
  };
  renderer.domElement.addEventListener("pointerdown", onPickDown);
  renderer.domElement.addEventListener("pointermove", onPickMove);
  renderer.domElement.addEventListener("pointerup", onPickUp);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: true });

  const stop = () => {
    cancelAnimationFrame(animationId);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener("dblclick", onDblClick);
    renderer.domElement.removeEventListener("pointerdown", onPickDown);
    renderer.domElement.removeEventListener("pointermove", onPickMove);
    renderer.domElement.removeEventListener("pointerup", onPickUp);
    renderer.domElement.removeEventListener("wheel", onWheel);
    controls.dispose();
    tiles.removeEventListener("load-model", onClipModel);
    tiles.removeEventListener("dispose-model", onDisposeModel);
    clearIsolation();
    isoUniforms.isoShellCount.value = 0;
    isoUniforms.isoNeighborCount.value = 0;
    if (depthTarget) {
      depthTarget.dispose();
      depthTarget.depthTexture?.dispose();
      depthTarget = null;
      isoUniforms.tIsoDepth.value = null;
    }
    depthOverrideMaterial.dispose();
    disposeDesignGroup(designGroup);
    try {
      tiles.dispose();
    } catch {
      /* ignore */
    }
    renderer.dispose();
    host.innerHTML = "";
    delete window.__cad3dDebug;
    delete window.__cad3dClip;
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

async function runMassingScene(THREE, host, geometryRef, { isDisposed }) {
  const geometry = geometryRef.current;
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

  const photo = meshes.find((mesh) => mesh.kind === "ground-photo" && mesh.imageUrl);
  if (photo) {
    const tex = new THREE.TextureLoader().load(photo.imageUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(1, photo.widthIn), Math.max(1, photo.heightIn)),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    plane.scale.y = -1;
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(photo.x + photo.widthIn / 2, -0.6, photo.y + photo.heightIn / 2);
    plane.name = "fieldbase-photo-reference";
    scene.add(plane);
  }

  const designAnchor = new THREE.Group();
  designAnchor.name = "fieldbase-design-anchor";
  scene.add(designAnchor);
  let designGroup = null;
  const rebuildOverlay = () => {
    const next = buildDesignGroup(THREE, geometryRef.current, { space: "plan" });
    designGroup = replaceDesignGroup(designAnchor, designGroup, next);
  };
  rebuildOverlay();
  host.__cad3dSetOverlay = () => {
    if (isDisposed()) return;
    rebuildOverlay();
  };

  const state = {
    theta: Math.PI / 4,
    phi: Math.PI / 3.2,
    radius: span * 1.9,
    target: new THREE.Vector3(bounds.cx, 0, bounds.cy),
    dragging: false,
    moved: false,
    downX: 0,
    downY: 0,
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
  host.__cad3dSetClip = () => {};
  host.__cad3dSetView = (name) => {
    if (isDisposed()) return;
    const pose = viewPose(geometryRef.current, name, "plan");
    state.target.set(pose.target.x, pose.target.y, pose.target.z);
    state.phi = pose.polar;
    state.radius = Math.hypot(
      pose.position.x - pose.target.x,
      pose.position.y - pose.target.y,
      pose.position.z - pose.target.z,
    );
    state.theta = Math.atan2(pose.position.z - pose.target.z, pose.position.x - pose.target.x);
    placeCamera();
  };

  const onPointerDown = (e) => {
    state.dragging = true;
    state.moved = false;
    state.downX = e.clientX;
    state.downY = e.clientY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
  };
  const onPointerUp = (e) => {
    const wasDrag = state.moved;
    state.dragging = false;
    if (!wasDrag) pickPart(THREE, renderer, camera, designAnchor, e);
  };
  const onPointerMove = (e) => {
    if (!state.dragging) return;
    if (Math.hypot(e.clientX - state.downX, e.clientY - state.downY) > 4) state.moved = true;
    state.theta -= (e.clientX - state.lastX) * 0.01;
    state.phi = Math.min(Math.PI / 2 - 0.05, Math.max(0.02, state.phi + (e.clientY - state.lastY) * 0.01));
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    placeCamera();
  };
  const onWheel = (e) => {
    e.preventDefault();
    const maxR = Math.min(span * 8, 400 / 0.0254);
    state.radius = Math.min(maxR, Math.max(Math.max(span * 0.08, 48), state.radius * (e.deltaY > 0 ? 1.08 : 0.92)));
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
  let frameStamp = performance.now();
  const tick = () => {
    if (isDisposed()) return;
    animationId = requestAnimationFrame(tick);
    paintSelection(designAnchor);
    const renderStarted = performance.now();
    renderer.render(scene, camera);
    const now = performance.now();
    host.__cad3dFrameStats = {
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      renderMs: Math.round((now - renderStarted) * 100) / 100,
      frameMs: Math.round((now - frameStamp) * 100) / 100,
    };
    frameStamp = now;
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
    disposeDesignGroup(designGroup);
    scene.traverse((obj) => {
      if (obj.userData?.sceneRole === "design") return;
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
