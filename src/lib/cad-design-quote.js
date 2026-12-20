/**
 * Price a drawn design from measured geometry × the FieldBase price book.
 * The model never invents the number.
 */

import { polygonArea } from "./cad-geometry.js";
import { hardscapeOuterRect, listAllShapes } from "./cad-hardscape-design.js";
import { bedTakeoffLines } from "./cad-outdoor.js";
import { getCadProduct } from "./cad-product-library.js";
import { PRICE_BOOK_NOTE, installedUnitPrice } from "./cad-price-book.js";

const money = (value) => Math.round(Number(value) * 100) / 100;
const one = (value) => Math.round(Number(value) * 10) / 10;

function areaSqFt(shape, k) {
  if (shape.type === "rect") {
    const w = Number(shape.width || 0);
    const h = Number(shape.height || 0);
    if (w > 0 && h > 0) return (w / k) * (h / k) / 144;
  }
  if (Array.isArray(shape.points) && shape.points.length >= 3) {
    return polygonArea(shape.points) / (k * k) / 144;
  }
  return 0;
}

function roleName(members) {
  if (members.some((shape) => shape.designRole === "walk")) return "Sidewalk";
  if (members.some((shape) => shape.designRole === "front-hardscape")) return "Hardscape frente";
  return "Hardscape";
}

export function quoteDesign(geometry = {}) {
  const k = geometry?.unitSystem === "metric" ? 25.4 : 1;
  const lines = [];
  const groups = new Map();
  for (const shape of listAllShapes(geometry)) {
    if (shape.layerId !== "layer-hardscape" || shape.type === "dimension" || shape.type === "line") continue;
    if (!shape.hardscapeGroupId && shape.kind !== "deck") continue;
    const gid = shape.hardscapeGroupId || shape.id;
    if (!groups.has(gid)) groups.set(gid, []);
    groups.get(gid).push(shape);
  }

  for (const members of groups.values()) {
    const outer = hardscapeOuterRect(members);
    const lengthFt = outer ? one(Math.max(outer.width, outer.height) / k / 12) : 0;
    const widthFt = outer ? one(Math.min(outer.width, outer.height) / k / 12) : 0;
    const measure = lengthFt && widthFt ? `${lengthFt.toFixed(1)} × ${widthFt.toFixed(1)} ft` : "";
    const role = roleName(members);
    for (const shape of members) {
      if (shape.kind === "deck") continue;
      const qty = areaSqFt(shape, k);
      if (!(qty > 0.05)) continue;
      const product = getCadProduct(shape.productId);
      const unitPrice = installedUnitPrice(product, "sq_ft");
      if (!(unitPrice > 0)) continue;
      const edge = shape.hardscapeRole && shape.hardscapeRole !== "field" ? " · borde" : "";
      const qtyShown = money(qty);
      lines.push({
        id: shape.id,
        name: `${role}${edge}`,
        material: product?.name || shape.productName || "Material",
        measure,
        qty: qtyShown,
        unit: "sq ft",
        unitPrice,
        total: money(qtyShown * unitPrice),
      });
    }
  }

  for (const shape of listAllShapes(geometry)) {
    if (shape.kind !== "bed") continue;
    for (const line of bedTakeoffLines(shape, geometry)) {
      if (!line.service || !(Number(line.qty) > 0)) continue;
      const product = getCadProduct(line.productId);
      const priceUnit = line.unit === "cy" ? "cy" : line.unit === "ea" ? "ea" : line.unit === "lf" ? "lf" : "";
      const unitPrice = installedUnitPrice(product, priceUnit);
      if (!(unitPrice > 0)) continue;
      const unit = line.unit === "cy" ? "cu yd" : line.unit === "ea" ? "ea" : "ft";
      const qtyShown = line.unit === "ea" ? Math.round(Number(line.qty)) : money(line.qty);
      lines.push({
        id: `${shape.id}:${line.productId}:${line.unit}`,
        name: line.label,
        material: product?.name || line.label,
        measure: unit === "ea" ? `${qtyShown} unidades` : `${one(qtyShown)} ${unit}`,
        qty: qtyShown,
        unit,
        unitPrice,
        total: money(qtyShown * unitPrice),
      });
    }
  }

  const total = money(lines.reduce((sum, line) => sum + line.total, 0));
  return { lines, total, currency: "USD", note: PRICE_BOOK_NOTE };
}

export function formatQuoteReply(quote) {
  if (!quote?.lines?.length) {
    return "Todavía no hay superficies con precio. Dibuja el sidewalk o el hardscape y te doy medidas, material y total.";
  }
  const rows = quote.lines.map(
    (line) =>
      `${line.name}: ${line.material}, ${line.measure}, ${line.qty} ${line.unit} × $${line.unitPrice.toFixed(2)} = $${line.total.toFixed(2)}`,
  );
  return `${rows.join(" · ")} · Total $${quote.total.toFixed(2)}`;
}
