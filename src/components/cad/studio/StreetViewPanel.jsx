"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-auth";
import styles from "./studio.module.css";

const TARGETS = [
  { id: "siding", label: "Siding" },
  { id: "roof", label: "Techo" },
  { id: "door", label: "Puerta" },
  { id: "window", label: "Ventanas" },
];

const hexOf = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/**
 * Street View reference (official Street View Static API through our server proxy; the key never reaches the browser)
 * with heading / pitch / fov controls and a color eyedropper to pick siding, roof and door colors.
 * Without a Google key (or coverage) it says so and falls back to a photo the user uploads.
 */
export default function StreetViewPanel({ site, onApplyColor, onClose }) {
  const [meta, setMeta] = useState(null); // { ok, ... } | { ok:false, code, message }
  const [loading, setLoading] = useState(false);
  const [heading, setHeading] = useState(0);
  const [pitch, setPitch] = useState(5);
  const [fov, setFov] = useState(80);
  const [imageUrl, setImageUrl] = useState("");
  const [imageError, setImageError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const [picked, setPicked] = useState("");
  const [applied, setApplied] = useState("");
  const imgRef = useRef(null);
  const urlRef = useRef("");

  const setBlobUrl = useCallback((blob) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = blob ? URL.createObjectURL(blob) : "";
    setImageUrl(urlRef.current);
  }, []);

  useEffect(() => () => urlRef.current && URL.revokeObjectURL(urlRef.current), []);

  // 1) pano metadata
  useEffect(() => {
    if (!site?.lat) return undefined;
    let alive = true;
    setLoading(true);
    setMeta(null);
    setUploaded(false);
    apiFetch(`/api/cad/site/streetview?meta=1&lat=${site.lat}&lng=${site.lng}`, { timeoutMs: 15000 })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!alive) return;
        if (response.ok && body?.data) {
          setMeta({ ok: true, ...body.data });
          setHeading(Number(body.data.heading) || 0);
        } else {
          setMeta({ ok: false, code: body?.code || "unavailable", message: body?.error || "Street View no disponible" });
        }
      })
      .catch(() => alive && setMeta({ ok: false, code: "unavailable", message: "Street View no respondió." }))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [site?.lat, site?.lng]);

  // 2) image for the current camera (debounced)
  useEffect(() => {
    if (!meta?.ok || !site?.lat || uploaded) return undefined;
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const url =
          `/api/cad/site/streetview?lat=${site.lat}&lng=${site.lng}&pano=${encodeURIComponent(meta.panoId || "")}` +
          `&heading=${heading}&pitch=${pitch}&fov=${fov}`;
        const response = await apiFetch(url, { timeoutMs: 15000 });
        if (!alive) return;
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          setImageError(body?.error || "No se pudo cargar la imagen de Street View");
          return;
        }
        setImageError("");
        setBlobUrl(await response.blob());
      } catch {
        if (alive) setImageError("Street View no respondió.");
      }
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [meta, site?.lat, site?.lng, heading, pitch, fov, uploaded, setBlobUrl]);

  const onUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !String(file.type || "").startsWith("image/")) return;
    setUploaded(true);
    setImageError("");
    setBlobUrl(file);
  };

  const sample = (event) => {
    const image = imgRef.current;
    if (!image || !image.naturalWidth) return;
    const rect = image.getBoundingClientRect();
    const px = Math.round(((event.clientX - rect.left) / rect.width) * image.naturalWidth);
    const py = Math.round(((event.clientY - rect.top) / rect.height) * image.naturalHeight);
    const canvas = document.createElement("canvas");
    const size = 7; // average a small patch so noise / texture does not skew the pick
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    try {
      ctx.drawImage(image, px - 3, py - 3, size, size, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      const n = data.length / 4;
      setPicked(hexOf(r / n, g / n, b / n));
      setApplied("");
    } catch {
      setImageError("No se pudo leer el color de esa imagen.");
    }
  };

  const apply = (target) => {
    if (!picked) return;
    if (onApplyColor?.(target, picked) !== false) setApplied(target);
  };

  const noKey = meta && !meta.ok && meta.code === "not_configured";
  const showImage = Boolean(imageUrl);
  return (
    <div className={styles.float} style={{ left: 340, width: 340, maxHeight: "80vh", overflowY: "auto" }} data-testid="cad-streetview-panel">
      <div className={styles.floatHead}>
        <span>Street View · referencia</span>
        <button type="button" className={styles.iconBtn} aria-label="Cerrar Street View" onClick={onClose}>
          ✕
        </button>
      </div>
      {!site?.lat ? <p className={styles.hint}>Primero carga una dirección en «Importar sitio».</p> : null}
      {loading ? <p className={styles.hint} role="status">Buscando panorama…</p> : null}
      {meta?.ok ? (
        <p className={styles.hint} data-testid="cad-streetview-meta">
          Panorama {meta.date || "s/f"} · {meta.copyright}
        </p>
      ) : null}
      {meta && !meta.ok ? (
        <div className={styles.notice} data-tone={noKey ? "warn" : "bad"} data-testid="cad-streetview-unavailable">
          {noKey
            ? "Street View necesita una llave de Google en el servidor (GOOGLE_MAPS_API_KEY con Street View Static API activada). Sin llave no se puede mostrar. "
            : `${meta.message} `}
          Mientras tanto sube una foto de la casa (por ejemplo una captura o foto del cliente) y usa el gotero de color igual.
        </div>
      ) : null}
      {site?.lat ? (
        <label className={styles.btn} style={{ cursor: "pointer", justifyContent: "center" }}>
          {uploaded ? "Cambiar foto subida" : "Subir foto de la casa"}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onUpload} data-testid="cad-streetview-upload" aria-label="Subir foto de la casa" />
        </label>
      ) : null}
      {meta?.ok && !uploaded ? (
        <>
          <label className={styles.field}>
            <span>Rumbo {heading}°</span>
            <input type="range" min="0" max="359" value={heading} data-testid="cad-sv-heading" onChange={(e) => setHeading(Number(e.target.value))} />
          </label>
          <label className={styles.field}>
            <span>Inclinación {pitch}°</span>
            <input type="range" min="-40" max="60" value={pitch} data-testid="cad-sv-pitch" onChange={(e) => setPitch(Number(e.target.value))} />
          </label>
          <label className={styles.field}>
            <span>Zoom (fov {fov}°)</span>
            <input type="range" min="30" max="110" value={fov} data-testid="cad-sv-fov" onChange={(e) => setFov(Number(e.target.value))} />
          </label>
          <button type="button" className={styles.btn} onClick={() => setHeading(Number(meta.heading) || 0)}>
            Mirar hacia la casa
          </button>
        </>
      ) : null}
      {imageError ? <div className={styles.notice} data-tone="bad">{imageError}</div> : null}
      {showImage ? (
        <>
          <p className={styles.hint}>Gotero: haz clic en el siding, el techo o la puerta de la foto para tomar su color.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={imgRef} src={imageUrl} alt="Referencia de la casa" className={styles.streetImg} onClick={sample} draggable={false} data-testid="cad-streetview-image" />
          <div className={styles.eyeRow}>
            <span className={styles.eyeChip} style={{ background: picked || "transparent" }} data-testid="cad-eyedropper-chip" />
            <code data-testid="cad-eyedropper-hex">{picked || "sin color"}</code>
          </div>
          <div className={styles.eyeRow}>
            {TARGETS.map((item) => (
              <button key={item.id} type="button" className={styles.btn} disabled={!picked} data-testid={`cad-eyedropper-apply-${item.id}`} onClick={() => apply(item.id)}>
                {applied === item.id ? "✓ " : ""}
                {item.label}
              </button>
            ))}
          </div>
          {!uploaded && meta?.ok ? <p className={styles.hint}>© Google · imagen oficial de la Street View Static API.</p> : null}
        </>
      ) : null}
    </div>
  );
}
