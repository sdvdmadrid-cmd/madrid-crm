/**
 * Non-destructive migration between existing FieldBase v1 CAD drawings and ProjectDocument v2.
 * Never modifies the original v1 object.
 */
import { planToEnuMeters } from "../../cad-plan-to-enu.js";
import {
  METERS_PER_INCH,
  PROVENANCE,
  SCHEMA_VERSION,
  cloneDoc,
  createBuilding,
  createEmptyDocument,
  createStarterOpenings,
} from "./schema.js";

/** Compute centroid, principal-axis rotation, local width/depth, and local polygon in ENU meters. */
export function fitEnuPolygon(enuPoints = []) {
  if (enuPoints.length < 3) {
    return { cx: 0, cz: 0, rotationRad: 0, widthM: 10, depthM: 8, local: [], isRect: true };
  }
  let cx = 0;
  let cz = 0;
  for (const p of enuPoints) {
    cx += p.x;
    cz += p.z;
  }
  cx /= enuPoints.length;
  cz /= enuPoints.length;

  // Pick longest edge as local X axis
  let bestLen = 0;
  let bestAngle = 0;
  for (let i = 0; i < enuPoints.length; i++) {
    const a = enuPoints[i];
    const b = enuPoints[(i + 1) % enuPoints.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len > bestLen) {
      bestLen = len;
      bestAngle = Math.atan2(dz, dx);
    }
  }

  const cos = Math.cos(-bestAngle);
  const sin = Math.sin(-bestAngle);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const local = enuPoints.map((p) => {
    const rx = (p.x - cx) * cos - (p.z - cz) * sin;
    const rz = (p.x - cx) * sin + (p.z - cz) * cos;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (rz < minZ) minZ = rz;
    if (rz > maxZ) maxZ = rz;
    return { x: rx, z: rz };
  });

  // In Three.js mesh.rotation.y = rotY, local (x, z) maps to (x*cos + z*sin, -x*sin + z*cos)
  // We rotated world by -bestAngle to get local, so local -> world uses +bestAngle:
  // worldX = x*cos(a) - z*sin(a) => rotY = -bestAngle
  return {
    cx,
    cz,
    rotationRad: -bestAngle,
    widthM: Math.max(1.5, maxX - minX),
    depthM: Math.max(1.5, maxZ - minZ),
    local,
    isRect: enuPoints.length === 4,
  };
}

function collectV1Shapes(geometry = {}) {
  const out = [];
  if (Array.isArray(geometry.shapes)) out.push(...geometry.shapes);
  if (Array.isArray(geometry.layers)) {
    for (const layer of geometry.layers) {
      if (Array.isArray(layer?.shapes)) out.push(...layer.shapes);
    }
  }
  return out;
}

function isBuildingShape(s) {
  if (!s) return false;
  if (s.kind === "building" || s.kind === "house" || s.kind === "garage") return true;
  if (s.layerId === "layer-building" || s.layerId === "layer-buildings" || s.layerId === "layer-house") return true;
  if (s.wallHeightIn && Array.isArray(s.points) && s.points.length >= 3) return true;
  return false;
}

function shapeToPlanPoints(s) {
  if (Array.isArray(s.points) && s.points.length >= 3) return s.points;
  if (s.type === "rect" && Number.isFinite(s.x) && Number.isFinite(s.y)) {
    const w = Number(s.w ?? s.width) || 0;
    const h = Number(s.h ?? s.height) || 0;
    return [
      { x: s.x, y: s.y },
      { x: s.x + w, y: s.y },
      { x: s.x + w, y: s.y + h },
      { x: s.x, y: s.y + h },
    ];
  }
  return [];
}

