import { SAT_H, SAT_PX, SAT_W, SAT_ZOOM, bboxFromCenter, groundSizeInches, normalizeSite } from "./cad-geo.js";

function googleKey() {
  return String(process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();
}

export async function geocodeAddress(query) {
  const q = String(query || "").trim();
  if (q.length < 3) return null;
  const attempts = [q];
  if (!/usa|united states|il\b|illinois/i.test(q)) attempts.push(`${q}, Illinois, USA`);

  const key = googleKey();
  if (key) {
    for (const address of attempts) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${key}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
      const payload = await response.json().catch(() => null);
      const hit = payload?.results?.[0];
      if (hit?.geometry?.location) {
        return {
          lat: Number(hit.geometry.location.lat),
          lng: Number(hit.geometry.location.lng),
          address: String(hit.formatted_address || address),
        };
      }
    }
  }

  for (const address of attempts) {
    const nominatim = new URL("https://nominatim.openstreetmap.org/search");
    nominatim.searchParams.set("q", address);
    nominatim.searchParams.set("format", "jsonv2");
    nominatim.searchParams.set("limit", "1");
    nominatim.searchParams.set("countrycodes", "us");
    const response = await fetch(nominatim, {
      headers: { "User-Agent": "FieldBaseCAD/1.0 (outdoor-design)" },
      signal: AbortSignal.timeout(6000),
    });
    const rows = await response.json().catch(() => []);
    const hit = Array.isArray(rows) ? rows[0] : null;
    if (hit) {
      return {
        lat: Number(hit.lat),
        lng: Number(hit.lon),
        address: String(hit.display_name || address),
      };
    }
  }
  return null;
}

function satelliteCandidates(lat, lng, size) {
  const list = [];
  const box = bboxFromCenter(lat, lng, size.widthM, size.heightM);
  const exportUrl =
    "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export" +
    `?bbox=${box.west},${box.south},${box.east},${box.north}` +
    `&bboxSR=4326&imageSR=3857&size=${SAT_W},${SAT_H}&format=jpg&f=image`;
  list.push({ url: exportUrl, source: "esri", attribution: "Esri World Imagery (Maxar)" });
  const key = googleKey();
  if (key) {
    const url = new URL("https://maps.googleapis.com/maps/api/staticmap");
    url.searchParams.set("center", `${lat},${lng}`);
    url.searchParams.set("zoom", String(SAT_ZOOM));
    url.searchParams.set("size", `${SAT_PX}x${Math.round((SAT_PX * SAT_H) / SAT_W)}`);
    url.searchParams.set("maptype", "satellite");
    url.searchParams.set("scale", "1");
    url.searchParams.set("key", key);
    list.push({ url: url.toString(), source: "google", attribution: "Google Maps satellite" });
  }
  return list;
}

export async function fetchSatelliteJpeg(lat, lng) {
  const tries = [
    { zoom: 20, widthPx: SAT_W, heightPx: SAT_H },
    { zoom: SAT_ZOOM, widthPx: SAT_W, heightPx: SAT_H },
  ];
  for (const tryZoom of tries) {
    const size = groundSizeInches({ lat, ...tryZoom });
    for (const item of satelliteCandidates(lat, lng, size)) {
      try {
        const response = await fetch(item.url, {
          signal: AbortSignal.timeout(8000),
          headers: { Accept: "image/*" },
        });
        if (!response.ok) continue;
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length < 4000) continue;
        const mime = String(response.headers.get("content-type") || "image/jpeg").split(";")[0];
        if (!mime.startsWith("image/")) continue;
        return { buffer, mime, source: item.source, attribution: item.attribution, size, zoom: tryZoom.zoom };
      } catch {
        // next source
      }
    }
  }
  return null;
}

export function siteMetaFromPlace(place, photo = {}) {
  return normalizeSite({
    ...place,
    source: photo.source,
    attribution: photo.attribution,
    zoom: SAT_ZOOM,
    widthPx: SAT_W,
    heightPx: SAT_H,
  });
}
