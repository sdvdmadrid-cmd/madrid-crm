/**
 * Pure quantity / takeoff computation for ProjectDocument v2.
 * Output lines follow the FieldBaseApp Estimator contract (label, qty, unit, layer, productId, sourceShapeIds, info).
 * NEVER includes geometry polygons.
 */
import { CUYD_PER_CUM, FEET_PER_METER, PROVENANCE, SQFT_PER_SQM } from "./schema.js";
import { computeWallConstruction } from "./wall-construction.js";

export function polygonAreaM2(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.abs(sum) / 2;
}

export function polygonPerimeterM(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return sum;
}

export function computeBuildingMetrics(b) {
  const areaM2 = b.footprint?.length >= 3 ? polygonAreaM2(b.footprint) : (b.widthM || 0) * (b.depthM || 0);
  const perimM = b.footprint?.length >= 3 ? polygonPerimeterM(b.footprint) : 2 * ((b.widthM || 0) + (b.depthM || 0));
  const totalWallH = (b.wallHeightM || 2.75) * (b.stories === 2 ? 1.9 : b.stories === 1.5 ? 1.4 : 1);
  const openingAreaM2 = (b.openings || []).reduce((acc, o) => acc + (o.widthM || 0) * (o.heightM || 0), 0);
  const netWallM2 = Math.max(0, perimM * totalWallH - openingAreaM2);
  const pitchSlope = b.roof?.type === "flat" ? 1.0 : Math.sqrt(1 + ((b.roof?.pitch || 6) / 12) ** 2);
  const oh = b.roof?.overhangM || 0.4;
  const roofPlanM2 = ((b.widthM || 0) + oh * 2) * ((b.depthM || 0) + oh * 2);
  const roofM2 = roofPlanM2 * pitchSlope;

  return {
    footprintSqFt: areaM2 * SQFT_PER_SQM,
    perimeterFt: perimM * FEET_PER_METER,
    netWallSqFt: netWallM2 * SQFT_PER_SQM,
    roofSqFt: roofM2 * SQFT_PER_SQM,
    areaM2,
    perimM,
  };
}

