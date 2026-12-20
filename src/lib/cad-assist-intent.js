/**
 * CAD outdoor-design intents. Used by the studio bar, bubble, and /api/cad/assist.
 */

import { colorFromWord, roofColorFromWord, roofMaterialFromWord, sidingTypeFromWord, normalizeHex } from "./cad-house-materials.js";

export const CAD_ASSIST_TYPES = [
  "load_site",
  "style_house",
  "draw_house",
  "trace_house",
  "add_door",
  "add_deck",
  "add_bed",
  "walk_door",
  "patio_back",
  "patio_free",
  "fire_pit",
  "walk",
  "tree",
  "zoom_in",
  "zoom_out",
  "fit",
  "undo",
  "show_3d",
  "set_surface",
  "front_modern",
  "quote",
];

const TYPE_SET = new Set(CAD_ASSIST_TYPES);
const SIDES = ["back", "front", "left", "right"];

export function extractCadAddress(message = "") {
  const text = String(message || "").trim();
  const labeled = text.match(
    /(?:ubica|busca|abre|carga|direcci[oó]n(?:\s+es)?|address|en)\s+(?:\w+\s+)?(\d{2,5}\s+.{8,90})/i,
  );
  if (labeled?.[1]) return labeled[1].replace(/[?.!]+$/, "").trim();
  const street = text.match(
    /(\d{2,5}\s+[a-z0-9 .,'#-]{5,70}(?:blvd|boulevard|st\b|street|ave|avenue|rd\b|road|dr\b|drive|ln\b|lane|ct\b|il\b|illinois|tx\b|ca\b).*)/i,
  );
  return street?.[1] ? street[1].replace(/[?.!]+$/, "").trim() : "";
}

export function sanitizeCadActions(actions = []) {
  if (!Array.isArray(actions)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of actions) {
    const type = String(raw?.type || "");
    if (!TYPE_SET.has(type)) continue;
    const side = SIDES.includes(raw.side) ? raw.side : "";
    const key =
      type === "tree"
        ? `tree-${raw.count}`
        : type === "set_surface"
          ? `set_surface-${raw.target || "walk"}-${raw.material || "brick"}`
          : ["draw_house", "add_door", "add_deck", "add_bed", "walk_door"].includes(type)
            ? `${type}-${raw.kind || raw.buildingType || ""}-${side}-${raw.widthFt || ""}-${raw.depthFt || ""}`
            : type;
    if (seen.has(key)) continue;
    seen.add(key);
    const action = { type };
    const clampFt = (value, min, max, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= min ? Math.min(max, n) : fallback;
    };
    if (type === "draw_house") {
      action.widthFt = clampFt(raw.widthFt, 8, 200, 0);
      action.depthFt = clampFt(raw.depthFt, 8, 200, 0);
      if (!action.widthFt || !action.depthFt) {
        action.widthFt = 0;
        action.depthFt = 0;
      }
      action.buildingType = ["house", "garage", "shed", "other"].includes(raw.buildingType) ? raw.buildingType : "house";
      action.stories = Number(raw.stories) === 2 ? 2 : 1;
      action.roofType = ["gable", "hip", "flat"].includes(raw.roofType) ? raw.roofType : "gable";
      if (side) action.doorSide = side;
    }
    if (type === "add_door") {
      action.kind = ["door", "slider", "window", "garage"].includes(raw.kind) ? raw.kind : "door";
      action.side = side || "back";
    }
    if (type === "add_deck") {
      action.widthFt = clampFt(raw.widthFt, 4, 80, 16);
      action.depthFt = clampFt(raw.depthFt, 4, 60, 12);
      action.side = side || "back";
      action.atDoor = Boolean(raw.atDoor);
      action.heightIn = clampFt(raw.heightIn, 0, 120, 24);
    }
    if (type === "add_bed") {
      action.widthFt = clampFt(raw.widthFt, 2, 120, 20);
      action.depthFt = clampFt(raw.depthFt, 2, 60, 6);
      action.side = side || "front";
    }
    if (type === "walk_door") {
      action.side = side || "front";
      action.widthFt = clampFt(raw.widthFt, 2, 12, 4);
      action.lengthFt = clampFt(raw.lengthFt, 4, 200, 0);
    }
    if (type === "patio_back" && side) action.side = side;
    if (type === "patio_back" || type === "patio_free") {
      action.widthFt = Number(raw.widthFt || 0) > 4 ? Number(raw.widthFt) : type === "patio_free" ? 24 : 0;
      action.depthFt = Number(raw.depthFt || 0) > 4 ? Number(raw.depthFt) : type === "patio_free" ? 24 : 14;
    }
    if (type === "tree") action.count = Math.min(8, Math.max(1, Number(raw.count || 3)));
    if (type === "walk") {
      action.lengthFt = Number(raw.lengthFt || 0) > 4 ? Number(raw.lengthFt) : 18;
      action.widthFt = Number(raw.widthFt || 0) > 2 ? Number(raw.widthFt) : 4;
    }
    if (type === "load_site" && raw.query) action.query = String(raw.query).slice(0, 200);
    if (type === "set_surface") {
      action.target = ["walk", "patio", "hardscape"].includes(raw.target) ? raw.target : "walk";
      action.material = ["brick", "porcelain", "concrete", "paver", "flagstone"].includes(raw.material) ? raw.material : "brick";
    }
    if (type === "style_house") {
      const pick = (value, list) => (list.includes(value) ? value : "");
      const hex = (value) => normalizeHex(value, "");
      action.sidingType = pick(raw.sidingType, ["vinyl-lap", "dutch-lap", "board-batten", "shake", "fiber-cement", "brick", "stone", "stucco", "clapboard"]);
      action.sidingColor = hex(raw.sidingColor);
      action.roofMaterial = pick(raw.roofMaterial, ["asphalt", "metal", "tile", "slate", "membrane"]);
      action.roofColor = hex(raw.roofColor);
      action.roofType = pick(raw.roofType, ["gable", "hip", "shed", "flat"]);
      action.roofPitch = Number(raw.roofPitch) >= 1 && Number(raw.roofPitch) <= 18 ? Number(raw.roofPitch) : 0;
      action.doorColor = hex(raw.doorColor);
      action.doorStyle = pick(raw.doorStyle, ["entry-panel", "entry-glass", "entry-double", "french", "sliding"]);
      action.windowColor = hex(raw.windowColor);
      action.windowStyle = pick(raw.windowStyle, ["single-hung", "double-hung", "casement", "window-slider", "picture", "bay", "arched"]);
      action.windowCount = Math.min(24, Math.max(0, Math.round(Number(raw.windowCount) || 0)));
      if (!Object.entries(action).some(([key, value]) => key !== "type" && value)) continue;
    }
    out.push(action);
  }
  return out;
}

export function mergeCadAssist(rules = {}, ai = {}) {
  const ruleActions = sanitizeCadActions(rules.actions);
  const aiActions = sanitizeCadActions(ai.actions);
  const actions = sanitizeCadActions([...ruleActions, ...aiActions]);
  const reply = ruleActions.length ? rules.reply : String(ai.reply || rules.reply || "").slice(0, 400);
  return { actions, reply: String(reply || "").slice(0, 400) };
}

function sideOf(clause = "", fallback = "") {
  if (/atr[aá]s|trasera|trasero|fondo|back|detr[aá]s/.test(clause)) return "back";
  if (/frente|frontal|delante|delantera|calle|front|street/.test(clause)) return "front";
  if (/derecha|lado derecho|right|este\b/.test(clause)) return "right";
  if (/izquierda|lado izquierdo|left|oeste\b/.test(clause)) return "left";
  return fallback;
}

function sizeOf(clause = "") {
  const m = clause.match(/(\d+(?:\.\d+)?)\s*(?:ft|pies|pie|')?\s*(?:x|×|por|by)\s*(\d+(?:\.\d+)?)/i);
  return m ? { widthFt: Number(m[1]), depthFt: Number(m[2]) } : null;
}

/**
 * House / door / deck / garden / walk-to-street clauses. Returns the actions plus the
 * text that is left over for the legacy patio/zoom rules.
 */
const COUNT_WORDS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12 };

/** "siding azul", "techo negro", "puerta roja", "6 ventanas" → a partial style_house spec (or null). */
export function parseFinishClause(clause = "") {
  const text = String(clause || "").toLowerCase();
  const spec = {};
  const bits = [];
  if (/siding|revestimiento|fachada|paredes?\b|exterior/.test(text) || (/\bcasa\b/.test(text) && /ladrillo|piedra|estuco|stucco/.test(text))) {
    const type = sidingTypeFromWord(text);
    const color = colorFromWord(text.replace(/siding|revestimiento|fachada|paredes?|exterior/g, " "));
    if (type || color) {
      spec.sidingType = type || (color ? "vinyl-lap" : "");
      spec.sidingColor = color;
      bits.push(`Siding${color ? " del color pedido" : ""}.`);
    }
  } else if (/techo|tejado|\broof\b/.test(text)) {
    spec.roofColor = roofColorFromWord(text);
    spec.roofMaterial = roofMaterialFromWord(text);
    if (/cuatro aguas|\bhip\b/.test(text)) spec.roofType = "hip";
    else if (/una agua|\bshed\b|monopendiente/.test(text)) spec.roofType = "shed";
    else if (/plano|\bflat\b/.test(text)) spec.roofType = "flat";
    else if (/dos aguas|gable/.test(text)) spec.roofType = "gable";
    const pitch = text.match(/(\d{1,2})\s*\/\s*12/);
    if (pitch) spec.roofPitch = Number(pitch[1]);
    if (spec.roofColor || spec.roofMaterial || spec.roofType || spec.roofPitch) bits.push("Techo.");
    else return null;
  } else if (/ventana/.test(text)) {
    const digit = text.match(/(\d{1,2})\s*ventanas?/);
    const word = text.match(/\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\s+ventanas?/);
    const count = digit ? Number(digit[1]) : word ? COUNT_WORDS[word[1]] : 0;
    const color = colorFromWord(text.replace(/ventanas?/g, " "));
    if (count > 1 || (count && color) || color) {
      spec.windowCount = count;
      spec.windowColor = color;
      if (/casement|batiente/.test(text)) spec.windowStyle = "casement";
      else if (/doble hung|double hung/.test(text)) spec.windowStyle = "double-hung";
      else if (/corrediza|slider/.test(text)) spec.windowStyle = "window-slider";
      else if (/arqueada|arched/.test(text)) spec.windowStyle = "arched";
      else if (/bay|salient/.test(text)) spec.windowStyle = "bay";
      bits.push(`${count || ""} ventana(s).`.trim());
    } else return null;
  } else if (/puerta/.test(text) && !/garaje|garage|corrediza|slider/.test(text)) {
    const color = colorFromWord(text.replace(/puerta/g, " "));
    const doble = /doble|francesa|french/.test(text);
    if (color || doble) {
      spec.doorColor = color;
      if (/francesa|french/.test(text)) spec.doorStyle = "french";
      else if (/doble/.test(text)) spec.doorStyle = "entry-double";
      else if (/vidrio|glass/.test(text)) spec.doorStyle = "entry-glass";
      bits.push("Puerta.");
    } else return null;
  } else return null;
  return { spec, bits };
}

function parseStructures(text = "") {
  const clauses = text.split(/\s*(?:,|;|\by\b|\bluego\b|\bademás\b|\band\b|\bcon\b)\s*/).filter(Boolean);
  const actions = [];
  const bits = [];
  const rest = [];
  const finish = {};
  for (const clause of clauses) {
    const parsed = parseFinishClause(clause);
    if (parsed) {
      for (const [key, value] of Object.entries(parsed.spec)) if (value) finish[key] = value;
      bits.push(...parsed.bits);
      continue;
    }
    const size = sizeOf(clause);
    const hasDoorWord = /puerta|door|corrediza|slider/.test(clause);
    if (/\bdeck\b|tarima|terraza de madera|\bterraza\b/.test(clause)) {
      const heightMatch = clause.match(/(\d{1,3})\s*(?:in\b|pulgadas|")/);
      actions.push({
        type: "add_deck",
        widthFt: size?.widthFt || 16,
        depthFt: size?.depthFt || 12,
        side: sideOf(clause, "back"),
        atDoor: hasDoorWord,
        heightIn: heightMatch ? Number(heightMatch[1]) : 24,
      });
      bits.push(`Deck ${size?.widthFt || 16}×${size?.depthFt || 12} ft${hasDoorWord ? " a la puerta" : ""}.`);
    } else if (/jard[ií]n|jardinera|cama de plantas|bancal|flower ?bed|garden|planting bed/.test(clause)) {
      actions.push({
        type: "add_bed",
        widthFt: size?.widthFt || 20,
        depthFt: size?.depthFt || 6,
        side: sideOf(clause, "front"),
      });
      bits.push(`Jardín ${size?.widthFt || 20}×${size?.depthFt || 6} ft.`);
    } else if (/camino|sendero|pasillo|walkway|banqueta/.test(clause) && /calle|street|puerta|frente|entrada|door/.test(clause)) {
      actions.push({ type: "walk_door", side: sideOf(clause, "front"), widthFt: 4 });
      bits.push("Camino de la puerta a la calle.");
    } else if (/\b(casa|house|garaje|garage|cochera|shed|bodega|edificio)\b/.test(clause) && size && !/patio|deck/.test(clause)) {
      const type = /garaje|garage|cochera/.test(clause) ? "garage" : /shed|bodega/.test(clause) ? "shed" : "house";
      actions.push({
        type: "draw_house",
        widthFt: size.widthFt,
        depthFt: size.depthFt,
        buildingType: type,
        doorSide: hasDoorWord ? sideOf(clause, "back") : undefined,
        stories: /2 pisos|dos pisos|two stor|2 stor/.test(clause) ? 2 : 1,
        roofType: /hip|cuatro aguas/.test(clause) ? "hip" : /plano|flat/.test(clause) ? "flat" : "gable",
      });
      bits.push(`${type === "house" ? "Casa" : type} ${size.widthFt}×${size.depthFt} ft.`);
    } else if (hasDoorWord || /ventana|window/.test(clause)) {
      const kind = /ventana|window/.test(clause) ? "window" : /corrediza|slider/.test(clause) ? "slider" : /garaje|garage/.test(clause) ? "garage" : "door";
      actions.push({ type: "add_door", kind, side: sideOf(clause, "back") });
      bits.push(`${kind === "window" ? "Ventana" : "Puerta"} ${sideOf(clause, "back") === "back" ? "atrás" : sideOf(clause, "back")}.`);
    } else {
      rest.push(clause);
    }
  }
  if (Object.keys(finish).length) actions.unshift({ type: "style_house", ...finish });
  return { actions, bits, rest: rest.join(" y ") };
}

export function parseCadIntent(message = "", rawSnapshot = {}) {
  const original = String(message || "").toLowerCase().trim();
  if (!original) {
    return { actions: [], reply: "Dime qué hacer: dirección, dibuja la casa, patio 20x20, fire pit, zoom, arrímalo." };
  }
  const structures = parseStructures(original);
  const text = structures.rest;
  const snapshot = {
    ...rawSnapshot,
    hasHouse: Boolean(rawSnapshot.hasHouse) || structures.actions.some((a) => a.type === "draw_house" || a.type === "style_house"),
  };
  const structureActions = structures.actions;

  const pair = text.match(/(\d+)\s*(?:x|×|por)\s*(\d+)/i);
  const feet = Number((text.match(/(\d+)\s*(ft|pies|'|pie)\b/i) || [])[1] || 0);
  const widthFt = pair ? Number(pair[1]) : 0;
  const depthFt = pair ? Number(pair[2]) : feet;
  const actions = [];
  const bits = [...structures.bits];

  const address = extractCadAddress(message);
  if (address) {
    actions.push({ type: "load_site", query: address });
    bits.push(`Busco ${address}.`);
  } else if (/ubica|direcci[oó]n|address|donde est[aá]/.test(text) && !snapshot.hasSite) {
    return { actions: [], reply: "Pásame la dirección completa, por ejemplo: 1007 S Park Blvd, Streamwood IL." };
  }

  const wantsRealHouse = Boolean(address) && /casa|house|foto|imagen|3d/.test(original);
  const wantsAiTrace =
    wantsRealHouse ||
    ((/pirate|delimita|detecta|outline|escanea|reconoce|calca/.test(text) && /casa|house|techo|roof|edifici/.test(text)) ||
      /traza (?:la )?casa|marca (?:la )?casa (?:sobre|en)|copia (?:la )?casa|casa sobre (?:la )?(?:foto|sat|imagen)/.test(text));
  if (wantsAiTrace && !pair) {
    actions.push({ type: "trace_house" });
    bits.push(wantsRealHouse ? "Tomo la foto de esa dirección, trazo la casa y la pongo en 3D." : "Trazo la casa sobre la foto con IA y acerco la vista.");
  } else if (/dibuj|traza|marca|pon(?:me)? la casa|haz la casa|\bcasa\b|house|techo|edifici/.test(text)) {
    actions.push({ type: "draw_house" });
    bits.push("Marco la casa.");
  }

  const wantsFrontModern = /hardscape/.test(original) && /frente|enfrente|frontal|delante|moderno|modern/.test(original);
  if (wantsFrontModern) {
    actions.push({ type: "front_modern" });
    bits.push("Hardscape moderno al frente: porcelánico 24×24, sidewalk y camas laterales.");
  }

  const wantsBrickWalk = /ladrillo|brick|clay/.test(original) && /sidewalk|banqueta|camino|pasillo|acera/.test(original);
  if (wantsBrickWalk) {
    actions.push({ type: "set_surface", target: "walk", material: "brick" });
    bits.push("Sidewalk en ladrillo de barro 4×8.");
  } else if (/porcel[aá]n/.test(original) && /sidewalk|banqueta|camino|hardscape|patio/.test(original)) {
    actions.push({
      type: "set_surface",
      target: /sidewalk|banqueta|camino/.test(original) ? "walk" : "hardscape",
      material: "porcelain",
    });
    bits.push("Superficie en porcelánico 24×24.");
  }

  if (/precio|cu[aá]nto|cotiza|medidas|qu[eé] material|materiales/.test(original)) {
    actions.push({ type: "quote" });
    bits.push("Mido el diseño y calculo el precio con la lista de instalación.");
  }
  if (/3d|tres d|en 3d|foto en/.test(original) || wantsRealHouse || wantsFrontModern) {
    actions.push({ type: "show_3d" });
    bits.push("Abro el 3D con la foto del terreno.");
  }

  const wantsPatio =
    !wantsFrontModern &&
    /patio|paver|adoqu[ií]n|atrás|atras|backyard|detrás|detras|haz un patio|as un patio|pégalo|pegalo|arrim|junto|placa|hardscape/.test(
      text,
    );
  const nudgeOnly = /arrim|pega|junto|mu[eé]ve|acerco|arrimo/.test(text) && !/zoom/.test(text);
  const freePatio =
    wantsPatio &&
    (widthFt > 4 || depthFt > 4) &&
    !/atrás|atras|backyard|detrás|detras|pegad|arrim|junto a la casa/.test(text) &&
    !snapshot.hasHouse;

  if (freePatio) {
    actions.push({
      type: "patio_free",
      widthFt: widthFt > 4 ? widthFt : depthFt > 4 ? depthFt : 24,
      depthFt: depthFt > 4 ? depthFt : widthFt > 4 ? widthFt : 24,
    });
    bits.push(`Patio libre ${widthFt > 4 ? widthFt : 24}×${depthFt > 4 ? depthFt : 24} ft.`);
  } else if (wantsPatio || nudgeOnly) {
    actions.push({
      type: "patio_back",
      widthFt: widthFt > 4 ? widthFt : 0,
      depthFt: depthFt > 4 ? depthFt : 14,
    });
    bits.push(
      widthFt > 4 ? `Patio ${widthFt}×${depthFt} ft atrás.` : `Patio ${depthFt > 4 ? depthFt : 14} ft atrás, pegado a la casa.`,
    );
  }

  if (/fire|fogat|fuego|pit/.test(text)) {
    actions.push({ type: "fire_pit" });
    bits.push("Fire pit.");
  }
  if (!wantsBrickWalk && /walk|camino|pasillo|entrada/.test(text)) {
    actions.push({
      type: "walk",
      lengthFt: depthFt > 4 && !wantsPatio ? depthFt : 18,
      widthFt: widthFt > 2 && !pair ? widthFt : 4,
    });
    bits.push("Camino.");
  }
  if (/tree|árbol|arbol|plant/.test(text)) {
    const count = Math.min(8, Math.max(1, feet || 3));
    actions.push({ type: "tree", count });
    bits.push(`${count} árboles.`);
  }

  if (/centra|center|en medio|recen/.test(text)) {
    actions.push({ type: "fit" });
    bits.push("Centro la casa.");
  }
  if (
    (/zoom|alej|rueda|acercar (el )?mapa|ago zoom|haz zoom|ampl[ií]a|reduce (el )?plano|m[aá]s cerca|m[aá]s lejos/.test(
      text,
    ) ||
      (/acerc/.test(text) && /zoom|mapa|plano/.test(text))) &&
    !nudgeOnly
  ) {
    actions.push({ type: /alej|out|lejos|reduce/.test(text) ? "zoom_out" : "zoom_in" });
    bits.push("Ajusto el zoom.");
  }
  if (/undo|deshaz|deshacer|atrás eso|borra eso/.test(text) && !wantsPatio) {
    actions.push({ type: "undo" });
    bits.push("Deshago.");
  }

  if (snapshot.hasSite && !snapshot.hasHouse && actions.some((item) => item.type === "patio_back" || item.type === "fire_pit" || item.type === "walk")) {
    if (!actions.some((item) => item.type === "draw_house")) actions.unshift({ type: "draw_house" });
    bits.unshift("Primero marco la casa.");
  }

  const cleaned = sanitizeCadActions([...structureActions, ...actions]);
  if (!cleaned.length) {
    if (snapshot.hasSite && !snapshot.hasHouse) {
      return { actions: [{ type: "draw_house" }], reply: "Marco la casa en el satélite. Luego el patio." };
    }
    return {
      actions: [],
      reply: "Dime qué hacer en el plano: “dibuja la casa”, “patio atrás 20x20”, “arrímalo”, “zoom”, “fire pit”.",
    };
  }
  return { actions: cleaned, reply: bits.join(" ") || "Va, lo dibujo." };
}