/** Migrate a v1 drawing response (or extract existing studioV2 payload). */
export function migrateV1Drawing(drawing = {}) {
  const geometry = drawing?.geometry || drawing?.revision?.geometry || drawing?.latestRevision?.geometry || {};
  const existing = geometry?.meta?.studioV2 || geometry?.studioV2;
  if (existing && existing.version === SCHEMA_VERSION) {
    return {
      doc: cloneDoc(existing),
      openedFromV1: false,
      v1GeometryBase: geometry,
    };
  }

  const site = geometry.site || {};
  const widthM = (Number(site.widthIn) || 0) * METERS_PER_INCH;
  const heightM = (Number(site.heightIn) || 0) * METERS_PER_INCH;

  const shapes = collectV1Shapes(geometry);
  const bShapes = shapes.filter(isBuildingShape);

  // Pick largest footprint as primary house
  const parsed = bShapes
    .map((s) => {
      const pts = shapeToPlanPoints(s);
      if (pts.length < 3) return null;
      const enu = pts.map((p) => planToEnuMeters(site, p.x, p.y, 0));
      const fit = fitEnuPolygon(enu);
      const area = fit.widthM * fit.depthM;
      return { s, fit, area };
    })
    .filter(Boolean)
    .sort((a, b) => b.area - a.area);

  const buildings = parsed.map(({ s, fit }, idx) => {
    const label = String(s.label || s.name || "");
    const isGarage = /garage|garaje|cochera/i.test(label) || s.kind === "garage" || (idx > 0 && fit.area < 48);
    const role = isGarage ? "garage" : idx === 0 ? "primary" : "accessory";
    const wallHeightM = (Number(s.wallHeightIn) || 108) * METERS_PER_INCH;
    const roofType = s.roofType === "hip" || s.roofType === "flat" ? s.roofType : "gable";
    const roofPitch = Number(s.roofPitch) || (isGarage ? 6 : 7);
    const overhangM = (Number(s.roofOverhangIn) || (isGarage ? 12 : 20)) * METERS_PER_INCH;
    const source = s.source === "openstreetmap" ? "OpenStreetMap" : s.source || "sin fuente";

    return createBuilding({
      id: s.id || undefined,
      name: label || (isGarage ? "Cochera / Garage" : "Casa principal"),
      role,
      widthM: fit.widthM,
      depthM: fit.depthM,
      footprint: fit.isRect ? null : fit.local,
      transform: { x: fit.cx, z: fit.cz, rotationRad: fit.rotationRad },
      wallHeightM,
      stories: wallHeightM > 4.6 ? 2 : 1,
      roof: { type: roofType, pitch: roofPitch, overhangM, ridgeAxis: "x", gutters: true },
      openings: [],
      porch: { enabled: false, wallIndex: 2, widthM: 2.2, depthM: 1.4, canopy: true, offsetRatio: 0.5 },
      source: `${source} (sin fachada medida)`,
      provenance: PROVENANCE.ESTIMATED,
      isMassingOnly: true,
    });
  });

  const doc = createEmptyDocument({
    site: {
      address: site.address || drawing.name || "",
      lat: Number(site.lat) || 0,
      lng: Number(site.lng) || 0,
      aerial: {
        source: site.source || "esri",
        attribution: site.attribution || (site.source === "google" ? "Google Maps" : "Esri World Imagery"),
        zoom: Number(site.zoom) || 19,
        widthPx: Number(site.widthPx) || 960,
        heightPx: Number(site.heightPx) || 640,
        widthM,
        heightM,
      },
      geocodeProvider: site.source === "google" ? "Google Maps" : "guardado en plano v1",
    },
    buildings,
  });

  return {
    doc,
    openedFromV1: true,
    v1GeometryBase: null,
  };
}

/** Package ProjectDocument v2 inside a valid drawing geometry payload (no Google bitmaps stored). */
export function serializeForRevision(doc, existingGeometry = null) {
  const safeDoc = cloneDoc(doc);
  const base = existingGeometry && typeof existingGeometry === "object" ? cloneDoc(existingGeometry) : { layers: [] };
  base.unitSystem = safeDoc.unitSystem || "imperial";
  base.site = {
    ...(base.site || {}),
    address: safeDoc.site.address,
    lat: safeDoc.site.lat,
    lng: safeDoc.site.lng,
    source: safeDoc.site.aerial?.source || "none",
    attribution: safeDoc.site.aerial?.attribution || "",
    zoom: safeDoc.site.aerial?.zoom || 19,
    widthPx: safeDoc.site.aerial?.widthPx || 960,
    heightPx: safeDoc.site.aerial?.heightPx || 640,
  };
  base.meta = { ...(base.meta && typeof base.meta === "object" ? base.meta : {}), studioV2: safeDoc };
  return base;
}
