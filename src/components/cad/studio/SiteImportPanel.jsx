import { useEffect, useRef, useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { makeFakeAerialDataUrl } from "@/lib/cad-fake-earth";
import { normalizeSite } from "@/lib/cad-geo";
import { buildSourceChain, calibrateReference, fallbackMessage, googleEarthUrl } from "@/lib/cad-site-import";
import { Icon } from "./icons";
import styles from "./studio.module.css";

const SOURCE_LABEL = { google: "Google (satélite)", esri: "Esri", generated: "Plano generado" };

async function fetchPhoto(source, found, maptype) {
  const url =
    `/api/cad/site/photo?lat=${encodeURIComponent(found.lat)}&lng=${encodeURIComponent(found.lng)}` +
    `&source=${source}&maptype=${maptype}`;
  try {
    const photo = await apiFetch(url, { timeoutMs: 15000 });
    const kind = String(photo.headers.get("content-type") || "");
    if (!photo.ok || !kind.startsWith("image/")) {
      const body = await photo.json().catch(() => null);
      return { ok: false, reason: body?.error || "sin respuesta" };
    }
    const blob = await photo.blob();
    if (!blob || blob.size < 4000) return { ok: false, reason: "imagen vacía" };
    return {
      ok: true,
      imageUrl: URL.createObjectURL(blob),
      meta: {
        source: photo.headers.get("X-Site-Source") || source,
        zoom: Number(photo.headers.get("X-Site-Zoom")) || undefined,
        widthPx: Number(photo.headers.get("X-Site-Width-Px")) || undefined,
        heightPx: Number(photo.headers.get("X-Site-Height-Px")) || undefined,
        attribution: photo.headers.get("X-Site-Attribution") || "",
      },
    };
  } catch {
    return { ok: false, reason: "sin conexión o tiempo agotado" };
  }
}

/**
 * Optional site import. Never blocks the canvas: failures stay inside this panel.
 * Source chain: Google -> Esri -> generated plan, so the user is never stuck on a blank canvas.
 */
export default function SiteImportPanel({
  site,
  reference,
  onLoad,
  onClearSite,
  onClearReference,
  onReferenceFile,
  onTraceHouseEasy,
  onReferenceWidth,
  onTraceFootprint,
  onTraceManual,
  onStreetView,
  onClose,
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notices, setNotices] = useState([]);
  const [failed, setFailed] = useState(false);
  const [googleOk, setGoogleOk] = useState(null);
  const [preferred, setPreferred] = useState("");
  const [maptype, setMaptype] = useState("satellite");
  const [refFt, setRefFt] = useState(() => (reference?.widthIn ? Math.round(reference.widthIn / 12) : 40));
  const [points, setPoints] = useState([]);
  const [knownFt, setKnownFt] = useState(20);
  const [calibMsg, setCalibMsg] = useState("");
  const imgRef = useRef(null);
  const [autoTrace, setAutoTrace] = useState(true);
  const [fp, setFp] = useState({ status: "idle", candidates: [], message: "", chosen: "" });
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch("/api/cad/site?status=1", { timeoutMs: 8000 })
      .then((response) => response.json())
      .then((payload) => alive && setGoogleOk(Boolean(payload?.data?.google)))
      .catch(() => alive && setGoogleOk(false));
    return () => {
      alive = false;
    };
  }, []);

  /** Look up OpenStreetMap footprints around the site and (optionally) trace the best one as a building. */
  const findFootprints = async (siteObj, { trace = true } = {}) => {
    if (!siteObj?.lat) return;
    setFp({ status: "loading", candidates: [], message: "", chosen: "" });
    try {
      const response = await apiFetch(`/api/cad/site/footprint?lat=${siteObj.lat}&lng=${siteObj.lng}`, { timeoutMs: 45000 });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.success) {
        setFp({ status: "error", candidates: [], message: body?.error || "No se pudo consultar OpenStreetMap.", chosen: "" });
        return;
      }
      const candidates = body.data.candidates || [];
      if (!candidates.length) {
        setFp({ status: "empty", candidates: [], message: "OpenStreetMap no tiene una casa dibujada en ese punto. Traza la casa a mano sobre la foto.", chosen: "" });
        return;
      }
      const best = candidates[0];
      setFp({ status: "ok", candidates, message: "", chosen: best.id });
      if (trace) onTraceFootprint?.(best, siteObj);
    } catch {
      setFp({ status: "error", candidates: [], message: "OpenStreetMap no respondió. Traza la casa a mano.", chosen: "" });
    }
  };

  const load = async (event) => {
    event?.preventDefault?.();
    const text = query.trim();
    if (text.length < 3 || busy) return;
    setBusy(true);
    setError("");
    setFailed(false);
    setNotices([]);
    try {
      let found = null;
      let lastError = "No encontramos esa dirección. Pon calle, ciudad y estado.";
      for (let attempt = 0; attempt < 2 && !found; attempt += 1) {
        try {
          const response = await apiFetch(`/api/cad/site?q=${encodeURIComponent(text)}`, { timeoutMs: 20000 });
          if (response.status === 404 || response.status === 400) {
            const body = await response.json().catch(() => null);
            lastError = body?.error || lastError;
            break; // address not found: retrying will not help
          }
          const payload = await getJsonOrThrow(response, lastError);
          if (payload?.data?.lat) found = payload.data;
        } catch (err) {
          lastError = err?.message || lastError;
        }
      }
      if (!found) throw new Error(lastError);

      const chain = buildSourceChain({ googleConfigured: googleOk === true, preferred });
      const messages = [];
      if (googleOk !== true && (preferred === "google" || !preferred)) {
        messages.push("Google no configurado: usando Esri.");
      }
      let result = null;
      let previous = null;
      for (const source of chain) {
        if (source === "generated") break;
        const photo = await fetchPhoto(source, found, maptype);
        if (photo.ok) {
          result = photo;
          break;
        }
        const next = chain[chain.indexOf(source) + 1];
        messages.push(fallbackMessage(source, next, photo.reason));
        previous = source;
      }
      void previous;
      const meta = result?.meta || { source: "generated" };
      const normalized = normalizeSite({
        ...found,
        ...meta,
        imageUrl: result?.imageUrl || makeFakeAerialDataUrl(),
      });
      if (!normalized) throw new Error("No encontramos esa dirección");
      setNotices(messages);
      const loaded = {
        ...normalized,
        source: result ? meta.source : "generated",
        imageUrl: result?.imageUrl || makeFakeAerialDataUrl(),
        fakeHouse: !result,
      };
      onLoad(loaded);
      setFp({ status: "idle", candidates: [], message: "", chosen: "" });
      if (autoTrace && result) findFootprints(loaded);
    } catch (err) {
      setFailed(true);
      setError(err.message || "No se pudo importar el sitio. Puedes seguir dibujando en la rejilla.");
    } finally {
      setBusy(false);
    }
  };

  const onCalibClick = (event) => {
    const image = imgRef.current;
    if (!image) return;
    const rect = image.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * (image.naturalWidth || rect.width),
      y: ((event.clientY - rect.top) / rect.height) * (image.naturalHeight || rect.height),
      rx: (event.clientX - rect.left) / rect.width,
      ry: (event.clientY - rect.top) / rect.height,
    };
    setCalibMsg("");
    setPoints((current) => (current.length >= 2 ? [point] : [...current, point]));
  };

  const applyCalibration = () => {
    const image = imgRef.current;
    const result = calibrateReference({
      p1: points[0],
      p2: points[1],
      knownFt,
      imgW: image?.naturalWidth,
      imgH: image?.naturalHeight,
    });
    if (!result) {
      setCalibMsg("Marca 2 puntos distintos y escribe la distancia real en pies.");
      return;
    }
    onReferenceWidth(result.widthIn);
    setRefFt(Math.round(result.widthIn / 12));
    setCalibMsg(`Escala calibrada: la imagen mide ${(result.widthIn / 12).toFixed(1)} ft de ancho.`);
  };

  const googleDisabled = googleOk === false;

  return (
    <div className={styles.float} data-testid="cad-site-panel" style={{ maxHeight: "80vh", overflowY: "auto" }}>
      <div className={styles.floatHead}>
        <span>Google Earth · importar sitio</span>
        <button type="button" className={styles.iconBtn} aria-label="Cerrar" onClick={onClose}>
          ✕
        </button>
      </div>
      <p className={styles.hint}>
        Escribe la dirección: ponemos la foto aérea debajo del plano (a escala real en pies) y trazamos la casa desde OpenStreetMap.
      </p>
      <label className={styles.field}>
        <span>Fuente de imagen</span>
        <select
          className={styles.input}
          value={preferred}
          onChange={(event) => setPreferred(event.target.value)}
          data-testid="cad-site-source"
          aria-label="Fuente de imagen"
        >
          <option value="">Automática{googleDisabled ? " (Esri)" : " (Google primero)"}</option>
          <option value="google" disabled={googleDisabled}>
            {SOURCE_LABEL.google}
            {googleDisabled ? " — Google no configurado" : ""}
          </option>
          <option value="esri">{SOURCE_LABEL.esri}</option>
          <option value="generated">{SOURCE_LABEL.generated}</option>
        </select>
      </label>
      {googleDisabled ? (
        <div className={styles.hint} data-testid="cad-google-unset">
          Google no está configurado en el servidor (falta GOOGLE_MAPS_API_KEY): la foto viene de Esri y la casa de OpenStreetMap. Street View necesita la llave de Google; mientras tanto puedes subir una foto.
        </div>
      ) : null}
      {preferred === "google" || (!preferred && googleOk) ? (
        <label className={styles.field}>
          <span>Vista de Google</span>
          <select className={styles.input} value={maptype} onChange={(event) => setMaptype(event.target.value)} aria-label="Vista de Google">
            <option value="satellite">Satélite</option>
            <option value="hybrid">Híbrido (con calles)</option>
          </select>
        </label>
      ) : null}
      <form onSubmit={load} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <input
          className={styles.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Dirección: 1007 S Park Blvd, Streamwood IL"
          aria-label="Dirección del sitio"
          data-testid="cad-site-address"
        />
        <button type="submit" className={styles.btn} data-variant="primary" disabled={busy || query.trim().length < 3} data-testid="cad-load-site">
          <Icon name="globe" />
          {busy ? "Buscando imagen…" : "Cargar imagen aérea"}
        </button>
        <a
          className={styles.btn}
          href={googleEarthUrl(query)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="cad-open-earth"
          style={{ textDecoration: "none", textAlign: "center" }}
        >
          Abrir en Google Earth ↗
        </a>
      </form>
      {busy ? (
        <div className={styles.hint} data-testid="cad-site-loading" role="status">
          Buscando dirección y descargando imagen…
        </div>
      ) : null}
      {error ? (
        <div className={styles.notice} data-tone="bad" data-testid="cad-site-error">
          {error}
          {failed ? (
            <div style={{ marginTop: 6 }}>
              <button type="button" className={styles.btn} onClick={() => load()} data-testid="cad-site-retry">
                Reintentar
              </button>{" "}
              <span>También puedes subir una imagen abajo y calibrar la escala.</span>
            </div>
          ) : null}
        </div>
      ) : null}
      {notices.length ? (
        <div className={styles.notice} data-tone="warn" data-testid="cad-site-fallback">
          {notices.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      ) : null}      {site ? (
        <div className={styles.notice} data-tone="ok">
          {site.address || "Sitio cargado"}
          {site.fakeHouse
            ? " · plano generado (sin proveedor satelital)"
            : ` · ${SOURCE_LABEL[site.source] || site.source}`}
          <div style={{ marginTop: 6 }}>
            <button type="button" className={styles.btn} data-variant="danger" onClick={onClearSite} data-testid="cad-clear-site">
              Quitar imagen del sitio
            </button>
          </div>
        </div>
      ) : null}

      {site && !site.fakeHouse ? (
        <div className={styles.section} data-testid="cad-footprint-section">
          <div className={styles.sectionTitle}>Casa de la propiedad</div>
          <p className={styles.hint}>
            Un clic: la IA delimita el techo sobre la foto, acerca la vista y te deja listo para patio, deck y jardín alrededor.
          </p>
          <button
            type="button"
            className={styles.btn}
            data-variant="primary"
            disabled={aiBusy || busy}
            data-testid="cad-trace-house-easy"
            onClick={async () => {
              if (!onTraceHouseEasy || aiBusy) return;
              setAiBusy(true);
              try {
                await onTraceHouseEasy();
              } finally {
                setAiBusy(false);
              }
            }}
          >
            {aiBusy ? "Trazando casa con IA…" : "Piratear casa con IA (fácil)"}
          </button>
          <label className={styles.check}>
            <input type="checkbox" checked={autoTrace} onChange={(event) => setAutoTrace(event.target.checked)} data-testid="cad-autotrace" />
            Trazar la casa automáticamente al cargar
          </label>
          <button type="button" className={styles.btn} disabled={fp.status === "loading"} onClick={() => findFootprints(site)} data-testid="cad-trace-osm">
            {fp.status === "loading" ? "Buscando en OpenStreetMap…" : "Trazar casa desde OpenStreetMap"}
          </button>
          {fp.status === "ok" ? (
            <div data-testid="cad-footprint-candidates">
              <div className={styles.hint}>
                {fp.candidates.length} construcción(es) cerca. Elige la correcta; la casa se dibuja a escala y en su posición.
              </div>
              {fp.candidates.map((item) => (
                <label key={item.id} className={styles.check}>
                  <input
                    type="radio"
                    name="osm-footprint"
                    checked={fp.chosen === item.id}
                    onChange={() => {
                      setFp((current) => ({ ...current, chosen: item.id }));
                      onTraceFootprint?.(item, site);
                    }}
                    data-testid={`cad-footprint-${item.id.replace("/", "-")}`}
                  />
                  {item.contains ? "Sobre el punto" : `A ${Math.round(item.distanceM)} m`} · {item.areaSqFt} sq ft
                  {item.address ? ` · ${item.address}` : ""}
                </label>
              ))}
              <div className={styles.hint}>Datos © colaboradores de OpenStreetMap (ODbL). Verifica el contorno contra la foto.</div>
            </div>
          ) : null}
          {fp.status === "empty" || fp.status === "error" ? (
            <div className={styles.notice} data-tone="warn" data-testid="cad-footprint-message">
              {fp.message}
            </div>
          ) : null}
          <button type="button" className={styles.btn} onClick={onTraceManual} data-testid="cad-trace-manual">
            Trazar a mano sobre la foto
          </button>
          <button type="button" className={styles.btn} data-variant="primary" onClick={onStreetView} data-testid="cad-open-streetview">
            Ver Street View de la fachada
          </button>
          <p className={styles.hint}>Street View se abre solo al cargar la dirección. Si lo cerraste, pulsa el botón de arriba.</p>
          <p className={styles.hint} data-testid="cad-tiles3d-hint">
            Para ver la <strong>casa real en 3D</strong> (como Google Earth): en Google Cloud activa <strong>Map Tiles API</strong> (Photorealistic 3D Tiles) + billing. Luego abre la vista 3D: el landscape del plano se dibuja encima de la casa real.
          </p>
        </div>
      ) : null}

      <div className={styles.sectionTitle} style={{ marginTop: 4 }}>
        O sube un plano / foto
      </div>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Imagen de referencia"
        data-testid="cad-reference-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onReferenceFile(file);
          event.target.value = "";
        }}
      />
      {reference ? (
        <>
          <label className={styles.field}>
            <span>Ancho real (ft)</span>
            <input
              className={styles.input}
              type="number"
              min="1"
              step="0.5"
              value={refFt}
              data-testid="cad-reference-width"
              onChange={(event) => {
                setRefFt(event.target.value);
                const feet = Number(event.target.value);
                if (feet > 0) onReferenceWidth(feet * 12);
              }}
            />
          </label>
          <div className={styles.hint}>Calibrar: marca 2 puntos en la imagen con distancia conocida.</div>
          <div style={{ position: "relative", cursor: "crosshair" }} onClick={onCalibClick} data-testid="cad-calib-area">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={imgRef} src={reference.imageUrl} alt="Referencia" style={{ width: "100%", display: "block" }} draggable={false} />
            {points.map((p, i) => (
              <span
                key={i}
                style={{ position: "absolute", left: `${p.rx * 100}%`, top: `${p.ry * 100}%`, width: 10, height: 10, margin: -5, borderRadius: 5, background: "#e11d48", border: "2px solid #fff" }}
              />
            ))}
          </div>
          <label className={styles.field}>
            <span>Distancia real entre los 2 puntos (ft)</span>
            <input className={styles.input} type="number" min="0.1" step="0.5" value={knownFt} data-testid="cad-calib-ft" onChange={(event) => setKnownFt(event.target.value)} />
          </label>
          <button type="button" className={styles.btn} disabled={points.length < 2} onClick={applyCalibration} data-testid="cad-calib-apply">
            Aplicar calibración
          </button>
          {calibMsg ? <div className={styles.hint} data-testid="cad-calib-msg">{calibMsg}</div> : null}          <button type="button" className={styles.btn} data-variant="danger" onClick={onClearReference}>
            Quitar referencia
          </button>
        </>
      ) : null}
    </div>
  );
}
