import { INCHES_PER_METER, bboxFromCenter } from "./cad-geo.js";
import { PX_PER_INCH } from "./cad-geometry.js";

export function siteLatLngBox(site = {}) {
  const widthM = Number(site.widthIn || 0) / INCHES_PER_METER;
  const heightM = Number(site.heightIn || 0) / INCHES_PER_METER;
  return bboxFromCenter(Number(site.lat), Number(site.lng), widthM, heightM);
}

/** Glue CAD inches (origin = NW of the site) onto the visible Google Map. */
export function panZoomFromMapProjection(map, site) {
  if (!map || !site || !Number.isFinite(Number(site.lat))) return null;
  const bounds = map.getBounds?.();
  const div = map.getDiv?.();
  if (!bounds || !div?.clientWidth) return null;
  const box = siteLatLngBox(site);
  const ne = bounds.getNorthEast();
  const sw = bounds.getSouthWest();
  const w = div.clientWidth;
  const h = div.clientHeight;
  const lngSpan = ne.lng() - sw.lng();
  const latSpan = ne.lat() - sw.lat();
  if (!lngSpan || !latSpan) return null;
  const nw = {
    x: ((box.west - sw.lng()) / lngSpan) * w,
    y: ((ne.lat() - box.north) / latSpan) * h,
  };
  const se = {
    x: ((box.east - sw.lng()) / lngSpan) * w,
    y: ((ne.lat() - box.south) / latSpan) * h,
  };
  const widthIn = Math.max(1, Number(site.widthIn || 1));
  const zoom = Math.max(0.008, Math.abs(se.x - nw.x) / (widthIn * PX_PER_INCH));
  return { pan: nw, zoom };
}
