/**
 * FieldBase installed price list (USD).
 * A line total is quantity × this unit price. The list is fixed so the same
 * design always prices the same; it is not a live supplier bid and has no tax.
 */

export const PRICE_BOOK_NOTE =
  "Precio exacto de este diseño: cantidad medida × lista de instalación FieldBase (USD). No incluye impuestos ni un precio de proveedor en vivo.";

/** Unit price by product id. Keyed to the unit that product is sold in. */
const BY_ID = {
  "cad-paver-porcelain-24": { sq_ft: 34 },
  "cad-brick-paver-4x8": { sq_ft: 22 },
  "cad-brick-paver-8x8": { sq_ft: 20 },
  "cad-belgian-block": { sq_ft: 26 },
  "cad-paver-12x12": { sq_ft: 16 },
  "cad-paver-holland-6x9": { sq_ft: 18 },
  "cad-paver-16x16": { sq_ft: 17 },
  "cad-flagstone-irregular": { sq_ft: 28 },
  "cad-granite-sett": { sq_ft: 30 },
  "cad-mulch-hardwood-3": { cy: 78 },
  "cad-mulch-dyed-brown": { cy: 85 },
  "cad-mulch-cedar": { cy: 92 },
  "cad-shrub-boxwood": { ea: 42 },
  "cad-per-salvia": { ea: 14 },
  "cad-per-lavender": { ea: 16 },
  "cad-edging-steel": { lf: 8.5 },
  "cad-edging-aluminum": { lf: 9.5 },
};

const BY_CATEGORY = {
  pavers: { sq_ft: 19 },
  brick: { sq_ft: 22 },
  stone: { sq_ft: 28 },
  decks: { sq_ft: 32 },
  mulch: { cy: 78, sq_ft: 2.4 },
  aggregate: { cy: 55, sq_ft: 3.5 },
  edging: { lf: 8.5 },
  turf: { sq_ft: 1.85 },
  trees: { ea: 280 },
  shrubs: { ea: 48 },
  perennials: { ea: 16 },
  groundcover: { sq_ft: 4.5 },
};

export function installedUnitPrice(product, unit = "sq_ft") {
  if (!product) return 0;
  const idHit = BY_ID[product.id];
  if (idHit && Number(idHit[unit]) > 0) return Number(idHit[unit]);
  const cat = BY_CATEGORY[product.category];
  if (cat && Number(cat[unit]) > 0) return Number(cat[unit]);
  return 0;
}
