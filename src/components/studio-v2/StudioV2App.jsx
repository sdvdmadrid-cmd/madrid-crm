"use client";
import { useCallback, useEffect, useRef } from "react";
import { migrateV1Drawing, serializeForRevision } from "@/lib/studio-v2/document/migrate-v1";
import { createEmptyDocument } from "@/lib/studio-v2/document/schema";
import { useStudioStore } from "@/lib/studio-v2/document/store";
import {
  checkGoogleStatus,
  fetchAerialPhoto,
  fetchPropertyBuildings,
  fetchStreetViewMeta,
  fetchTerrainGrid,
  geocodeAddressClient,
} from "@/lib/studio-v2/engine/GeoBridge";
import AddressSearchModal from "./AddressSearchModal";
import StudioInspector from "./StudioInspector";
import StudioToolbar from "./StudioToolbar";
import Viewport3D from "./Viewport3D";
import styles from "./studio-v2.module.css";

const CAM_BUTTONS = [
  { id: "aerial", label: "Aérea" },
  { id: "eye", label: "Nivel ojo" },
  { id: "front", label: "Frente" },
  { id: "rear", label: "Atrás" },
  { id: "left", label: "Izq" },
  { id: "right", label: "Der" },
  { id: "top", label: "Planta" },
];

export default function StudioV2App({ initialDrawingId = null }) {
  const engineRef = useRef(null);
  const activeTool = useStudioStore((s) => s.activeTool);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const drawShape = useStudioStore((s) => s.drawShape);
  const setDrawShape = useStudioStore((s) => s.setDrawShape);
  const activePlantSpecies = useStudioStore((s) => s.activePlantSpecies);
  const setActivePlantSpecies = useStudioStore((s) => s.setActivePlantSpecies);
  const manifest = useStudioStore((s) => s.manifest);
  const drawDraftInfo = useStudioStore((s) => s.drawDraftInfo);
  const statusMessage = useStudioStore((s) => s.statusMessage);
  const errorMessage = useStudioStore((s) => s.errorMessage);
  const addressModalOpen = useStudioStore((s) => s.addressModalOpen);
  const setAddressModalOpen = useStudioStore((s) => s.setAddressModalOpen);
  const requestCamera = useStudioStore((s) => s.requestCamera);
  const aerialMeta = useStudioStore((s) => s.aerialMeta);
  const footprintSummary = useStudioStore((s) => s.footprintSummary);
  const streetView = useStudioStore((s) => s.streetView);
  const context3dCredits = useStudioStore((s) => s.context3dCredits);
  const docSite = useStudioStore((s) => s.doc.site);
  const docTerrain = useStudioStore((s) => s.doc.terrain);

  const loadSiteImagery = useCallback(async (lat, lng, preferenceOverride = null) => {
    if (!lat || !lng) return;
    const st = useStudioStore.getState();
    const pref = preferenceOverride || st.view.aerialSource || "auto";
    const [aerial, sv] = await Promise.all([
      fetchAerialPhoto(lat, lng, { preference: pref, googleConfigured: st.googleConfigured }),
      fetchStreetViewMeta(lat, lng),
    ]);

    if (aerial.ok) {
      st.setAerialMeta(aerial);
      engineRef.current?.setAerialPhoto(aerial.objectUrl, aerial.widthM, aerial.heightM);
      st.dispatchCommand(
        {
          type: "SET_SITE",
          site: {
            aerial: {
              source: aerial.source,
              attribution: aerial.attribution,
              zoom: aerial.zoom,
              widthPx: aerial.widthPx,
              heightPx: aerial.heightPx,
              widthM: aerial.widthM,
              heightM: aerial.heightM,
            },
          },
        },
        { recordHistory: false },
      );
    }

    st.setStreetView({
      status: sv.available ? "ready" : "unavailable",
      meta: sv,
      heading: sv.heading || 0,
    });
  }, []);

  const openDrawing = useCallback(
    async (id) => {
      const st = useStudioStore.getState();
      st.setStatus("Cargando proyecto...");
      const r = await fetch(`/api/cad/drawings/${encodeURIComponent(id)}`, { credentials: "same-origin" });
      const payload = await r.json().catch(() => null);
      if (!r.ok || !payload?.data) {
        st.setStatus("", payload?.error || "No se pudo abrir el proyecto.");
        return;
      }
      const drawing = payload.data;
      const { doc, openedFromV1, v1GeometryBase } = migrateV1Drawing(drawing);
      st.loadProject({
        doc,
        drawingId: drawing.id,
        drawingName: drawing.name || drawing.title || doc.site.address || "Proyecto",
        openedFromV1,
        v1GeometryBase,
      });
      if (doc.site.lat && doc.site.lng) {
        if (!doc.terrain?.grid) {
          const terrain = await fetchTerrainGrid(doc.site.lat, doc.site.lng);
          st.dispatchCommand({ type: "SET_TERRAIN", terrain });
        }
        await loadSiteImagery(doc.site.lat, doc.site.lng);
      }
      st.requestCamera("aerial");
      st.setStatus(openedFromV1 ? "Abierto desde plano v1 (se guardará como copia V2)." : "");
    },
    [loadSiteImagery],
  );

  const loadAddress = useCallback(
    async (query) => {
      const st = useStudioStore.getState();
      st.setStatus("Buscando dirección y datos geográficos...");
      const place = await geocodeAddressClient(query);
      const lat = Number(place.lat);
      const lng = Number(place.lng);
      const address = place.address || query;
      const [{ buildings, footprintSummary, propertyIntelligence }, terrain] = await Promise.all([
        fetchPropertyBuildings(lat, lng, address),
        fetchTerrainGrid(lat, lng),
      ]);
      if (propertyIntelligence) {
        propertyIntelligence.terrain = terrain?.status === "available"
          ? {
              status: "available",
              provenance: "estimado",
              source: terrain.elevationSource,
              coverage: terrain.coverage,
              verticalDatum: terrain.verticalDatum,
              originElevationM: terrain.originElevationM,
              reason: terrain.reason || "Malla USGS 3DEP estimada. No es un levantamiento topográfico.",
            }
          : {
              status: "unavailable",
              provenance: "no-disponible",
              reason: terrain?.reason || "USGS 3DEP no está disponible. El terreno permanece plano estimado.",
            };
        if (terrain?.status === "available") {
          propertyIntelligence.missingEvidence = (propertyIntelligence.missingEvidence || []).filter((item) => item !== "terrain");
        }
      }
      const doc = createEmptyDocument({
        site: {
          address,
          lat,
          lng,
          geocodeProvider: st.googleConfigured ? "Google Geocoding API" : "OpenStreetMap Nominatim",
        },
        buildings,
        propertyIntelligence,
        terrain,
      });
      st.loadProject({ doc, drawingId: null, drawingName: address, openedFromV1: false, v1GeometryBase: null });
      st.setFootprintSummary(footprintSummary);
      st.setInspectorTab("site");
      st.setView({ aerialOpacity: buildings.length ? 0.0 : 0.85, showFootprints: true, showHouse: true });
      await loadSiteImagery(lat, lng);
      st.requestCamera(buildings.length ? "aerial" : "top");
      st.setStatus("");
    },
    [loadSiteImagery],
  );

  const handleSave = useCallback(async () => {
    const st = useStudioStore.getState();
    st.setSaving(true);
    try {
      const geometry = serializeForRevision(st.doc, st.openedFromV1 ? null : st.v1GeometryBase);
      if (!st.drawingId || st.openedFromV1) {
        const name = st.openedFromV1 ? `${st.drawingName} (V2)` : st.drawingName || st.doc.site.address || "Proyecto V2";
        const r = await fetch("/api/cad/drawings", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, title: name, geometry }),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok || !data?.data?.id) throw new Error(data?.error || "No se pudo guardar el proyecto.");
        const newId = data.data.id;
        st.markSaved({ drawingId: newId, drawingName: name, openedFromV1: false });
        window.history.replaceState(null, "", `/cad-v2?drawingId=${encodeURIComponent(newId)}`);
      } else {
        const r = await fetch(`/api/cad/drawings/${encodeURIComponent(st.drawingId)}/revisions`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ geometry }),
        });
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new Error(data?.error || "No se pudo guardar la revisión.");
        st.markSaved({ drawingId: st.drawingId, drawingName: st.drawingName, openedFromV1: false });
      }
      setTimeout(() => {
        if (useStudioStore.getState().statusMessage === "Guardado correctamente.") {
          useStudioStore.getState().setStatus("");
        }
      }, 2800);
    } catch (err) {
      st.setSaving(false);
      st.setStatus("", err?.message || "Error al guardar.");
    }
  }, []);

  const onEngineReady = useCallback(
    async (engine) => {
      engineRef.current = engine;
      if (!engine) return;
      const gOk = await checkGoogleStatus();
      useStudioStore.getState().setGoogleConfigured(gOk);
      if (initialDrawingId) {
        await openDrawing(initialDrawingId);
      } else {
        useStudioStore.getState().setAddressModalOpen(true);
      }
    },
    [initialDrawingId, openDrawing],
  );

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Delete, F)
  useEffect(() => {
    function onKey(e) {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const st = useStudioStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        st.redo();
      } else if (e.key === "f" || e.key === "F") {
        st.requestCamera("frame");
      } else if (e.key === "Delete" || e.key === "Backspace") {
        const sel = st.selection;
        if (!sel) return;
        if (sel.kind === "hardscape") st.dispatchCommand({ type: "DELETE_HARDSCAPE", id: sel.id });
        else if (sel.kind === "bed") st.dispatchCommand({ type: "DELETE_BED", id: sel.id });
        else if (sel.kind === "plant") st.dispatchCommand({ type: "DELETE_PLANT", id: sel.id });
        else if (sel.kind === "opening") st.dispatchCommand({ type: "DELETE_OPENING", buildingId: sel.buildingId, openingId: sel.id });
        st.setSelection(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isDrawing = activeTool.startsWith("draw-");
  const attributions = [
    aerialMeta?.attribution,
    streetView.meta?.copyright,
    footprintSummary?.attribution,
    context3dCredits,
    "Assets CC0 Poly Haven",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={styles.shell}>
      <StudioToolbar onSave={handleSave} onOpenAddress={() => setAddressModalOpen(true)} />

      <main className={styles.viewportWrap}>
        <Viewport3D onEngineReady={onEngineReady} />

        <div className={styles.toolDock} data-testid="tool-dock">
          <div className={styles.dockTitle}>Herramientas</div>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "select" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("select")}
            data-testid="tool-select"
          >
            ↖ Seleccionar
          </button>

          <div className={styles.dockTitle}>Superficies</div>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "draw-patio" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("draw-patio")}
            data-testid="tool-patio"
          >
            ⬜ Patio / Adoquín
          </button>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "draw-walkway" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("draw-walkway")}
            data-testid="tool-walkway"
          >
            ═ Camino / Andador
          </button>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "draw-driveway" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("draw-driveway")}
            data-testid="tool-driveway"
          >
            🛣 Entrada (Driveway)
          </button>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "draw-bed" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("draw-bed")}
            data-testid="tool-bed"
          >
            🌿 Jardinera / Mulch
          </button>

          {isDrawing ? (
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className={`${styles.btn} ${drawShape === "rect" ? styles.btnActive : ""}`}
                style={{ flex: 1, fontSize: 11, justifyContent: "center" }}
                onClick={() => setDrawShape("rect")}
              >
                Rect
              </button>
              <button
                type="button"
                className={`${styles.btn} ${drawShape === "poly" ? styles.btnActive : ""}`}
                style={{ flex: 1, fontSize: 11, justifyContent: "center" }}
                onClick={() => setDrawShape("poly")}
              >
                Polígono
              </button>
            </div>
          ) : null}

          <div className={styles.dockTitle}>Vegetación</div>
          <button
            type="button"
            className={`${styles.btn} ${activeTool === "place-plant" ? styles.btnActive : ""}`}
            onClick={() => setActiveTool("place-plant")}
            data-testid="tool-plant"
          >
            🌳 Colocar planta
          </button>
          {activeTool === "place-plant" ? (
            <select
              className={styles.select}
              value={activePlantSpecies}
              onChange={(e) => setActivePlantSpecies(e.target.value)}
              data-testid="select-plant-species"
            >
              {(manifest?.models || []).map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          ) : null}
        </div>

        {activeTool !== "select" ? (
          <div className={styles.draftBanner}>
            {activeTool === "place-plant"
              ? "Haz clic en el terreno para colocar la planta · Esc para salir"
              : drawDraftInfo
                ? drawDraftInfo.widthFt
                  ? `${drawDraftInfo.widthFt} × ${drawDraftInfo.depthFt} ft (${drawDraftInfo.areaSqFt} sq ft) · Clic para confirmar`
                  : `${drawDraftInfo.pointsCount} puntos · ${drawDraftInfo.areaSqFt} sq ft · Enter/doble clic para cerrar`
                : drawShape === "rect"
                  ? "Clic en la primera esquina · Clic en la esquina opuesta · Esc cancelar"
                  : "Clic para agregar vértices · Enter o doble clic para cerrar · Esc cancelar"}
          </div>
        ) : null}

        {statusMessage || errorMessage ? (
          <div className={`${styles.toast} ${errorMessage ? styles.toastError : ""}`}>
            {errorMessage || statusMessage}
          </div>
        ) : null}

        <div className={styles.camBar}>
          {CAM_BUTTONS.map((c) => (
            <button key={c.id} type="button" className={styles.btn} onClick={() => requestCamera(c.id)} data-testid={`cam-${c.id}`}>
              {c.label}
            </button>
          ))}
        </div>
      </main>

      <StudioInspector onReloadAerial={(pref) => loadSiteImagery(docSite.lat, docSite.lng, pref)} />

      <footer className={styles.footer}>
        <span>{docSite.address || "Sin dirección cargada"} · Área de trabajo 120×120 m (no es límite legal) · {docTerrain?.elevationLabel || "Terreno estimado plano"}</span>
        <span>{attributions}</span>
      </footer>

      <AddressSearchModal
        open={addressModalOpen}
        onClose={() => setAddressModalOpen(false)}
        onLoadAddress={loadAddress}
        onOpenDrawing={openDrawing}
      />
    </div>
  );
}