export function computeTakeoff(doc) {
  if (!doc) {
    return {
      landscapeLines: [],
      buildingLines: [],
      totals: {
        hardscapeSqFt: 0,
        bedSqFt: 0,
        mulchCuYd: 0,
        plantCount: 0,
        wallLengthFt: 0,
        wallBlocks: 0,
        wallCaps: 0,
        wallGravelCuYd: 0,
      },
    };
  }
  const landscapeLines = [];
  const buildingLines = [];
  let hardscapeSqFt = 0;
  let bedSqFt = 0;
  let mulchCuYd = 0;
  let wallLengthFt = 0;
  let wallBlocks = 0;
  let wallCaps = 0;
  let wallGravelCuYd = 0;

  for (const b of doc.buildings || []) {
    const m = computeBuildingMetrics(b);
    buildingLines.push({
      label: `${b.name} — huella`,
      qty: Number(m.footprintSqFt.toFixed(1)),
      unit: "sq_ft",
      layer: "building",
      productId: "",
      sourceShapeIds: [b.id],
      info: true,
    });
  }

  for (const hs of doc.hardscapes || []) {
    const aM2 = polygonAreaM2(hs.points);
    const pM = polygonPerimeterM(hs.points);
    const sqFt = aM2 * SQFT_PER_SQM;
    const perimFt = pM * FEET_PER_METER;
    hardscapeSqFt += sqFt;
    landscapeLines.push({
      label: `${hs.name} (${hs.materialId})`,
      qty: Number(sqFt.toFixed(1)),
      unit: "sq_ft",
      layer: "surface",
      productId: hs.productId || "",
      sourceShapeIds: [hs.id],
      info: false,
      meta: { perimFt: Number(perimFt.toFixed(1)) },
    });
    if (hs.border?.enabled && perimFt > 0) {
      landscapeLines.push({
        label: `Borde ${hs.name}`,
        qty: Number(perimFt.toFixed(1)),
        unit: "ln_ft",
        layer: "border",
        productId: "",
        sourceShapeIds: [hs.id],
        info: false,
      });
    }
  }

  for (const bed of doc.beds || []) {
    const aM2 = polygonAreaM2(bed.points);
    const pM = polygonPerimeterM(bed.points);
    const sqFt = aM2 * SQFT_PER_SQM;
    const cuYd = aM2 * (bed.depthM || 0.08) * CUYD_PER_CUM;
    bedSqFt += sqFt;
    mulchCuYd += cuYd;
    landscapeLines.push({
      label: `${bed.name} — área`,
      qty: Number(sqFt.toFixed(1)),
      unit: "sq_ft",
      layer: "bed",
      productId: bed.productId || "",
      sourceShapeIds: [bed.id],
      info: false,
    });
    landscapeLines.push({
      label: `${bed.name} — ${bed.materialId === "river-rock" ? "piedra" : "mulch"} (${Math.round((bed.depthM || 0.08) * 39.37)} in)`,
      qty: Number(cuYd.toFixed(2)),
      unit: "cu_yd",
      layer: "fill",
      productId: "",
      sourceShapeIds: [bed.id],
      info: false,
    });
    if (bed.edging?.enabled) {
      landscapeLines.push({
        label: `Borde ${bed.name}`,
        qty: Number((pM * FEET_PER_METER).toFixed(1)),
        unit: "ln_ft",
        layer: "edging",
        productId: "",
        sourceShapeIds: [bed.id],
        info: false,
      });
    }
  }

  // Group plants by species
  const bySpecies = new Map();
  for (const p of doc.plants || []) {
    const key = p.speciesId || p.name;
    const entry = bySpecies.get(key) || { name: p.name, ids: [], count: 0 };
    entry.count += 1;
    entry.ids.push(p.id);
    bySpecies.set(key, entry);
  }
  for (const [, entry] of bySpecies) {
    landscapeLines.push({
      label: entry.name,
      qty: entry.count,
      unit: "ea",
      layer: "plant",
      productId: "",
      sourceShapeIds: entry.ids,
      info: false,
    });
  }

  // Additive lines for optional structures (retaining walls, fences, fire pits)
  for (const st of doc.structures || []) {
    if (st.kind === "firepit") {
      landscapeLines.push({
        label: st.name || "Fogatero",
        qty: 1,
        unit: "ea",
        layer: "structure",
        productId: st.productId || "",
        sourceShapeIds: [st.id],
        info: false,
      });
    } else if (Array.isArray(st.points) && st.points.length >= 2) {
      let lenM = 0;
      for (let i = 0; i < st.points.length - 1; i++) {
        lenM += Math.hypot(st.points[i + 1].x - st.points[i].x, st.points[i + 1].z - st.points[i].z);
      }
      if (lenM > 0.05) {
        const lengthFt = Number((lenM * FEET_PER_METER).toFixed(1));
        landscapeLines.push({
          label: `${st.name || (st.kind === "fence" ? "Cerca" : "Muro")} (${st.materialId || ""})`,
          qty: lengthFt,
          unit: "ln_ft",
          layer: "structure",
          productId: st.productId || "",
          sourceShapeIds: [st.id],
          info: false,
        });
        if (st.kind !== "fence") {
          const wall = computeWallConstruction(st);
          wallLengthFt += wall.lengthFt;
          wallBlocks += wall.purchaseBlocks;
          wallCaps += wall.purchaseCaps;
          wallGravelCuYd += wall.gravelCuYd;
          const wallMeta = {
            provenance: PROVENANCE.CALCULATED,
            courses: wall.courses,
            heightM: wall.heightM,
            thicknessM: wall.thicknessM,
            source: "document-geometry+construction-rules",
          };
          if (wall.purchaseBlocks > 0) {
            landscapeLines.push({
              label: `${st.name || "Muro"} — bloques`,
              qty: wall.purchaseBlocks,
              unit: "ea",
              layer: "wall-block",
              productId: st.productId || "",
              sourceShapeIds: [st.id],
              info: false,
              service: true,
              wastePct: 0,
              meta: { ...wallMeta, installed: wall.installedBlocks },
            });
          }
          if (wall.purchaseCaps > 0) {
            landscapeLines.push({
              label: `${st.name || "Muro"} — tapas`,
              qty: wall.purchaseCaps,
              unit: "ea",
              layer: "wall-cap",
              productId: "",
              sourceShapeIds: [st.id],
              info: false,
              service: true,
              wastePct: 0,
              meta: { ...wallMeta, installed: wall.installedCaps, cornerCaps: wall.cornerCaps },
            });
          }
          if (wall.gravelCuYd > 0) {
            landscapeLines.push({
              label: `${st.name || "Muro"} — grava de base y drenaje`,
              qty: Number(wall.gravelCuYd.toFixed(2)),
              unit: "cu_yd",
              layer: "wall-gravel",
              productId: "",
              sourceShapeIds: [st.id],
              info: false,
              service: true,
              wastePct: 0,
              meta: {
                ...wallMeta,
                baseCuYd: Number(wall.baseGravelCuYd.toFixed(3)),
                drainCuYd: Number(wall.drainGravelCuYd.toFixed(3)),
                drainFaces: 1,
              },
            });
          }
        }
      }
    }
  }

  if ((doc.lights || []).length > 0) {
    landscapeLines.push({
      label: "Luminarias de camino",
      qty: doc.lights.length,
      unit: "ea",
      layer: "light",
      productId: "",
      sourceShapeIds: doc.lights.map((l) => l.id),
      info: false,
    });
  }

  return {
    landscapeLines,
    buildingLines,
    totals: {
      hardscapeSqFt: Number(hardscapeSqFt.toFixed(1)),
      bedSqFt: Number(bedSqFt.toFixed(1)),
      mulchCuYd: Number(mulchCuYd.toFixed(2)),
      plantCount: (doc.plants || []).length,
      wallLengthFt: Number(wallLengthFt.toFixed(1)),
      wallBlocks,
      wallCaps,
      wallGravelCuYd: Number(wallGravelCuYd.toFixed(2)),
    },
  };
}
