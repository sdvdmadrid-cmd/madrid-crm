/**
 * Pure immutable command processor + undo/redo history for ProjectDocument v2.
 */
import {
  clamp,
  cloneDoc,
  createBuilding,
  createHardscape,
  createLight,
  createOpening,
  createPlant,
  createPlantingBed,
  createStructure,
  rectFootprint,
} from "./schema.js";

const MAX_HISTORY = 100;

export function applyCommand(doc, command) {
  if (!doc || !command?.type) return doc;
  const next = cloneDoc(doc);

  switch (command.type) {
    case "SET_SITE": {
      next.site = { ...next.site, ...(command.site || {}) };
      if (command.site?.aerial) {
        next.site.aerial = { ...next.site.aerial, ...command.site.aerial };
      }
      return next;
    }

    case "SET_TERRAIN": {
      next.terrain = { ...(next.terrain || {}), ...(command.terrain || {}) };
      if (next.propertyIntelligence) {
        const available = next.terrain?.status === "available" && next.terrain?.grid;
        next.propertyIntelligence = {
          ...next.propertyIntelligence,
          terrain: available
            ? {
                status: "available",
                provenance: "estimado",
                source: next.terrain.elevationSource,
                coverage: next.terrain.coverage,
                verticalDatum: next.terrain.verticalDatum,
                originElevationM: next.terrain.originElevationM,
                reason: next.terrain.reason || "Malla USGS 3DEP estimada. No es un levantamiento topográfico.",
              }
            : {
                status: "unavailable",
                provenance: "no-disponible",
                reason: next.terrain?.reason || "USGS 3DEP no está disponible. El terreno permanece plano estimado.",
              },
          missingEvidence: available
            ? (next.propertyIntelligence.missingEvidence || []).filter((item) => item !== "terrain")
            : [...new Set([...(next.propertyIntelligence.missingEvidence || []), "terrain"])],
        };
      }
      return next;
    }

    case "ADD_BUILDING": {
      next.buildings.push(createBuilding(command.building));
      return next;
    }

    case "UPDATE_BUILDING": {
      const idx = next.buildings.findIndex((b) => b.id === command.id);
      if (idx === -1) return doc;
      const cur = next.buildings[idx];
      const patch = command.patch || {};
      const updated = { ...cur, ...patch };
      if (patch.transform) updated.transform = { ...cur.transform, ...patch.transform };
      if (patch.roof) updated.roof = { ...cur.roof, ...patch.roof };
      if (patch.porch) updated.porch = { ...cur.porch, ...patch.porch };
      if (patch.wainscot) updated.wainscot = { ...(cur.wainscot || {}), ...patch.wainscot };
      if (patch.chimney) updated.chimney = { ...(cur.chimney || {}), ...patch.chimney };
      if (Array.isArray(patch.wings)) updated.wings = patch.wings;
      if (patch.materials) updated.materials = { ...cur.materials, ...patch.materials };
      if (patch.widthM !== undefined || patch.depthM !== undefined) {
        updated.widthM = clamp(patch.widthM ?? cur.widthM, 1.5, 45, cur.widthM);
        updated.depthM = clamp(patch.depthM ?? cur.depthM, 1.5, 45, cur.depthM);
        updated.footprint = rectFootprint(updated.widthM, updated.depthM);
        updated.isRect = true;
      }
      if (patch.wallHeightM !== undefined) {
        updated.wallHeightM = clamp(patch.wallHeightM, 2.0, 9.0, cur.wallHeightM);
      }
      if (patch.foundationHeightM !== undefined) {
        updated.foundationHeightM = clamp(patch.foundationHeightM, 0.1, 1.2, cur.foundationHeightM);
      }
      next.buildings[idx] = updated;
      return next;
    }

    case "DELETE_BUILDING": {
      const before = next.buildings.length;
      next.buildings = next.buildings.filter((b) => b.id !== command.id);
      return next.buildings.length === before ? doc : next;
    }

    case "ADD_OPENING": {
      const b = next.buildings.find((x) => x.id === command.buildingId);
      if (!b) return doc;
      b.openings.push(createOpening(command.opening));
      return next;
    }

    case "UPDATE_OPENING": {
      const b = next.buildings.find((x) => x.id === command.buildingId);
      if (!b) return doc;
      const oi = b.openings.findIndex((o) => o.id === command.openingId);
      if (oi === -1) return doc;
      b.openings[oi] = createOpening({ ...b.openings[oi], ...(command.patch || {}) });
      return next;
    }

    case "DELETE_OPENING": {
      const b = next.buildings.find((x) => x.id === command.buildingId);
      if (!b) return doc;
      const before = b.openings.length;
      b.openings = b.openings.filter((o) => o.id !== command.openingId);
      return b.openings.length === before ? doc : next;
    }

    case "ADD_HARDSCAPE": {
      const hs = createHardscape(command.hardscape);
      if (hs.points.length < 3) return doc;
      next.hardscapes.push(hs);
      return next;
    }

    case "UPDATE_HARDSCAPE": {
      const idx = next.hardscapes.findIndex((h) => h.id === command.id);
      if (idx === -1) return doc;
      const cur = next.hardscapes[idx];
      const patch = command.patch || {};
      const updated = { ...cur, ...patch };
      if (patch.border) updated.border = { ...cur.border, ...patch.border };
      if (patch.dx || patch.dz) {
        const dx = Number(patch.dx) || 0;
        const dz = Number(patch.dz) || 0;
        updated.points = cur.points.map((p) => ({ x: p.x + dx, z: p.z + dz }));
        delete updated.dx;
        delete updated.dz;
      }
      next.hardscapes[idx] = updated;
      return next;
    }

    case "SET_HARDSCAPE_VERTEX": {
      const hs = next.hardscapes.find((h) => h.id === command.id);
      if (!hs || !hs.points[command.vertexIndex]) return doc;
      hs.points[command.vertexIndex] = { x: Number(command.x) || 0, z: Number(command.z) || 0 };
      return next;
    }

    case "DELETE_HARDSCAPE": {
      const before = next.hardscapes.length;
      next.hardscapes = next.hardscapes.filter((h) => h.id !== command.id);
      return next.hardscapes.length === before ? doc : next;
    }

    case "ADD_BED": {
      const bed = createPlantingBed(command.bed);
      if (bed.points.length < 3) return doc;
      next.beds.push(bed);
      return next;
    }

    case "UPDATE_BED": {
      const idx = next.beds.findIndex((b) => b.id === command.id);
      if (idx === -1) return doc;
      const cur = next.beds[idx];
      const patch = command.patch || {};
      const updated = { ...cur, ...patch };
      if (patch.edging) updated.edging = { ...cur.edging, ...patch.edging };
      if (patch.dx || patch.dz) {
        const dx = Number(patch.dx) || 0;
        const dz = Number(patch.dz) || 0;
        updated.points = cur.points.map((p) => ({ x: p.x + dx, z: p.z + dz }));
        delete updated.dx;
        delete updated.dz;
      }
      next.beds[idx] = updated;
      return next;
    }

    case "SET_BED_VERTEX": {
      const bed = next.beds.find((b) => b.id === command.id);
      if (!bed || !bed.points[command.vertexIndex]) return doc;
      bed.points[command.vertexIndex] = { x: Number(command.x) || 0, z: Number(command.z) || 0 };
      return next;
    }

    case "DELETE_BED": {
      const before = next.beds.length;
      next.beds = next.beds.filter((b) => b.id !== command.id);
      return next.beds.length === before ? doc : next;
    }

    case "ADD_PLANT": {
      next.plants.push(createPlant(command.plant));
      return next;
    }

    case "UPDATE_PLANT": {
      const idx = next.plants.findIndex((p) => p.id === command.id);
      if (idx === -1) return doc;
      next.plants[idx] = createPlant({ ...next.plants[idx], ...(command.patch || {}) });
      return next;
    }

    case "DELETE_PLANT": {
      const before = next.plants.length;
      next.plants = next.plants.filter((p) => p.id !== command.id);
      return next.plants.length === before ? doc : next;
    }

    case "ADD_STRUCTURE": {
      if (!Array.isArray(next.structures)) next.structures = [];
      const st = createStructure(command.structure);
      if (st.kind !== "firepit" && st.points.length < 2) return doc;
      next.structures.push(st);
      return next;
    }

    case "UPDATE_STRUCTURE": {
      if (!Array.isArray(next.structures)) return doc;
      const idx = next.structures.findIndex((s) => s.id === command.id);
      if (idx === -1) return doc;
      next.structures[idx] = createStructure({ ...next.structures[idx], ...(command.patch || {}) });
      return next;
    }

    case "DELETE_STRUCTURE": {
      if (!Array.isArray(next.structures)) return doc;
      const before = next.structures.length;
      next.structures = next.structures.filter((s) => s.id !== command.id);
      return next.structures.length === before ? doc : next;
    }

    case "ADD_LIGHT": {
      if (!Array.isArray(next.lights)) next.lights = [];
      next.lights.push(createLight(command.light));
      return next;
    }

    case "DELETE_LIGHT": {
      if (!Array.isArray(next.lights)) return doc;
      const before = next.lights.length;
      next.lights = next.lights.filter((l) => l.id !== command.id);
      return next.lights.length === before ? doc : next;
    }

    case "REPLACE_DOCUMENT": {
      return cloneDoc(command.doc);
    }

    default:
      return doc;
  }
}

export function pushHistory(past, currentDoc) {
  const next = [...past, cloneDoc(currentDoc)];
  if (next.length > MAX_HISTORY) next.shift();
  return next;
}
