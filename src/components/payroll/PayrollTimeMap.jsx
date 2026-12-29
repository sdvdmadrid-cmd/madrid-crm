"use client";

import { useMemo } from "react";
import { GoogleMap, Marker, useJsApiLoader, Circle } from "@react-google-maps/api";

const MAPS_KEY = String(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();

function collectMarkers(entries = [], workGeofence = null) {
  const markers = [];
  for (const entry of entries || []) {
    if (
      Number.isFinite(entry.clockInLatitude) &&
      Number.isFinite(entry.clockInLongitude)
    ) {
      markers.push({
        id: `${entry.id}-in`,
        lat: entry.clockInLatitude,
        lng: entry.clockInLongitude,
        label: "IN",
      });
    }
    if (
      Number.isFinite(entry.clockOutLatitude) &&
      Number.isFinite(entry.clockOutLongitude)
    ) {
      markers.push({
        id: `${entry.id}-out`,
        lat: entry.clockOutLatitude,
        lng: entry.clockOutLongitude,
        label: "OUT",
      });
    }
  }

  let center = null;
  if (workGeofence?.configured) {
    center = { lat: workGeofence.latitude, lng: workGeofence.longitude };
  } else if (markers.length) {
    center = { lat: markers[0].lat, lng: markers[0].lng };
  }

  return { markers, center };
}

export default function PayrollTimeMap({ entries = [], workGeofence = null }) {
  const { isLoaded } = useJsApiLoader({
    googleMapsApiKey: MAPS_KEY,
    id: "payroll-time-map",
  });

  const { markers, center } = useMemo(
    () => collectMarkers(entries, workGeofence),
    [entries, workGeofence],
  );

  if (!MAPS_KEY) {
    return (
      <p className="payroll-time-map-fallback" data-testid="payroll-time-map-disabled">
        Map unavailable: configure NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to view punch locations.
      </p>
    );
  }

  if (!isLoaded || !center) {
    return (
      <p className="payroll-time-map-fallback" data-testid="payroll-time-map-empty">
        No GPS punch locations to display yet.
      </p>
    );
  }

  return (
    <div
      data-testid="payroll-time-map"
      style={{ width: "100%", height: 320, borderRadius: 12, overflow: "hidden" }}
    >
      <GoogleMap
        mapContainerStyle={{ width: "100%", height: "100%" }}
        center={center}
        zoom={markers.length > 1 ? 13 : 15}
        options={{ mapTypeControl: false, streetViewControl: false }}
      >
        {workGeofence?.configured ? (
          <Circle
            center={{ lat: workGeofence.latitude, lng: workGeofence.longitude }}
            radius={workGeofence.radiusMeters}
            options={{
              fillColor: "#2563eb",
              fillOpacity: 0.12,
              strokeColor: "#2563eb",
              strokeOpacity: 0.6,
            }}
          />
        ) : null}
        {markers.map((m) => (
          <Marker key={m.id} position={{ lat: m.lat, lng: m.lng }} label={m.label} />
        ))}
      </GoogleMap>
    </div>
  );
}