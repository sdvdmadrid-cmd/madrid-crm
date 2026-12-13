"use client";

import { useCallback, useEffect, useRef } from "react";
import { GoogleMap, useJsApiLoader } from "@react-google-maps/api";
import { panZoomFromMapProjection } from "@/lib/cad-map-sync";

const MAPS_KEY = String(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();
const LIBRARIES = ["drawing"];

const OPTIONS = {
  mapTypeId: "satellite",
  tilt: 0,
  heading: 0,
  disableDefaultUI: true,
  clickableIcons: false,
  keyboardShortcuts: false,
  gestureHandling: "none",
  draggable: false,
  scrollwheel: false,
  disableDoubleClickZoom: true,
  backgroundColor: "#0b1220",
  styles: [
    { featureType: "poi", stylers: [{ visibility: "off" }] },
    { featureType: "transit", stylers: [{ visibility: "off" }] },
  ],
};

export default function CadEarth({ site, mapRef, onSync }) {
  const { isLoaded } = useJsApiLoader({
    id: "win-on-site-lead-map",
    googleMapsApiKey: MAPS_KEY,
    libraries: LIBRARIES,
  });
  const inner = useRef(null);

  const publish = useCallback(
    (map) => {
      if (!map || !site) return;
      const glued = panZoomFromMapProjection(map, site);
      if (glued) onSync?.(glued);
    },
    [onSync, site],
  );

  const onLoad = useCallback(
    (map) => {
      inner.current = map;
      if (mapRef) mapRef.current = map;
      map.setOptions(OPTIONS);
      map.setMapTypeId("satellite");
      if (site?.lat) {
        map.setCenter({ lat: Number(site.lat), lng: Number(site.lng) });
        map.setZoom(20);
      }
      window.setTimeout(() => publish(map), 200);
    },
    [mapRef, publish, site],
  );

  useEffect(() => {
    const map = inner.current;
    if (!map || !site?.lat) return;
    map.setCenter({ lat: Number(site.lat), lng: Number(site.lng) });
    map.setZoom(20);
    window.setTimeout(() => publish(map), 250);
  }, [publish, site?.lat, site?.lng, site?.address]);

  if (!MAPS_KEY || !site?.lat || !isLoaded) return null;

  return (
    <GoogleMap
      mapContainerClassName="cad-earth"
      mapContainerStyle={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 0 }}
      center={{ lat: Number(site.lat), lng: Number(site.lng) }}
      zoom={20}
      options={OPTIONS}
      onLoad={onLoad}
      onIdle={() => inner.current && publish(inner.current)}
    />
  );
}

export function cadEarthAvailable() {
  return Boolean(MAPS_KEY);
}
