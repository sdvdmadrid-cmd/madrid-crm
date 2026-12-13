/**
 * CAD outdoor-design intents. Used by the studio bar, bubble, and /api/cad/assist.
 */

export const CAD_ASSIST_TYPES = [
  "load_site",
  "draw_house",
  "patio_back",
  "patio_free",
  "fire_pit",
  "walk",
  "tree",
  "zoom_in",
  "zoom_out",
  "fit",
  "undo",
];

const TYPE_SET = new Set(CAD_ASSIST_TYPES);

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
    const key = type === "tree" ? `tree-${raw.count}` : type;
    if (seen.has(key)) continue;
    seen.add(key);
    const action = { type };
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

export function parseCadIntent(message = "", snapshot = {}) {
  const text = String(message || "").toLowerCase().trim();
  if (!text) {
    return { actions: [], reply: "Dime qué hacer: dirección, dibuja la casa, patio 20x20, fire pit, zoom, arrímalo." };
  }

  const pair = text.match(/(\d+)\s*(?:x|×|por)\s*(\d+)/i);
  const feet = Number((text.match(/(\d+)\s*(ft|pies|'|pie)\b/i) || [])[1] || 0);
  const widthFt = pair ? Number(pair[1]) : 0;
  const depthFt = pair ? Number(pair[2]) : feet;
  const actions = [];
  const bits = [];

  const address = extractCadAddress(message);
  if (address) {
    actions.push({ type: "load_site", query: address });
    bits.push(`Busco ${address}.`);
  } else if (/ubica|direcci[oó]n|address|donde est[aá]/.test(text) && !snapshot.hasSite) {
    return { actions: [], reply: "Pásame la dirección completa, por ejemplo: 1007 S Park Blvd, Streamwood IL." };
  }

  if (/dibuj|traza|marca|pon(?:me)? la casa|haz la casa|\bcasa\b|house|techo|edifici/.test(text)) {
    actions.push({ type: "draw_house" });
    bits.push("Marco la casa.");
  }

  const wantsPatio =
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
  if (/walk|camino|pasillo|entrada/.test(text)) {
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

  const cleaned = sanitizeCadActions(actions);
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
