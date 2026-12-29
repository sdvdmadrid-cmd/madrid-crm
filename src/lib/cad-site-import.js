import { INCHES_PER_METER, metersPerPixel } from "./cad-geo.js";

/** Imagery sources in fallback order. */
export const SITE_SOURCES = ["google", "esri", "generated"];

/** Google Static Maps: logical size (max 640) rendered at scale=2 for sharper pixels, same ground footprint. */
export const GOOGLE_STATIC = { zoom: 20, widthPx: 640, heightPx: 426, scale: 2 };

/**
 * Ground footprint of a Google Static Maps image. `scale=2` doubles pixels but NOT the ground area,
 * so the footprint depends only on logical size + zoom + latitude.
 */
export function googleStaticGround({ lat, zoom = GOOGLE_STATIC.zoom, widthPx = GOOGLE_STATIC.widthPx, heightPx = GOOGLE_STATIC.heightPx, scale = GOOGLE_STATIC.scale } = {}) {
  const mpp = metersPerPixel(lat, zoom); // per logical pixel
  const s = Number(scale) >= 2 ? 2 : 1;
  return {
    metersPerLogicalPixel: mpp,
    metersPerImagePixel: mpp / s,
    imageWidthPx: widthPx * s,
    imageHeightPx: heightPx * s,
    widthIn: mpp * widthPx * INCHES_PER_METER,
    heightIn: mpp * heightPx * INCHES_PER_METER,
  };
}

/** Ordered list of sources to try, starting from the preferred one. Always ends with "generated". */
export function buildSourceChain({ googleConfigured = false, preferred = "" } = {}) {
  const available = SITE_SOURCES.filter((source) => source !== "google" || googleConfigured);
  const first = available.includes(preferred) ? preferred : available[0];
  const chain = [first, ...available.filter((source) => source !== first)];
  if (!chain.includes("generated")) chain.push("generated");
  return chain;
}

/** Map a failed Google/HTTP status into a stable code + friendly Spanish message. */
export function classifyImageryError({ status = 0, text = "", timedOut = false } = {}) {
  const body = String(text || "").toLowerCase();
  if (timedOut) return { code: "timeout", message: "La fuente tardó demasiado en responder." };
  if (status === 429 || /quota|over_query_limit|rate/.test(body)) {
    return { code: "quota", message: "Se alcanzó el límite de uso." };
  }
  if (status === 401 || status === 403 || /api key|keyinvalid|request_denied|not authorized|referer|billing/.test(body)) {
    return { code: "key_invalid", message: "La llave no es válida o no tiene Static Maps activado." };
  }
  if (status === 404 || status === 400) return { code: "no_imagery", message: "No hay imagen para ese punto." };
  return { code: "unavailable", message: "La fuente no está disponible ahora." };
}

/** Friendly message when a source is skipped, for the fallback notice. */
export function fallbackMessage(from, to, reason = "") {
  const names = { google: "Google", esri: "Esri", generated: "plano generado" };
  return `${names[from] || from} no respondió${reason ? ` (${reason})` : ""}. Usando ${names[to] || to}.`;
}

/**
 * Two-point calibration: user clicks two points on an image of natural size (imgW x imgH px)
 * that are `knownFt` apart in reality. Returns the real-world width/height of the whole image in inches.
 */
export function calibrateReference({ p1, p2, knownFt, imgW, imgH } = {}) {
  const distPx = Math.hypot(Number(p2?.x) - Number(p1?.x), Number(p2?.y) - Number(p1?.y));
  const feet = Number(knownFt);
  if (!(distPx > 0) || !(feet > 0) || !(imgW > 0) || !(imgH > 0)) return null;
  const inchesPerPx = (feet * 12) / distPx;
  return { widthIn: imgW * inchesPerPx, heightIn: imgH * inchesPerPx, inchesPerPx };
}

export function googleEarthUrl(address) {
  const q = String(address || "").trim();
  return q ? `https://earth.google.com/web/search/${encodeURIComponent(q)}` : "https://earth.google.com/web/";
}
