"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import {
  MIN_ZOOM,
  MAX_ZOOM,
  GRID_INCHES,
  computeTakeoffs,
  createEmptyGeometry,
  clientToViewBox,
  fitWorldToView,
  worldUnit,
  normalizeGeometry,
  formatLength,
  listShapes,
  rollupTakeoffs,
  hitTest,
  shapeBounds,
  snapToGrid,
  snapWorld,
  summarizeTakeoffs,
} from "@/lib/cad-geometry";
import {
  computeAssemblyTakeoffs,
  withAssemblyProfile,
  withGroupAssemblyProfile,
} from "@/lib/cad-hardscape-assembly";
import {
  arcFromThreePoints,
  handleSizeIn,
  hitHandle,
  moveLineEnd,
  movePolyVertex,
  persistableGeometry,
  resizeRectByHandle,
  rotateShape,
  setReferenceWidth,
  shapeHandles,
  syncHardscapeAfterRectEdit,
  applySizeToShape,
  translateShapeById,
  updateShapeById,
  withSyncedDimensions,
} from "@/lib/cad-edit";
import { geometryToDxf } from "@/lib/cad-dxf";
import { CAD_PRODUCTS, productSnapshot, toolForProduct } from "@/lib/cad-product-library";
import {
  createBorderedPatio,
  createConnectedWalkway,
  createWalkway,
  hardscapeGroupIdOf,
} from "@/lib/cad-hardscape-design";
import {
  LAYER_CONSTRAINTS,
  createDrainagePath,
  createPropertyLine,
  createPropertyRect,
  hardscapeOutsideSetback,
  isDrainageShape,
  isPropertyShape,
  updateDrainageGrade,
  updatePropertySetbacks,
} from "@/lib/cad-site-constraints";
import { applyCadActions } from "@/lib/cad-assist-apply";
import { quoteDesign } from "@/lib/cad-design-quote";
import {
  addOpening as addBuildingOpening,
  findOpening,
  findOpeningNear,
  listBuildings,
  nearestBuildingWall,
  nearestWallPoint,
  normalizeBuilding,
  removeOpening as removeBuildingOpening,
  updateOpening as updateBuildingOpening,
} from "@/lib/cad-building";
import {
  attachElementTo,
  createAttachedBed,
  createAttachedDeck,
  createAttachedPatio,
  createAttachedWalk,
  buildingDimensions,
  createBed,
  createBuildingPack,
  createDeck,
  detachElement,
  mergePackInto,
  normalizeOutdoorShape,
  resyncAfterEdit,
  resyncBuildingAttachments,
  suggestAttachment,
} from "@/lib/cad-outdoor";
import { makeFakeAerialDataUrl } from "@/lib/cad-fake-earth";
import { cadEarthAvailable } from "./CadEarth";
import CadStage from "./CadStage";
import AiDock, { describeAction } from "./studio/AiDock";
import LayersTab from "./studio/LayersTab";
import MaterialsTab from "./studio/MaterialsTab";
import ProjectTab from "./studio/ProjectTab";
import PropertiesTab from "./studio/PropertiesTab";
import QuantitiesTab from "./studio/QuantitiesTab";
import RightPanel from "./studio/RightPanel";
import SiteImportPanel from "./studio/SiteImportPanel";
import StreetViewPanel from "./studio/StreetViewPanel";
import { footprintToPlanPoints, planBox } from "@/lib/cad-footprint";
import { buildingIdForFootprint, editHousePart, FOOTPRINT_SOURCES, reconstructHouse, reconstructProperty } from "@/lib/cad-reconstruct";
import StatusBar from "./studio/StatusBar";
import ToolPalette from "./studio/ToolPalette";
import TopBar from "./studio/TopBar";
import { Icon } from "./studio/icons";
import { ALL_TOOLS, toolMeta } from "./studio/tools";
import styles from "./studio/studio.module.css";

const DEFAULT_VIEW = { x: -24, y: -24, widthIn: 504, heightIn: 360 };
const FIELD_CATEGORIES = new Set(["pavers", "stone", "brick"]);
const DRAG_TOOLS = new Set(["rect", "property", "circle", "line", "wall", "dimension", "measure", "patio", "walk", "houserect", "deck"]);
const DEFAULT_TITLE = "Diseño sin título";

function newId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function rawWorld(event, pan, zoom, unitSystem) {
  const view = clientToViewBox(event);
  const unit = worldUnit(unitSystem);
  return {
    x: (view.x - pan.x) / (zoom * unit),
    y: (view.y - pan.y) / (zoom * unit),
  };
}

function contentBox(geometry) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x, y, w, h) => {
    if (![x, y, w, h].every(Number.isFinite)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  for (const shape of listShapes(geometry)) {
    const b = shapeBounds(shape);
    if (b && (b.width > 0 || b.height > 0)) add(b.x, b.y, b.width, b.height);
  }
  const site = geometry?.site;
  if (site?.widthIn) add(Number(site.x || 0), Number(site.y || 0), Number(site.widthIn), Number(site.heightIn));
  const ref = geometry?.reference;
  if (ref?.widthIn) add(Number(ref.x || 0), Number(ref.y || 0), Number(ref.widthIn), Number(ref.heightIn));
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, widthIn: Math.max(48, maxX - minX), heightIn: Math.max(48, maxY - minY) };
}

function clientLabelOf(client) {
  return (
    client.name ||
    client.full_name ||
    client.fullName ||
    client.company_name ||
    client.companyName ||
    [client.first_name || client.firstName, client.last_name || client.lastName].filter(Boolean).join(" ") ||
    client.email ||
    "Cliente"
  );
}

function footprintSourceLabel(record) {
  if (record?.geometrySource === "county" && (record.footprintAttribution || record.traceSource)) {
    return record.footprintAttribution || record.traceSource;
  }
  return FOOTPRINT_SOURCES[record?.geometrySource]?.label || "OpenStreetMap";
}

export default function CadApp() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [drawings, setDrawings] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [savedTitle, setSavedTitle] = useState(DEFAULT_TITLE);
  const [clientId, setClientId] = useState("");
  const [clients, setClients] = useState([]);
  const [lastEstimate, setLastEstimate] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [geometry, setGeometry] = useState(() => createEmptyGeometry());
  const [tool, setTool] = useState("select");
  const [pan, setPan] = useState({ x: 40, y: 28 });
  const [zoom, setZoom] = useState(0.3);
  const [selectedId, setSelectedId] = useState("");
  const [selectedOpeningId, setSelectedOpeningId] = useState("");
  const [activeLayerId, setActiveLayerId] = useState("layer-hardscape");
  const [draft, setDraft] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [snap, setSnap] = useState(null);
  const [snaps, setSnaps] = useState({ grid: true, object: true });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("Listo. Empieza a dibujar en la rejilla o pídeselo al asistente.");
  const [products, setProducts] = useState(CAD_PRODUCTS);
  const [productQuery, setProductQuery] = useState("");
  const [productCategory, setProductCategory] = useState("pavers");
  const [activeProductId, setActiveProductId] = useState("cad-unilock-beacon-hill-alpine-grey");
  const [viewMode, setViewMode] = useState("plan");
  const [tab, setTab] = useState("props");
  const [panelOpen, setPanelOpen] = useState(true);
  const [siteOpen, setSiteOpen] = useState(false);
  const [streetOpen, setStreetOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [designQuote, setDesignQuote] = useState(null);
  const [applyingEstimate, setApplyingEstimate] = useState(false);
  const [histVersion, setHistVersion] = useState(0);
  const mapRef = useRef(null);
  const dragRef = useRef(null);
  const geometryRef = useRef(geometry);
  const pendingAssistRef = useRef([]);
  geometryRef.current = geometry;
  const spaceRef = useRef(false);
  const historyRef = useRef([]);
  const historyIndex = useRef(-1);

  const unitSystem = geometry.unitSystem || "imperial";
  // Surface/length quantities from the drawing only; assembly (materials) is listed separately.
  const liveTakeoffs = useMemo(
    () => rollupTakeoffs(computeTakeoffs(geometry).filter((line) => !line.assembly)),
    [geometry],
  );
  const assemblyLines = useMemo(() => computeAssemblyTakeoffs(geometry), [geometry]);
  const totals = useMemo(() => summarizeTakeoffs(liveTakeoffs.filter((line) => !line.info)), [liveTakeoffs]);
  const shapeCount = useMemo(() => listShapes(geometry).length, [geometry]);
  const selected = useMemo(
    () => geometry.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === selectedId),
    [geometry, selectedId],
  );
  const hasHouse = useMemo(
    () =>
      listBuildings(geometry).length > 0 ||
      geometry.layers.some((layer) => layer.shapes?.some((shape) => shape.label === "Building")),
    [geometry],
  );
  const buildingCount = useMemo(() => listBuildings(geometry).length, [geometry]);
  // Allow 3D with only a geocoded site so Google Photorealistic tiles can show the real house
  // before any CAD shapes exist; also when the plan already has geometry.
  const canShow3d = shapeCount > 0 || Boolean(geometry?.site?.lat && geometry?.site?.lng);
  const setbackWarnings = useMemo(() => hardscapeOutsideSetback(geometry), [geometry]);
  const activeProduct = useMemo(
    () => products.find((item) => item.id === activeProductId) || null,
    [products, activeProductId],
  );
  const canUndo = historyIndex.current > 0;
  const canRedo = historyIndex.current < historyRef.current.length - 1;
  void histVersion;

  const withProduct = useCallback(
    (shape, product = activeProduct) => {
      if (!product) return shape;
      return {
        ...shape,
        ...productSnapshot(product),
        label: product.name,
        layerId: product.layerId || shape.layerId,
        stroke: product.color || shape.stroke,
        fill: product.kind === "area" ? `${product.color}55` : shape.fill,
        thickness: product.thicknessIn || shape.thickness,
      };
    },
    [activeProduct],
  );

  // ───────── history ─────────
  const pushHistory = useCallback((next) => {
    const clone = JSON.parse(JSON.stringify(next));
    historyRef.current = historyRef.current.slice(0, historyIndex.current + 1);
    historyRef.current.push(clone);
    if (historyRef.current.length > 80) historyRef.current.shift();
    historyIndex.current = historyRef.current.length - 1;
    setHistVersion((value) => value + 1);
  }, []);

  const resetHistory = useCallback((next) => {
    historyRef.current = [JSON.parse(JSON.stringify(next))];
    historyIndex.current = 0;
    setHistVersion((value) => value + 1);
  }, []);

  const commit = useCallback(
    (updater) => {
      setGeometry((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (next !== prev) pushHistory(next);
        return next;
      });
      setDirty(true);
    },
    [pushHistory],
  );

  useEffect(() => {
    window.__fieldbaseCadSelectPart = (selection) => {
      if (!selection?.buildingId) return;
      setSelectedId(selection.buildingId);
      setSelectedOpeningId(selection.openingId || "");
      setTab("props");
    };
    window.__fieldbaseCadEditPart = (patch) => {
      const selection = window.__fieldbaseCadSelection;
      if (!selection?.buildingId || !selection?.partId) return;
      commit((prev) => {
        const current = listBuildings(prev).find((building) => building.id === selection.buildingId);
        if (!current) return prev;
        const next = editHousePart(current, selection.partId, patch || {});
        if (!next || next === current) return prev;
        return resyncBuildingAttachments(updateShapeById(prev, current.id, () => next), current.id);
      });
    };
    return () => {
      delete window.__fieldbaseCadSelectPart;
      delete window.__fieldbaseCadEditPart;
    };
  }, [commit]);

  const undo = useCallback(() => {
    if (historyIndex.current <= 0) return;
    historyIndex.current -= 1;
    setGeometry(JSON.parse(JSON.stringify(historyRef.current[historyIndex.current])));
    setHistVersion((value) => value + 1);
    setDirty(true);
    setStatus("Deshacer");
  }, []);

  const redo = useCallback(() => {
    if (historyIndex.current >= historyRef.current.length - 1) return;
    historyIndex.current += 1;
    setGeometry(JSON.parse(JSON.stringify(historyRef.current[historyIndex.current])));
    setHistVersion((value) => value + 1);
    setDirty(true);
    setStatus("Rehacer");
  }, []);

  // ───────── view ─────────
  const viewSize = useCallback(() => {
    const node = typeof document !== "undefined" ? document.querySelector('[data-testid="cad-stage"]') : null;
    const rect = node?.getBoundingClientRect();
    return { w: rect?.width || 900, h: rect?.height || 600 };
  }, []);

  const applyFit = useCallback(
    (box, unit = unitSystem, pad = 40, insetTop = 0) => {
      const size = viewSize();
      const fitted = fitWorldToView({ ...box, unitSystem: unit, pad, viewW: size.w, viewH: Math.max(240, size.h - insetTop) });
      setZoom(fitted.zoom);
      setPan({ x: fitted.pan.x, y: fitted.pan.y + insetTop });
    },
    [unitSystem, viewSize],
  );

  const fitView = useCallback(
    (geo = geometryRef.current) => {
      const box = contentBox(geo);
      if (box) {
        // Never zoom in past ~25 ft across so a tiny shape does not fill the screen.
        const min = unitSystem === "metric" ? 7000 : 300;
        const w = Math.max(box.widthIn, min);
        const h = Math.max(box.heightIn, min * 0.66);
        applyFit({ x: box.x - (w - box.widthIn) / 2, y: box.y - (h - box.heightIn) / 2, widthIn: w, heightIn: h }, unitSystem, 50, 44);
      } else {
        applyFit(unitSystem === "metric" ? { x: -600, y: -600, widthIn: 12000, heightIn: 8500 } : DEFAULT_VIEW, unitSystem, 16);
      }
      setStatus("Vista encuadrada");
    },
    [applyFit, unitSystem],
  );

  const zoomBy = useCallback(
    (factor) => {
      const size = viewSize();
      const cx = size.w / 2;
      const cy = size.h / 2;
      setZoom((current) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor));
        const ratio = next / current;
        setPan((p) => ({ x: cx - (cx - p.x) * ratio, y: cy - (cy - p.y) * ratio }));
        return next;
      });
    },
    [viewSize],
  );

  // ───────── bootstrap ─────────
  const loadList = useCallback(async () => {
    const payload = await getJsonOrThrow(await apiFetch("/api/cad/drawings"), "No se pudieron cargar los planos");
    setDrawings(payload?.data || []);
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return undefined;
    resetHistory(createEmptyGeometry());
    loadList().catch((error) => setStatus(error.message));
    apiFetch("/api/cad/products")
      .then((response) => getJsonOrThrow(response, "No se pudo cargar la biblioteca"))
      .then((payload) => {
        if (Array.isArray(payload?.data?.products)) setProducts(payload.data.products);
      })
      .catch((error) => setStatus(error.message));
    apiFetch("/api/clients")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const rows = Array.isArray(payload) ? payload : payload?.data || payload?.clients || [];
        if (Array.isArray(rows)) {
          setClients(rows.filter((row) => row?.id).slice(0, 200).map((row) => ({ id: row.id, label: clientLabelOf(row) })));
        }
      })
      .catch(() => {});
    const raf = requestAnimationFrame(() => applyFit(DEFAULT_VIEW, "imperial", 16));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  // ───────── pointer → world ─────────
  const pointFromEvent = useCallback(
    (event, orthoFrom = null, { gridOnly = false } = {}) => {
      const raw = rawWorld(event, pan, zoom, unitSystem);
      const origin = orthoFrom || dragRef.current?.start || null;
      const grid = unitSystem === "metric" ? 100 : GRID_INCHES;
      let snapped;
      if (gridOnly) {
        snapped = snaps.grid
          ? { x: snapToGrid(raw.x, grid), y: snapToGrid(raw.y, grid), kind: "grid" }
          : { x: raw.x, y: raw.y, kind: "libre" };
      } else if (!snaps.grid && !snaps.object) {
        let { x, y } = raw;
        if (event.shiftKey && origin) {
          if (Math.abs(x - origin.x) >= Math.abs(y - origin.y)) y = origin.y;
          else x = origin.x;
        }
        snapped = { x, y, kind: "libre" };
      } else {
        const found = snapWorld(raw, snaps.object ? geometry : { layers: [] }, {
          unitSystem,
          orthoFrom: event.shiftKey ? origin : null,
          polarFrom: event.altKey ? origin : null,
        });
        snapped = !snaps.grid && found.kind === "grid" ? { x: raw.x, y: raw.y, kind: "libre" } : found;
      }
      setCursor({ x: snapped.x, y: snapped.y });
      setSnap(snapped.kind === "grid" || snapped.kind === "libre" ? null : snapped);
      return snapped;
    },
    [geometry, pan, snaps, unitSystem, zoom],
  );

  const addShape = useCallback(
    (shape) => {
      commit((prev) => {
        const layerId = shape.layerId || activeLayerId;
        const layer = prev.layers.find((item) => item.id === layerId);
        if (layer?.locked) return prev;
        return {
          ...prev,
          layers: prev.layers.map((item) =>
            item.id === layerId ? { ...item, shapes: [...item.shapes, shape] } : item,
          ),
        };
      });
      setSelectedId(shape.id);
    },
    [activeLayerId, commit],
  );

  // ───────── drawings: open / new / save ─────────
  const openDrawing = useCallback(
    async (id) => {
      if (dirty && !window.confirm("Hay cambios sin guardar. ¿Abrir otro plano de todos modos?")) return;
      try {
        const payload = await getJsonOrThrow(await apiFetch(`/api/cad/drawings/${id}`), "No se pudo abrir el plano");
        const drawing = payload.data;
        const next = normalizeGeometry(drawing.revision?.geometry || createEmptyGeometry());
        setActiveId(drawing.id);
        setTitle(drawing.title || DEFAULT_TITLE);
        setSavedTitle(drawing.title || DEFAULT_TITLE);
        setClientId(drawing.clientId || "");
        setGeometry(next);
        resetHistory(next);
        setSelectedId("");
        setDraft(null);
        setViewMode("plan");
        setDirty(false);
        setLastEstimate(null);
        setStatus(`Abierto: ${drawing.title}`);
        requestAnimationFrame(() => fitView(next));
        if (next.site?.lat && !cadEarthAvailable()) {
          apiFetch(`/api/cad/site/photo?lat=${next.site.lat}&lng=${next.site.lng}`)
            .then((response) => (response.ok ? response.blob() : null))
            .then((blob) => {
              if (!blob || blob.size < 4000) throw new Error("sin foto");
              const imageUrl = URL.createObjectURL(blob);
              setGeometry((prev) => ({ ...prev, site: { ...prev.site, imageUrl } }));
            })
            .catch(() => {
              setGeometry((prev) =>
                prev.site && !prev.site.imageUrl ? { ...prev, site: { ...prev.site, imageUrl: makeFakeAerialDataUrl() } } : prev,
              );
            });
        }
      } catch (error) {
        setStatus(error.message || "No se pudo abrir el plano");
      }
    },
    [dirty, fitView, resetHistory],
  );

  const newDesign = useCallback(() => {
    if (dirty && !window.confirm("Hay cambios sin guardar. ¿Empezar un diseño nuevo?")) return;
    const next = createEmptyGeometry();
    setGeometry(next);
    resetHistory(next);
    setActiveId("");
    setTitle(DEFAULT_TITLE);
    setSavedTitle(DEFAULT_TITLE);
    setClientId("");
    setSelectedId("");
    setDraft(null);
    setViewMode("plan");
    setDirty(false);
    setLastEstimate(null);
    setTool("select");
    requestAnimationFrame(() => applyFit(DEFAULT_VIEW, "imperial", 16));
    setStatus("Diseño nuevo en blanco");
  }, [applyFit, dirty, resetHistory]);

  const commitTitle = useCallback(async () => {
    const clean = title.trim() || DEFAULT_TITLE;
    if (clean !== title) setTitle(clean);
    if (!activeId || clean === savedTitle) return;
    try {
      await getJsonOrThrow(
        await apiFetch(`/api/cad/drawings/${activeId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: clean }),
        }),
        "No se pudo renombrar",
      );
      setSavedTitle(clean);
      await loadList();
      setStatus("Nombre actualizado");
    } catch (error) {
      setStatus(error.message);
    }
  }, [activeId, loadList, savedTitle, title]);

  const changeClient = useCallback(
    async (value) => {
      setClientId(value);
      if (!activeId) return;
      try {
        await getJsonOrThrow(
          await apiFetch(`/api/cad/drawings/${activeId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientId: value || null }),
          }),
          "No se pudo asignar el cliente",
        );
        setStatus(value ? "Cliente asignado al proyecto" : "Cliente quitado");
      } catch (error) {
        setStatus(error.message);
      }
    },
    [activeId],
  );

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const safeGeometry = persistableGeometry(geometry);
      const cleanTitle = title.trim() || DEFAULT_TITLE;
      if (!activeId) {
        const payload = await getJsonOrThrow(
          await apiFetch("/api/cad/drawings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: cleanTitle,
              unitSystem: safeGeometry.unitSystem || "imperial",
              geometry: safeGeometry,
              clientId: clientId || null,
            }),
          }),
          "No se pudo guardar",
        );
        setActiveId(payload.data.id);
        setSavedTitle(cleanTitle);
        setDirty(false);
        await loadList();
        setStatus(`Guardado: ${cleanTitle}`);
        return payload.data.id;
      }
      await getJsonOrThrow(
        await apiFetch(`/api/cad/drawings/${activeId}/revisions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ geometry: safeGeometry }),
        }),
        "No se pudo guardar",
      );
      if (cleanTitle !== savedTitle) await commitTitle();
      setDirty(false);
      await loadList();
      setStatus("Guardado");
      return activeId;
    } catch (error) {
      setStatus(error.message || "No se pudo guardar");
      return null;
    } finally {
      setSaving(false);
    }
  }, [activeId, clientId, commitTitle, geometry, loadList, savedTitle, title]);

  const applyEstimate = useCallback(async () => {
    setApplyingEstimate(true);
    try {
      const drawingId = (await save()) || activeId;
      if (!drawingId) throw new Error("Guarda el plano antes de aplicar al estimado");
      const payload = await getJsonOrThrow(
        await apiFetch(`/api/cad/drawings/${drawingId}/apply-estimate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientName: title.trim() || "Takeoff CAD",
            clientId: clientId || null,
          }),
        }),
        "No se pudo aplicar al estimado",
      );
      const estimate = payload?.data?.estimate || {};
      setLastEstimate({ id: estimate.id || payload?.data?.estimateId || "", number: estimate.estimateNumber || "" });
      setStatus(
        estimate.estimateNumber
          ? `Cantidades aplicadas a ${estimate.estimateNumber} (precios en 0 — complétalos en Estimados)`
          : "Cantidades aplicadas al estimado",
      );
      setTab("project");
      await loadList();
    } catch (error) {
      setStatus(error.message || "No se pudo aplicar al estimado");
    } finally {
      setApplyingEstimate(false);
    }
  }, [activeId, clientId, loadList, save, title]);

  // ───────── editing helpers ─────────
  const toggleLayer = (layerId, key = "visible") => {
    commit((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) =>
        layer.id === layerId
          ? { ...layer, [key]: key === "visible" ? layer.visible === false : !layer[key] }
          : layer,
      ),
    }));
  };

  const rotateNorth = () => {
    commit((prev) => ({ ...prev, northDeg: (Number(prev.northDeg || 0) + 90) % 360 }));
  };

  const placeDesign = useCallback(
    (pack, message = "Elemento colocado") => {
      commit((prev) => mergePackInto(prev, pack));
      setStatus(message);
    },
    [commit],
  );

  const finishProperty = useCallback(
    (points) => {
      if (!points || points.length < 3) return;
      const shape = createPropertyLine({ points });
      if (!shape) return;
      addShape(shape);
      setDraft(null);
      setTool("select");
      setActiveLayerId(LAYER_CONSTRAINTS);
      setTab("props");
      setStatus("Línea de propiedad · ajusta los retiros en Propiedades");
    },
    [addShape],
  );

  const finishDrainage = useCallback(
    (points) => {
      if (!points || points.length < 2) return;
      const shape = createDrainagePath({ points, gradePercent: 2 });
      if (!shape) return;
      addShape(shape);
      setDraft(null);
      setTool("select");
      setActiveLayerId(LAYER_CONSTRAINTS);
      setTab("props");
      setStatus(
        `Drenaje ${shape.gradePercent}% · ${formatLength(
          Math.hypot(points[points.length - 1].x - points[0].x, points[points.length - 1].y - points[0].y),
          unitSystem,
        )}`,
      );
    },
    [addShape, unitSystem],
  );

  const finishHouse = useCallback(
    (points) => {
      if (!points || points.length < 3) return;
      const pack = createBuildingPack({
        points,
        buildingType: "house",
        name: listBuildings(geometryRef.current).length ? `Edificio ${listBuildings(geometryRef.current).length + 1}` : "Casa",
      });
      const building = normalizeBuilding({
        ...pack.building,
        geometrySource: "measurement",
        footprintVerified: false,
        photoTextured: false,
      });
      placeDesign({ ...pack, building, siteShapes: [building] }, "Casa dibujada · huella estimada · agrega puertas con la herramienta Puerta");
      setDraft(null);
      setTool("select");
      setSelectedId(pack.building.id);
      setSelectedOpeningId("");
      setTab("props");
    },
    [placeDesign],
  );

  const finishBed = useCallback(
    (points) => {
      if (!points || points.length < 3) return;
      const bed = createBed({ points });
      placeDesign({ plants: [bed] }, "Jardín dibujado · mulch, tierra y plantas en Propiedades");
      setDraft(null);
      setTool("select");
      setSelectedId(bed.id);
      setTab("props");
    },
    [placeDesign],
  );

  const finishPoly = useCallback(
    (points) => {
      if (!points || points.length < 3) return;
      const onHardscape = activeLayerId === "layer-hardscape";
      const shape = withProduct(
        {
          id: newId("poly"),
          type: "poly",
          layerId: activeLayerId,
          points,
          closed: true,
          label: onHardscape ? "Patio" : activeProduct?.name || "Área",
        },
        activeProduct?.kind === "area" ? activeProduct : null,
      );
      if (onHardscape) shape.label = "Patio";
      addShape(shape);
      setDraft(null);
      setTool("select");
      setTab("props");
      setStatus("Polígono cerrado · edita lados y vértices en Propiedades");
    },
    [activeLayerId, activeProduct, addShape, withProduct],
  );

  const finishDraft = useCallback(
    (points, drawTool = tool) => {
      if (drawTool === "house") finishHouse(points);
      else if (drawTool === "bed") finishBed(points);
      else if (drawTool === "property") finishProperty(points);
      else if (drawTool === "drainage") finishDrainage(points);
      else if (drawTool === "poly") finishPoly(points);
    },
    [finishBed, finishDrainage, finishHouse, finishPoly, finishProperty, tool],
  );

  const connectWalkToSelected = useCallback(() => {
    const patio = selected;
    if (!patio) return;
    placeDesign(createConnectedWalkway(patio, { lengthIn: 144, widthIn: 48, geometry }), "Camino conectado al patio");
  }, [geometry, placeDesign, selected]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    if (selectedOpeningId) {
      const owner = listBuildings(geometryRef.current).find((b) => b.id === selectedId && findOpening(b, selectedOpeningId));
      if (owner) {
        commit((prev) => {
          const b = listBuildings(prev).find((item) => item.id === owner.id);
          if (!b) return prev;
          const cleaned = removeBuildingOpening(b, selectedOpeningId);
          return resyncBuildingAttachments(updateShapeById(prev, b.id, () => cleaned), b.id);
        });
        setSelectedOpeningId("");
        setStatus("Abertura borrada");
        return;
      }
    }
    commit((prev) => {
      const removed = {
        ...prev,
        layers: prev.layers.map((layer) => ({
          ...layer,
          shapes: layer.shapes.filter((shape) => shape.id !== selectedId && shape.ownerId !== selectedId),
        })),
      };
      // Deleting a building releases everything that was attached to it.
      return resyncBuildingAttachments(removed, selectedId);
    });
    setSelectedId("");
    setSelectedOpeningId("");
    setStatus("Elemento borrado");
  }, [commit, selectedId, selectedOpeningId]);

  const duplicateSelected = useCallback(() => {
    if (!selected) return;
    const copy = {
      ...JSON.parse(JSON.stringify(selected)),
      id: newId(selected.type),
      x: (selected.x || 0) + 12,
      y: (selected.y || 0) + 12,
      cx: selected.cx != null ? selected.cx + 12 : selected.cx,
      cy: selected.cy != null ? selected.cy + 12 : selected.cy,
      x1: selected.x1 != null ? selected.x1 + 12 : selected.x1,
      y1: selected.y1 != null ? selected.y1 + 12 : selected.y1,
      x2: selected.x2 != null ? selected.x2 + 12 : selected.x2,
      y2: selected.y2 != null ? selected.y2 + 12 : selected.y2,
      points: Array.isArray(selected.points)
        ? selected.points.map((point) => ({ x: point.x + 12, y: point.y + 12 }))
        : selected.points,
    };
    delete copy.hardscapeGroupId;
    delete copy.hardscapeRole;
    delete copy.attach;
    addShape(copy);
    setStatus("Duplicado");
  }, [addShape, selected]);

  const pickProduct = useCallback((item) => {
    setActiveProductId(item.id);
    setActiveLayerId(item.layerId || "layer-hardscape");
    let next = toolForProduct(item);
    if (next === "rect" && FIELD_CATEGORIES.has(item.category)) next = "patio";
    setTool(next);
    setStatus(`${item.series || item.name} · herramienta: ${toolMeta(next).label}`);
  }, []);

  const applyProductToSelected = useCallback(() => {
    if (!selected || !activeProduct) return;
    commit((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => ({
        ...layer,
        shapes: layer.shapes.map((shape) =>
          shape.id === selected.id
            ? {
                ...shape,
                ...productSnapshot(activeProduct),
                label: activeProduct.name,
                stroke: activeProduct.color || shape.stroke,
                fill: activeProduct.kind === "area" ? `${activeProduct.color}55` : shape.fill,
              }
            : shape,
        ),
      })),
    }));
    setStatus(`Producto aplicado: ${activeProduct.name}`);
  }, [activeProduct, commit, selected]);

  const applySize = (widthIn, heightIn) => {
    if (!selected || !(widthIn > 0) || !(heightIn > 0)) return;
    commit((prev) => applySizeToShape(prev, selected.id, widthIn, heightIn));
    setStatus(
      hardscapeGroupIdOf(selected)
        ? "Medida exterior aplicada (borde soldado regenerado)"
        : "Medida aplicada",
    );
  };

  const rotateSelected = (degrees) => {
    if (!selected) return;
    commit((prev) => resyncAfterEdit(updateShapeById(prev, selected.id, (shape) => rotateShape(shape, degrees)), selected.id));
    setStatus("Girado");
  };

  const setNoteText = (text) => {
    if (!selected) return;
    commit((prev) => updateShapeById(prev, selected.id, (shape) => ({ ...shape, text, label: text })));
  };

  const applySetbacks = (nextSetbacks) => {
    if (!selected || !isPropertyShape(selected)) return;
    commit((prev) => updatePropertySetbacks(prev, selected.id, nextSetbacks));
    setStatus("Retiros actualizados");
  };

  const applyDrainageGrade = (gradePercent) => {
    if (!selected || !isDrainageShape(selected)) return;
    commit((prev) => updateDrainageGrade(prev, selected.id, gradePercent));
    setStatus(`Pendiente ${gradePercent}%`);
  };

  const applyAssembly = (patch = {}) => {
    const { hardscapeGroupId, ...profilePatch } = patch || {};
    const groupId = hardscapeGroupId || hardscapeGroupIdOf(selected) || "";
    commit((prev) =>
      groupId ? withGroupAssemblyProfile(prev, groupId, profilePatch) : withAssemblyProfile(prev, profilePatch),
    );
    setStatus(groupId ? "Ensamble del patio actualizado" : "Ensamble actualizado");
  };

  const moveVertex = (index, point) => {
    if (!selected) return;
    commit((prev) => resyncAfterEdit(updateShapeById(prev, selected.id, (shape) => movePolyVertex(shape, index, point)), selected.id));
    setStatus(`Vértice ${index + 1} actualizado`);
  };

  const setEdgeLength = (index, lengthIn) => {
    if (!selected?.points) return;
    const pts = selected.points;
    const a = pts[index];
    const nextIndex = (index + 1) % pts.length;
    const b = pts[nextIndex];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0) || !(lengthIn > 0)) return;
    const point = { x: a.x + ((b.x - a.x) / len) * lengthIn, y: a.y + ((b.y - a.y) / len) * lengthIn };
    commit((prev) => resyncAfterEdit(updateShapeById(prev, selected.id, (shape) => movePolyVertex(shape, nextIndex, point)), selected.id));
    setStatus(`Lado ${index + 1} → ${formatLength(lengthIn, unitSystem)}`);
  };

  // ───────── site import / reference ─────────
  const loadSite = useCallback(
    (site, options = {}) => {
      if (geometryRef.current.site?.imageUrl?.startsWith("blob:") && geometryRef.current.site.imageUrl !== site?.imageUrl) {
        URL.revokeObjectURL(geometryRef.current.site.imageUrl);
      }
      commit((prev) => {
        const base = options.replace
          ? { ...createEmptyGeometry(), unitSystem: prev.unitSystem || "imperial" }
          : prev;
        const next = { ...base, site };
        geometryRef.current = next;
        return next;
      });
      if (site?.widthIn) applyFit(site, unitSystem, 12);
      // Street View opens with the aerial so the facade is visible without hunting for the button.
      if (!options.skipStreet && Number.isFinite(Number(site?.lat)) && Number.isFinite(Number(site?.lng))) {
        setStreetOpen(true);
      }
      setStatus(`Sitio importado: ${site.address || "referencia aérea"} · dibuja encima de la imagen`);
    },
    [applyFit, commit, unitSystem],
  );

  /** Zoom tight around a plan polygon so outdoor work around the house is easy. */
  const fitToHousePoints = useCallback(
    (points, pad = 0.55) => {
      const box = planBox(points);
      if (!(box.widthIn > 0 && box.heightIn > 0)) return;
      const w = Math.max(box.widthIn, 240);
      const h = Math.max(box.heightIn, 180);
      const padX = w * pad;
      const padY = h * pad;
      setTimeout(
        () =>
          applyFit(
            {
              x: box.x - padX,
              y: box.y - padY,
              widthIn: w + padX * 2,
              heightIn: h + padY * 2,
            },
            unitSystem,
            24,
            40,
          ),
        200,
      );
    },
    [applyFit, unitSystem],
  );

  /** Turn an OpenStreetMap footprint candidate into a building at the right scale and position on the site photo. */
  const traceFootprint = useCallback(
    (candidate, siteOverride) => {
      const site = siteOverride || geometryRef.current.site;
      if (!site?.widthIn || !candidate?.ring?.length) return null;
      const points = footprintToPlanPoints(site, candidate.ring);
      if (points.length < 3) return null;
      const source = FOOTPRINT_SOURCES[candidate.geometrySource] ? candidate.geometrySource : "openstreetmap";
      const rebuilt = reconstructHouse({
        points,
        source,
        verified: false,
        buildingType: candidate.buildingType || "house",
        stories: candidate.stories || 1,
        roofType: candidate.roofType && candidate.roofType !== "flat" ? candidate.roofType : "gable",
        name: "Casa",
        osmId: candidate.id,
        id: buildingIdForFootprint({ ...candidate, geometrySource: source }),
        footprintAttribution: candidate.footprintAttribution,
        footprintLicense: candidate.footprintLicense,
        wallHeightIn: Number(candidate.heightFt) >= 6 && Number(candidate.heightFt) <= 40 ? Number(candidate.heightFt) * 12 : undefined,
      });
      if (!rebuilt.ok) {
        setStatus(rebuilt.message || "La huella no se pudo reconstruir.");
        return null;
      }
      const building = rebuilt.building;
      const pack = { building, siteShapes: [building], dimensions: buildingDimensions(building) };
      commit((prev) => {
        const cleaned = {
          ...prev,
          layers: (prev.layers || []).map((layer) => ({
            ...layer,
            shapes: (layer.shapes || []).filter((shape) => !(shape.kind === "building" && shape.osmId === candidate.id)),
          })),
        };
        return mergePackInto(cleaned, pack);
      });
      setSelectedId(building.id);
      setSelectedOpeningId("");
      setViewMode("plan");
      fitToHousePoints(points);
      setStatus(`Casa reconstruida desde ${footprintSourceLabel({ geometrySource: source, footprintAttribution: candidate.footprintAttribution })} · huella estimada · ${Math.round(candidate.areaSqFt || 0)} sq ft · muros y techo separados en 3D`);
      return building;
    },
    [commit, fitToHousePoints],
  );

  /**
   * Reconstruct the house and a detached garage from the first permitted footprint source.
   * The aerial view stays a geographic reference. A missing footprint creates no building.
   */
  const traceHouseEasy = useCallback(
    async () => {
      const site = geometryRef.current.site;
      if (!site?.lat || !site?.widthIn) {
        setStatus("Primero importa el sitio (dirección) para ubicar la casa");
        return null;
      }
      setStatus("Buscando la huella de la propiedad…");
      setViewMode("iso");
      let list = [];
      let comparison = null;
      try {
        const params = new URLSearchParams({ lat: String(site.lat), lng: String(site.lng) });
        if (site.address) params.set("address", site.address);
        const payload = await getJsonOrThrow(
          await apiFetch(`/api/cad/site/footprint?${params.toString()}`, {
            timeoutMs: 36000,
          }),
          "No se pudo consultar la huella",
        );
        list = Array.isArray(payload?.data?.candidates) ? payload.data.candidates : [];
        comparison = payload?.data?.comparison || null;
      } catch {
        list = [];
      }

      const rebuilt = reconstructProperty(site, list);
      if (!rebuilt.ok) {
        setStatus("Esta propiedad no tiene una huella confiable. Ingresa ancho y fondo, o traza la casa a mano. El mapa queda como referencia.");
        return null;
      }

      const buildings = rebuilt.buildings;
      const pack = {
        siteShapes: buildings,
        dimensions: buildings.flatMap((building) => buildingDimensions(building)),
      };
      const scrubbed = {
        ...geometryRef.current,
        layers: (geometryRef.current.layers || []).map((layer) => ({
          ...layer,
          shapes: (layer.shapes || []).filter(
            (shape) =>
              !(
                shape.kind === "building" &&
                (shape.traceSource || shape.osmId === "ai-vision" || String(shape.osmId || "").startsWith("way/"))
              ),
          ),
        })),
      };
      const traced = mergePackInto(scrubbed, pack);
      if (Array.isArray(rebuilt.placementObstacles)) {
        traced.site = { ...(traced.site || site), placementObstacles: rebuilt.placementObstacles };
      }
      geometryRef.current = traced;
      commit(() => traced);
      const house = buildings.find((building) => building.buildingType === "house") || buildings[0];
      setSelectedId(house.id);
      setSelectedOpeningId("");
      setSiteOpen(false);
      setViewMode("iso");
      fitToHousePoints(buildings.flatMap((building) => building.points || []));
      const garage = buildings.some((building) => building.buildingType === "garage" || building.buildingType === "shed");
      const sourceLabel = footprintSourceLabel(house);
      const drawn = list.find((item) => item.buildingType === "house") || list[0];
      const drawnArea = Math.round(Number(drawn?.areaSqFt) || 0);
      if (comparison?.disagreement && drawnArea > 0) {
        const countyHeight = Number(comparison.heightFt);
        const heightText = countyHeight >= 6 && countyHeight <= 40 ? ` · altura ${countyHeight} ft` : "";
        setStatus(
          `Huella estimada · OpenStreetMap ${drawnArea} sq ft · ${comparison.label} ${Math.round(Number(comparison.areaSqFt) || 0)} sq ft${heightText}. Las áreas difieren más de 20%. Ingresa ancho, fondo y altura de pared.`,
        );
      } else {
        setStatus(
          garage
            ? `Casa y garaje reconstruidos desde ${sourceLabel} · geometría estimada · cada edificio en su lugar`
            : `Casa reconstruida desde ${sourceLabel} · geometría estimada · huella en su lugar`,
        );
      }
      return house;
    },
    [commit, fitToHousePoints],
  );

  /** Set a siding / roof / door / window color on the selected (or main) building, e.g. from the Street View eyedropper. */
  const applyHouseColor = useCallback(
    (target, hex) => {
      const buildings = listBuildings(geometryRef.current);
      const building = buildings.find((item) => item.id === selectedId) || buildings.find((item) => item.buildingType === "house") || buildings[0];
      if (!building) {
        setStatus("Primero traza o dibuja la casa para aplicarle el color");
        return false;
      }
      commit((prev) =>
        resyncBuildingAttachments(
          updateShapeById(prev, building.id, (shape) => {
            if (target === "siding") return normalizeBuilding({ ...shape, siding: { type: shape.siding?.type, color: hex }, wallFinish: {} });
            if (target === "roof") return normalizeBuilding({ ...shape, roofColor: hex });
            const wantWindow = target === "window";
            return normalizeBuilding({
              ...shape,
              openings: (shape.openings || []).map((o) => (o.kind !== "garage" && (o.kind === "window") === wantWindow ? { ...o, color: hex } : o)),
            });
          }),
          building.id,
        ),
      );
      setStatus(`Color ${hex} aplicado a ${{ siding: "el siding", roof: "el techo", door: "las puertas", window: "las ventanas" }[target]}`);
      return true;
    },
    [commit, selectedId],
  );

  const startManualTrace = () => {
    setTool("house");
    setSiteOpen(false);
    setStatus("Traza la casa: clic en cada esquina de la casa sobre la foto · Enter cierra");
  };

  const clearSite = () => {
    commit((prev) => ({ ...prev, site: null }));
    setStatus("Imagen del sitio quitada");
    requestAnimationFrame(() => fitView());
  };

  const clearReference = () => {
    commit((prev) => ({ ...prev, reference: null }));
    setStatus("Referencia quitada");
  };

  const onReferenceFile = (file) => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      setStatus("La referencia tiene que ser una imagen");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const imageUrl = String(reader.result || "");
      if (imageUrl.length > 800_000) {
        setStatus("La imagen es muy grande. Usa un JPG o PNG de menos de 500 KB.");
        return;
      }
      const image = new Image();
      image.onload = () => {
        const widthIn = 40 * 12;
        const heightIn = widthIn * ((image.naturalHeight || 1) / (image.naturalWidth || 1));
        commit((prev) => ({
          ...prev,
          reference: { name: file.name || "Referencia", imageUrl, x: 0, y: 0, widthIn, heightIn },
        }));
        applyFit({ x: 0, y: 0, widthIn, heightIn }, unitSystem, 40);
        setStatus("Referencia cargada. Ajusta el ancho real en pies.");
      };
      image.src = imageUrl;
    };
    reader.readAsDataURL(file);
  };

  // ───────── AI commands ─────────
  const runAssist = useCallback(
    async (actions = []) => {
      if (!Array.isArray(actions) || !actions.length) return { done: [], quote: null };
      const done = [];
      const load = actions.find((action) => action.type === "load_site" && action.query);
      const rest = actions.filter((action) => action.type !== "load_site");
      const wantsTrace = rest.some((action) => action.type === "trace_house");
      const wants3d = rest.some((action) => action.type === "show_3d" || action.type === "front_modern");
      const wantsQuote = rest.some((action) => action.type === "quote" || action.type === "front_modern" || action.type === "set_surface");
      let drawActions = rest.filter((action) => !["trace_house", "show_3d", "quote"].includes(action.type));

      if (load) {
        try {
          const payload = await getJsonOrThrow(
            await apiFetch(`/api/cad/site?q=${encodeURIComponent(load.query)}`, { timeoutMs: 25000 }),
            "No encontramos esa dirección",
          );
          const site = payload?.data;
          if (!site?.lat) throw new Error("No encontramos esa dirección");
          let imageUrl = "";
          try {
            const photo = await apiFetch(
              `/api/cad/site/photo?lat=${encodeURIComponent(site.lat)}&lng=${encodeURIComponent(site.lng)}`,
              { timeoutMs: 25000 },
            );
            if (photo.ok && String(photo.headers.get("content-type") || "").startsWith("image/")) {
              const blob = await photo.blob();
              if (blob && blob.size >= 4000) imageUrl = URL.createObjectURL(blob);
            }
          } catch {
            imageUrl = "";
          }
          const loaded = { ...site, imageUrl: imageUrl || makeFakeAerialDataUrl(), fakeHouse: !imageUrl };
          const fresh = { ...createEmptyGeometry(), unitSystem: geometryRef.current.unitSystem || "imperial", site: loaded };
          geometryRef.current = fresh;
          loadSite(loaded, { replace: true, skipStreet: true });
          if (wants3d || wantsTrace) {
            setViewMode("iso");
            setStatus("Foto del terreno lista. Trazando la casa…");
          }
          done.push(describeAction(load));
        } catch (error) {
          done.push(`No se pudo importar el sitio (${error.message})`);
        }
      }

      if (wantsTrace) {
        const traced = await traceHouseEasy();
        done.push(
          traced
            ? `Casa reconstruida desde ${footprintSourceLabel(traced)}`
            : "Esta propiedad no tiene una huella confiable. Ingresa las medidas o traza a mano.",
        );
        if (geometryRef.current.site?.lat) {
          drawActions = drawActions.filter((action) => {
            if (action.type === "draw_house") return false;
            if (!traced && action.type === "style_house") return false;
            return true;
          });
        }
      }

      let changed = false;
      if (drawActions.length) {
        const applied = applyCadActions(geometryRef.current, drawActions, {
          fieldProductId:
            activeProduct?.kind === "area" && FIELD_CATEGORIES.has(activeProduct.category) ? activeProduct.id : undefined,
        });
        changed = applied.changed;
        if (applied.changed) {
          geometryRef.current = applied.geometry;
          commit(() => applied.geometry);
          setTool("select");
          setDraft(null);
          if (!wants3d) setViewMode("plan");
          if (!wants3d) requestAnimationFrame(() => fitView(applied.geometry));
          setStatus("El asistente dibujó en el plano");
        }
        if (applied.notes?.includes("need_house")) done.push("Falta la casa para poner el hardscape");
        for (const effect of applied.effects) {
          if (effect.type === "undo") undo();
          if (effect.type === "fit") fitView();
          if (effect.type === "zoom_in") zoomBy(1.25);
          if (effect.type === "zoom_out") zoomBy(0.8);
        }
        for (const action of drawActions) done.push(describeAction(action));
      }

      if (wants3d) {
        setViewMode("iso");
        setStatus(
          geometryRef.current.site?.lat
            ? "3D de la casa real. Empieza suave y se afina sola, sin recargar el barrio."
            : "3D del diseño. Importa la dirección para ver la casa real.",
        );
        done.push("Vista 3D");
      }

      let quote = null;
      if (wantsQuote || changed) {
        quote = quoteDesign(geometryRef.current);
        if (quote.lines.length || wantsQuote) setDesignQuote(quote);
        if (quote.lines.length) done.push(`Total $${quote.total.toFixed(2)}`);
      }
      return { done, quote };
    },
    [activeProduct, commit, fitView, loadSite, traceHouseEasy, undo, zoomBy],
  );

  // Compatibility for the e2e/diagnostics hook and AI snapshot.
  useEffect(() => {
    window.__fieldbaseCadSnapshot = () => ({
      hasSite: Boolean(geometry.site),
      hasHouse,
      buildings: buildingCount,
      doors: listBuildings(geometry).reduce((sum, b) => sum + (b.openings || []).length, 0),
      shapes: shapeCount,
      address: geometry.site?.address || "",
      patio: geometry.layers.some((layer) => layer.shapes?.some((shape) => /patio/i.test(String(shape.label || "")))),
    });
    return () => {
      if (window.__fieldbaseCadSnapshot) delete window.__fieldbaseCadSnapshot;
    };
  }, [buildingCount, geometry, hasHouse, shapeCount]);

  useEffect(() => {
    if (selectedId) setTab((current) => (current === "materials" || current === "layers" ? current : "props"));
  }, [selectedId]);

  // ───────── drawing interaction ─────────
  const addDraftPoint = (point) => {
    const existing = draft?.points || [];
    if (existing.length >= 3 && (tool === "poly" || tool === "property" || tool === "house" || tool === "bed")) {
      const first = existing[0];
      const last = existing[existing.length - 1];
      const tol = Math.max(unitSystem === "metric" ? 150 : 10, 12 / (zoom * worldUnit(unitSystem)));
      if (Math.hypot(point.x - first.x, point.y - first.y) <= tol || Math.hypot(point.x - last.x, point.y - last.y) < 1) {
        finishDraft(existing, tool);
        return;
      }
    }
    if (existing.length >= 2 && tool === "drainage") {
      const last = existing[existing.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) < 1) {
        finishDraft(existing, tool);
        return;
      }
    }
    const points = [...existing, point];
    const [first, ...others] = points;
    const closeHint = (tool === "house" || tool === "bed" || tool === "property" || tool === "poly") && points.length >= 3;
    setDraft({
      points,
      path: `M ${first.x} ${first.y} ${others.map((item) => `L ${item.x} ${item.y}`).join(" ")}${closeHint ? " Z" : ""}`,
    });
  };

  const addArcPoint = (point) => {
    const points = [...(draft?.points || []), point];
    if (points.length >= 3) {
      const arc = arcFromThreePoints(points[0], points[1], points[2]);
      setDraft(null);
      if (!arc) {
        setStatus("Esos 3 puntos no forman un arco");
        return;
      }
      addShape({ id: newId("arc"), type: "arc", layerId: activeLayerId, ...arc, label: "Arco", fill: "none", stroke: "#38bdf8" });
      setStatus("Arco creado");
      return;
    }
    const [first, ...rest] = points;
    setDraft({ points, path: `M ${first.x} ${first.y} ${rest.map((item) => `L ${item.x} ${item.y}`).join(" ")}` });
  };

  const placeOpening = (kind, point) => {
    const k = unitSystem === "metric" ? 25.4 : 1;
    const hit = nearestBuildingWall(geometryRef.current, point, k);
    const slop = Math.max(36 * k, 20 / (zoom * worldUnit(unitSystem)));
    if (!hit || hit.dist > slop) {
      setStatus(listBuildings(geometryRef.current).length ? "Haz clic sobre una pared de la casa" : "Primero dibuja una casa");
      return;
    }
    const out = addBuildingOpening(hit.building, { kind, wall: hit.wall, offsetIn: hit.offsetIn });
    if (!out.opening) {
      setStatus("No cabe ahí: prueba en un tramo de pared más largo");
      return;
    }
    commit((prev) => resyncBuildingAttachments(updateShapeById(prev, hit.building.id, () => out.building), hit.building.id));
    setSelectedId(hit.building.id);
    setSelectedOpeningId(out.opening.id);
    setTab("props");
    setStatus(`${kind === "window" ? "Ventana" : "Puerta"} colocada en la pared ${hit.wall + 1} · arrástrala o ajusta en Propiedades`);
  };

  const onPointerDown = (event) => {
    const view = clientToViewBox(event);
    const raw = rawWorld(event, pan, zoom, unitSystem);
    const point = pointFromEvent(event, null, { gridOnly: tool === "select" });
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic/expired pointers cannot be captured; drawing still works.
    }
    const panNow = tool === "pan" || event.button === 1 || event.button === 2 || spaceRef.current;
    if (panNow) {
      event.preventDefault();
      dragRef.current = { type: "pan", x: event.clientX, y: event.clientY, pan, scale: view.scale };
      return;
    }
    if ((tool === "property" && draft?.points?.length) || tool === "drainage") {
      dragRef.current = { type: "press", tool, start: point, x: event.clientX, y: event.clientY, pan, scale: view.scale };
      return;
    }
    if (DRAG_TOOLS.has(tool)) {
      dragRef.current = { type: tool, start: point, x: event.clientX, y: event.clientY, pan, scale: view.scale };
      setDraft({ path: `M ${point.x} ${point.y}` });
      return;
    }
    if (tool === "select") {
      const slop = Math.max(unitSystem === "metric" ? 40 : 6, handleSizeIn(zoom, unitSystem));
      const handle = hitHandle(shapeHandles(selected), raw, slop);
      if (handle && selected) {
        dragRef.current = { type: "resize", handle, id: selected.id, snapshot: JSON.parse(JSON.stringify(geometry)) };
        return;
      }
      const kUnit = unitSystem === "metric" ? 25.4 : 1;
      for (const building of listBuildings(geometry)) {
        const opening = findOpeningNear(building, raw, slop, kUnit);
        if (opening && (building.id === selectedId || !hitTest(geometry, raw, slop) || hitTest(geometry, raw, slop)?.id === building.id)) {
          setSelectedId(building.id);
          setSelectedOpeningId(opening.id);
          dragRef.current = { type: "opening", id: building.id, openingId: opening.id, wall: opening.wall, snapshot: JSON.parse(JSON.stringify(geometry)) };
          return;
        }
      }
      const hit = hitTest(geometry, raw, slop);
      setSelectedId(hit?.id || "");
      setSelectedOpeningId("");
      if (hit) {
        setActiveLayerId(hit.layerId || activeLayerId);
        dragRef.current = { type: "move", id: hit.id, start: point, snapshot: JSON.parse(JSON.stringify(geometry)) };
      }
      return;
    }
    dragRef.current = { type: "press", tool, start: point, x: event.clientX, y: event.clientY, pan, scale: view.scale };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    const editing = drag?.type === "move" || drag?.type === "resize" || drag?.type === "opening";
    const point = pointFromEvent(event, drag?.start, { gridOnly: editing });
    if (drag?.type === "opening") {
      const building = listBuildings(drag.snapshot).find((item) => item.id === drag.id);
      if (!building) return;
      const raw = rawWorld(event, pan, zoom, unitSystem);
      const hit = nearestWallPoint(building, raw, unitSystem === "metric" ? 25.4 : 1);
      if (!hit) return;
      const same = hit.wall === drag.wall;
      const patch = same ? { offsetIn: hit.offsetIn } : { wall: hit.wall, offsetIn: hit.offsetIn };
      const nextBuilding = updateBuildingOpening(building, drag.openingId, patch);
      setGeometry(resyncBuildingAttachments(updateShapeById(drag.snapshot, building.id, () => nextBuilding), building.id));
      return;
    }
    if (drag?.type === "move") {
      setGeometry(translateShapeById(drag.snapshot, drag.id, point.x - drag.start.x, point.y - drag.start.y));
      return;
    }
    if (drag?.type === "resize") {
      const original = drag.snapshot.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === drag.id);
      if (!original) return;
      let nextShape = original;
      if (drag.handle.id === "p1" || drag.handle.id === "p2") nextShape = moveLineEnd(original, drag.handle.id, point);
      else if (String(drag.handle.id).startsWith("v")) nextShape = movePolyVertex(original, drag.handle.index, point);
      else nextShape = resizeRectByHandle(original, drag.handle.id, point);
      let next;
      if (nextShape.type === "rect" && hardscapeGroupIdOf(original)) {
        next = syncHardscapeAfterRectEdit(drag.snapshot, drag.id, nextShape);
      } else {
        next = updateShapeById(drag.snapshot, drag.id, () => nextShape);
        if (nextShape.type === "rect") next = withSyncedDimensions(next, drag.id);
        else if (nextShape.kind === "building" || nextShape.attach) next = resyncAfterEdit(next, drag.id);
      }
      setGeometry(next);
      return;
    }
    if (drag?.type === "press") {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) {
        dragRef.current = { ...drag, type: "pan", lastX: event.clientX, lastY: event.clientY };
        if (mapRef.current) {
          mapRef.current.panBy(-(event.clientX - drag.x), -(event.clientY - drag.y));
          return;
        }
        setPan({
          x: drag.pan.x + (event.clientX - drag.x) / (drag.scale || 1),
          y: drag.pan.y + (event.clientY - drag.y) / (drag.scale || 1),
        });
      }
      return;
    }
    if (drag?.type === "pan") {
      if (mapRef.current) {
        mapRef.current.panBy(-(event.clientX - (drag.lastX || drag.x)), -(event.clientY - (drag.lastY || drag.y)));
        dragRef.current = { ...drag, lastX: event.clientX, lastY: event.clientY };
        return;
      }
      const scale = drag.scale || 1;
      setPan({ x: drag.pan.x + (event.clientX - drag.x) / scale, y: drag.pan.y + (event.clientY - drag.y) / scale });
      return;
    }
    if (drag?.type === "rect" || drag?.type === "property" || drag?.type === "patio" || drag?.type === "houserect" || drag?.type === "deck") {
      const w = point.x - drag.start.x;
      const h = point.y - drag.start.y;
      setDraft({
        path: `M ${drag.start.x} ${drag.start.y} h ${w} v ${h} h ${-w} Z`,
        fill: drag.type === "property" ? "rgba(234,88,12,0.10)" : "rgba(77,163,255,0.12)",
        caption: `${formatLength(Math.abs(w), unitSystem)} × ${formatLength(Math.abs(h), unitSystem)}`,
      });
      return;
    }
    if (drag?.type === "circle") {
      const r = Math.hypot(point.x - drag.start.x, point.y - drag.start.y);
      setDraft({
        path: `M ${drag.start.x - r} ${drag.start.y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`,
        caption: `Radio ${formatLength(r, unitSystem)}`,
      });
      return;
    }
    if (drag?.type === "line" || drag?.type === "wall" || drag?.type === "dimension" || drag?.type === "measure" || drag?.type === "walk") {
      setDraft({
        path: `M ${drag.start.x} ${drag.start.y} L ${point.x} ${point.y}`,
        label: true,
        length: Math.hypot(point.x - drag.start.x, point.y - drag.start.y),
      });
      return;
    }
    if ((tool === "poly" || tool === "house" || tool === "bed" || tool === "property" || tool === "drainage" || tool === "arc") && draft?.points?.length) {
      const points = draft.points;
      const [first, ...rest] = points;
      setDraft({
        points,
        path: `M ${first.x} ${first.y} ${rest.map((item) => `L ${item.x} ${item.y}`).join(" ")} L ${point.x} ${point.y}`,
        length: Math.hypot(point.x - points[points.length - 1].x, point.y - points[points.length - 1].y),
      });
    }
  };

  const onPointerUp = (event) => {
    const drag = dragRef.current;
    const editing = drag?.type === "move" || drag?.type === "resize" || drag?.type === "opening";
    const point = pointFromEvent(event, drag?.start, { gridOnly: editing });
    dragRef.current = null;
    if (!drag || drag.type === "pan") return;
    if (drag.type === "move" || drag.type === "resize" || drag.type === "opening") {
      if (JSON.stringify(geometryRef.current) !== JSON.stringify(drag.snapshot)) {
        pushHistory(geometryRef.current);
        setDirty(true);
      }
      return;
    }
    if (drag.type === "press") {
      const start = drag.start || point;
      if (drag.tool === "note") {
        addShape({ id: newId("note"), type: "note", layerId: "layer-dims", x: start.x, y: start.y, text: "Nota", label: "Nota" });
        setStatus("Nota colocada · escribe el texto en Propiedades");
        setTool("select");
        setTab("props");
        return;
      }
      if (drag.tool === "arc") {
        addArcPoint(start);
        return;
      }
      if (drag.tool === "stamp") {
        if (!activeProduct) {
          setStatus("Elige un producto en Materiales para colocarlo");
          setTab("materials");
          return;
        }
        addShape(
          withProduct({
            id: newId("block"),
            type: "block",
            layerId: activeProduct.layerId || "layer-plants",
            x: start.x,
            y: start.y,
            r: activeProduct.radiusIn || 18,
          }),
        );
        setStatus(`Colocado: ${activeProduct.name}`);
        return;
      }
      if (drag.tool === "poly" || drag.tool === "house" || drag.tool === "bed" || drag.tool === "property") addDraftPoint(start);
      if (drag.tool === "door" || drag.tool === "window") {
        placeOpening(drag.tool, start);
        return;
      }
      if (drag.tool === "drainage") addDraftPoint(start);
      return;
    }
    if (drag.type === "property") {
      const width = point.x - drag.start.x;
      const height = point.y - drag.start.y;
      if (Math.abs(width) > 6 && Math.abs(height) > 6) {
        const shape = createPropertyRect({
          x: Math.min(drag.start.x, point.x),
          y: Math.min(drag.start.y, point.y),
          width: Math.abs(width),
          height: Math.abs(height),
        });
        if (shape) {
          addShape(shape);
          setActiveLayerId(LAYER_CONSTRAINTS);
          setStatus("Lote rectangular · ajusta los retiros en Propiedades");
          setTool("select");
          setTab("props");
        }
      } else {
        addDraftPoint(drag.start);
      }
      setDraft(null);
      return;
    }
    if (drag.type === "houserect") {
      const width = Math.abs(point.x - drag.start.x);
      const height = Math.abs(point.y - drag.start.y);
      setDraft(null);
      if (width < 48 || height < 48) {
        setStatus("Arrastra para dibujar la huella de la casa (mínimo 4 ft) o usa Medida exacta");
        return;
      }
      const count = listBuildings(geometryRef.current).length;
      const pack = createBuildingPack({
        x: Math.min(drag.start.x, point.x),
        y: Math.min(drag.start.y, point.y),
        widthIn: width,
        heightIn: height,
        name: count ? `Edificio ${count + 1}` : "Casa",
      });
      const building = normalizeBuilding({
        ...pack.building,
        geometrySource: "measurement",
        footprintVerified: false,
        photoTextured: false,
      });
      placeDesign(
        { ...pack, building, siteShapes: [building] },
        `Casa ${formatLength(width, unitSystem)} × ${formatLength(height, unitSystem)} · huella estimada hasta confirmar la medida`,
      );
      setSelectedId(pack.building.id);
      setSelectedOpeningId("");
      setTool("select");
      setTab("props");
      return;
    }
    if (drag.type === "deck") {
      const width = Math.abs(point.x - drag.start.x);
      const height = Math.abs(point.y - drag.start.y);
      setDraft(null);
      if (width < 24 || height < 24) {
        setStatus("Arrastra para dibujar el deck (mínimo 2 ft)");
        return;
      }
      const rect = { x: Math.min(drag.start.x, point.x), y: Math.min(drag.start.y, point.y), width, height };
      const near = suggestAttachment(geometryRef.current, rect);
      const pack = near
        ? createAttachedDeck(geometryRef.current, near)
        : { hardscape: [createDeck({ x: rect.x, y: rect.y, widthIn: width, heightIn: height })] };
      placeDesign(pack, near ? "Deck pegado a la casa · altura, tablas y escalones en Propiedades" : "Deck libre · ánclalo a una pared en Propiedades");
      setSelectedId(pack.hardscape[0].id);
      setTool("select");
      setTab("props");
      return;
    }
    if (drag.type === "patio") {
      const width = Math.abs(point.x - drag.start.x);
      const height = Math.abs(point.y - drag.start.y);
      setDraft(null);
      if (width < 24 || height < 24) {
        setStatus("Arrastra para dibujar el patio (mínimo 2 ft)");
        return;
      }
      const rect = { x: Math.min(drag.start.x, point.x), y: Math.min(drag.start.y, point.y), width, height };
      const fieldProductId =
        activeProduct?.kind === "area" && FIELD_CATEGORIES.has(activeProduct.category) ? activeProduct.id : undefined;
      const near = suggestAttachment(geometryRef.current, rect);
      const pack =
        (near && createAttachedPatio(geometryRef.current, { ...near, fieldProductId })) ||
        createBorderedPatio({
          x: rect.x,
          y: rect.y,
          widthIn: width,
          heightIn: height,
          borderIn: unitSystem === "metric" ? 200 : 8,
          ...(fieldProductId ? { fieldProductId } : {}),
        });
      placeDesign(
        pack,
        `Patio ${formatLength(width, unitSystem)} × ${formatLength(height, unitSystem)}${pack.attach ? " · pegado a la casa" : ""}`,
      );
      setSelectedId(pack.hardscape[0].id);
      setTool("select");
      setTab("props");
      return;
    }
    if (drag.type === "walk") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      setDraft(null);
      const length = Math.max(Math.abs(dx), Math.abs(dy));
      if (length < 36) {
        setStatus("Arrastra para trazar el camino (mínimo 3 ft)");
        return;
      }
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const wide = 48;
      const pack = createWalkway({
        x: horizontal ? Math.min(drag.start.x, point.x) : drag.start.x - wide / 2,
        y: horizontal ? drag.start.y - wide / 2 : Math.min(drag.start.y, point.y),
        lengthIn: horizontal ? length : wide,
        widthIn: horizontal ? wide : length,
      });
      placeDesign(pack, `Camino ${formatLength(length, unitSystem)} × 4 ft`);
      setSelectedId(pack.hardscape[0].id);
      setTool("select");
      setTab("props");
      return;
    }
    if (drag.type === "rect") {
      const width = point.x - drag.start.x;
      const height = point.y - drag.start.y;
      if (Math.abs(width) > 3 && Math.abs(height) > 3) {
        const shape = withProduct(
          {
            id: newId("rect"),
            type: "rect",
            layerId: activeLayerId,
            x: Math.min(drag.start.x, point.x),
            y: Math.min(drag.start.y, point.y),
            width: Math.abs(width),
            height: Math.abs(height),
            label: activeProduct?.kind === "area" ? activeProduct.name : "Rectángulo",
          },
          activeProduct?.kind === "area" ? activeProduct : null,
        );
        commit((prev) => {
          const layerId = shape.layerId || activeLayerId;
          const layer = prev.layers.find((item) => item.id === layerId);
          if (layer?.locked) return prev;
          const withShape = {
            ...prev,
            layers: prev.layers.map((item) => (item.id === layerId ? { ...item, shapes: [...item.shapes, shape] } : item)),
          };
          return withSyncedDimensions(withShape, shape.id);
        });
        setSelectedId(shape.id);
        setTool("select");
        setTab("props");
      }
      setDraft(null);
      return;
    }
    if (drag.type === "circle") {
      const r = Math.hypot(point.x - drag.start.x, point.y - drag.start.y);
      if (r > 3) addShape({ id: newId("circle"), type: "circle", layerId: activeLayerId, cx: drag.start.x, cy: drag.start.y, r, label: "Círculo" });
      setDraft(null);
      return;
    }
    if (drag.type === "line" || drag.type === "wall" || drag.type === "dimension" || drag.type === "measure") {
      if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 3) {
        setDraft(null);
        return;
      }
      addShape(
        withProduct(
          {
            id: newId(drag.type),
            type: drag.type,
            layerId: drag.type === "dimension" ? "layer-dims" : drag.type === "wall" ? "layer-walls" : activeLayerId,
            x1: drag.start.x,
            y1: drag.start.y,
            x2: point.x,
            y2: point.y,
            thickness: drag.type === "wall" ? activeProduct?.thicknessIn || 8 : undefined,
            label:
              drag.type === "dimension"
                ? formatLength(Math.hypot(point.x - drag.start.x, point.y - drag.start.y), unitSystem)
                : drag.type === "wall"
                  ? "Muro"
                  : drag.type === "line"
                    ? "Línea"
                    : drag.type,
            fill: "none",
          },
          drag.type === "dimension" || drag.type === "measure"
            ? null
            : activeProduct?.kind === "linear" || drag.type === "wall"
              ? activeProduct
              : null,
        ),
      );
      setDraft(null);
    }
  };

  const onWheel = (event) => {
    event.preventDefault();
    if (mapRef.current) {
      const z = Number(mapRef.current.getZoom?.() || 20);
      mapRef.current.setZoom(Math.max(17, Math.min(22, z + (event.deltaY > 0 ? -1 : 1))));
      return;
    }
    const view = clientToViewBox(event);
    if (event.shiftKey) {
      setPan((prev) => ({ x: prev.x - (event.deltaY || event.deltaX) / (view.scale || 1), y: prev.y }));
      return;
    }
    const world = rawWorld(event, pan, zoom, unitSystem);
    const unit = worldUnit(unitSystem);
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * (event.deltaY > 0 ? 0.9 : 1.1)));
    setZoom(next);
    setPan({ x: view.x - world.x * next * unit, y: view.y - world.y * next * unit });
  };

  // ───────── keyboard ─────────
  useEffect(() => {
    const onKey = (event) => {
      if (event.target?.closest?.("input, textarea, select")) return;
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        if (draft || dragRef.current) {
          setDraft(null);
          dragRef.current = null;
        } else if (tool !== "select") {
          setTool("select");
        } else {
          setSelectedId("");
        }
      }
      if (event.code === "Space") {
        spaceRef.current = true;
        event.preventDefault();
      }
      if (event.key === "Enter" && draft?.points?.length >= 2) {
        event.preventDefault();
        if (tool === "house" || tool === "bed" || tool === "property" || tool === "poly") {
          if (draft.points.length >= 3) finishDraft(draft.points, tool);
        } else if (tool === "drainage") {
          finishDraft(draft.points, tool);
        }
      }
      if ((event.metaKey || event.ctrlKey) && key === "s") {
        event.preventDefault();
        save();
      }
      if ((event.metaKey || event.ctrlKey) && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
      if ((event.metaKey || event.ctrlKey) && key === "y") {
        event.preventDefault();
        redo();
      }
      if ((event.metaKey || event.ctrlKey) && key === "d") {
        event.preventDefault();
        duplicateSelected();
      }
      if (event.key === "Home" || (key === "f" && !event.ctrlKey && !event.metaKey)) {
        event.preventDefault();
        fitView();
      }
      if (event.key === "Delete" || event.key === "Backspace") deleteSelected();
      if (!event.metaKey && !event.ctrlKey && !event.altKey) {
        const match = ALL_TOOLS.find((item) => item.key.toLowerCase() === key);
        if (match) {
          setTool(match.id);
          setDraft(null);
        }
      }
    };
    const onUp = (event) => {
      if (event.code === "Space") spaceRef.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, [deleteSelected, draft, duplicateSelected, finishDraft, fitView, redo, save, tool, undo]);

  // ───────── export ─────────
  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const fileSlug = () =>
    (title || "plano")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "plano";

  const exportPdf = async () => {
    setExporting(true);
    try {
      const response = await apiFetch("/api/cad/export/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title || "Plano", geometry: persistableGeometry(geometry) }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "No se pudo exportar el PDF");
      }
      const blob = await response.blob();
      downloadBlob(blob, `${fileSlug()}.pdf`);
      setStatus(`PDF exportado (${Math.round(blob.size / 1024)} KB)`);
    } catch (error) {
      setStatus(error.message || "No se pudo exportar el PDF");
    } finally {
      setExporting(false);
    }
  };

  const exportDxf = () => {
    const text = geometryToDxf(geometry);
    downloadBlob(new Blob([text], { type: "application/dxf" }), `${fileSlug()}.dxf`);
    setStatus(`DXF exportado (${Math.max(1, Math.round(text.length / 1024))} KB · líneas y polilíneas)`);
  };

  const exitStudio = () => {
    if (dirty && !window.confirm("Hay cambios sin guardar. ¿Salir del estudio?")) return;
    router.push("/dashboard");
  };

  const setUnitSystem = (next) => {
    const empty = createEmptyGeometry({ unitSystem: next });
    setGeometry(empty);
    resetHistory(empty);
    requestAnimationFrame(() => applyFit(next === "metric" ? { x: -600, y: -600, widthIn: 12000, heightIn: 8500 } : DEFAULT_VIEW, next, 16));
  };

  const quick = (type, extra = {}) => runAssist([{ type, ...extra }]);

  // ───────── house / outdoor handlers (HousePanel) ─────────
  const outdoor = {
    placeHouse: (spec) => {
      const applied = applyCadActions(geometryRef.current, [
        {
          type: "draw_house",
          widthFt: spec.widthIn / 12,
          depthFt: spec.depthIn / 12,
          buildingType: spec.buildingType,
          stories: spec.stories,
          roofType: spec.roofType,
          doorSide: spec.backDoor ? "back" : undefined,
        },
      ]);
      if (!applied.changed) return;
      commit(() => applied.geometry);
      const built = listBuildings(applied.geometry);
      const last = built[built.length - 1];
      setSelectedId(last?.id || "");
      setSelectedOpeningId("");
      setViewMode("plan");
      requestAnimationFrame(() => fitView(applied.geometry));
      setStatus(`${last?.label || "Casa"} ${Math.round(spec.widthIn / 12)}×${Math.round(spec.depthIn / 12)} ft colocada`);
    },
    updateBuilding: (patch) => {
      if (!selected || selected.kind !== "building") return;
      commit((prev) =>
        resyncBuildingAttachments(
          updateShapeById(prev, selected.id, (shape) => normalizeBuilding({ ...shape, ...patch })),
          selected.id,
        ),
      );
    },
    addOpening: (spec) => {
      if (!selected || selected.kind !== "building") return;
      const out = addBuildingOpening(selected, spec);
      if (!out.opening) {
        setStatus("No cabe esa abertura en esa pared");
        return;
      }
      commit((prev) => resyncBuildingAttachments(updateShapeById(prev, selected.id, () => out.building), selected.id));
      setSelectedOpeningId(out.opening.id);
    },
    updateOpening: (openingId, patch) => {
      if (!selected || selected.kind !== "building") return;
      commit((prev) =>
        resyncBuildingAttachments(
          updateShapeById(prev, selected.id, (shape) => updateBuildingOpening(shape, openingId, patch)),
          selected.id,
        ),
      );
    },
    removeOpening: (openingId) => {
      if (!selected || selected.kind !== "building") return;
      commit((prev) =>
        resyncBuildingAttachments(
          updateShapeById(prev, selected.id, (shape) => removeBuildingOpening(shape, openingId)),
          selected.id,
        ),
      );
      setSelectedOpeningId("");
    },
    selectOpening: (id) => setSelectedOpeningId(id),
    addAttached: (spec) => {
      const geo = geometryRef.current;
      const k = unitSystem === "metric" ? 25.4 : 1;
      const base = { buildingId: spec.buildingId, openingId: spec.openingId, wall: spec.wall };
      const fieldProductId =
        activeProduct?.kind === "area" && FIELD_CATEGORIES.has(activeProduct.category) ? activeProduct.id : undefined;
      let pack = null;
      if (spec.kind === "walk") {
        pack = createAttachedWalk(geo, {
          ...base,
          widthIn: Math.max(36, spec.widthFt * 12) * k,
          lengthIn: spec.lengthFt > 0 ? spec.lengthFt * 12 * k : 0,
        });
      } else {
        const sizes = { span: spec.widthFt * 12 * k, depth: spec.depthFt * 12 * k };
        if (spec.kind === "deck") pack = createAttachedDeck(geo, { ...base, ...sizes });
        else if (spec.kind === "bed") pack = createAttachedBed(geo, { ...base, ...sizes });
        else pack = createAttachedPatio(geo, { ...base, ...sizes, fieldProductId });
      }
      if (!pack) {
        setStatus("No se pudo anclar ahí");
        return;
      }
      commit((prev) => mergePackInto(prev, pack));
      const first = pack.hardscape?.[0] || pack.plants?.[0];
      if (first) setSelectedId(first.id);
      setStatus({ deck: "Deck", bed: "Jardín", walk: "Camino", patio: "Patio" }[spec.kind] + " pegado a la casa");
    },
    updateOutdoor: (patch) => {
      if (!selected) return;
      commit((prev) =>
        updateShapeById(prev, selected.id, (shape) => normalizeOutdoorShape({ ...shape, ...patch })),
      );
    },
    attachTo: (spec) => {
      if (!selected) return;
      commit((prev) => attachElementTo(prev, selected.id, spec));
      setStatus("Anclado a la casa");
    },
    detach: () => {
      if (!selected) return;
      commit((prev) => detachElement(prev, selected.id));
      setStatus("Soltado de la casa");
    },
  };

  const handles = useMemo(() => shapeHandles(selected), [selected]);
  const hint = toolMeta(tool).hint;
  const draftCount = draft?.points?.length || 0;
  const selectedGroupId = hardscapeGroupIdOf(selected);
  const clientLabel = clients.find((item) => item.id === clientId)?.label || "";
  const canApplyEstimate = Boolean(activeId) || assemblyLines.length > 0 || liveTakeoffs.length > 0;

  if (!mounted) return null;

  const studio = (
    <div className={styles.studio} data-testid="cad-workspace" data-mode="studio" data-panel={panelOpen ? "open" : "closed"}>
      <TopBar
        title={title}
        onTitle={(value) => {
          setTitle(value);
        }}
        onTitleCommit={commitTitle}
        dirty={dirty}
        saving={saving}
        hasId={Boolean(activeId)}
        clientLabel={clientLabel}
        drawings={drawings}
        activeId={activeId}
        canUndo={canUndo}
        canRedo={canRedo}
        viewMode={viewMode}
        canShow3d={canShow3d}
        exporting={exporting}
        applyingEstimate={applyingEstimate}
        canApplyEstimate={canApplyEstimate}
        panelOpen={panelOpen}
        siteOpen={siteOpen}
        streetOpen={streetOpen}
        canStreetView={Boolean(geometry?.site?.lat && geometry?.site?.lng)}
        onExit={exitStudio}
        onNew={newDesign}
        onOpen={openDrawing}
        onSave={save}
        onUndo={undo}
        onRedo={redo}
        onView={(mode) => {
          setViewMode(mode);
          setStatus(
            mode === "iso"
              ? "Casa real en 3D. Rueda para acercar, doble clic para ir a un punto."
              : "Vista 2D",
          );
        }}
        onExportPdf={exportPdf}
        onExportDxf={exportDxf}
        onApplyEstimate={applyEstimate}
        onTogglePanel={() => setPanelOpen((value) => !value)}
        onToggleStreet={() => {
          if (!(geometry?.site?.lat && geometry?.site?.lng)) {
            setStatus("Importa un sitio (Google Earth) para abrir Street View");
            setSiteOpen(true);
            return;
          }
          setStreetOpen((value) => !value);
        }}
        onToggleSite={() => setSiteOpen((value) => !value)}
        onProjectTab={() => {
          setPanelOpen(true);
          setTab("project");
        }}
      />

      <ToolPalette
        tool={tool}
        onTool={(id) => {
          setTool(id);
          setDraft(null);
          if (id === "stamp") {
            setPanelOpen(true);
            setTab("materials");
            if (!["trees", "shrubs", "perennials", "groundcover", "lighting", "features"].includes(productCategory)) setProductCategory("trees");
          }
        }}
      />

      <main className={styles.canvas}>
        <CadStage
          geometry={geometry}
          pan={pan}
          zoom={zoom}
          draft={draft}
          cursor={cursor}
          snap={snap}
          tool={tool}
          selectedId={selectedId}
          selectedOpeningId={selectedOpeningId}
          handles={handles}
          viewMode={viewMode}
          mapRef={mapRef}
          onMapSync={(next) => {
            if (!next?.pan || !(next.zoom > 0)) return;
            setPan((prev) => (Math.abs(prev.x - next.pan.x) < 0.4 && Math.abs(prev.y - next.pan.y) < 0.4 ? prev : next.pan));
            setZoom((value) => (Math.abs(value - next.zoom) < 0.0002 ? value : next.zoom));
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onWheel={onWheel}
        />
        <div className={styles.viewBadge}>{viewMode === "iso" ? "Vista 3D" : "Plano 2D"}</div>
        {viewMode !== "iso" ? (
          <div className={styles.canvasHint} data-testid="cad-hint">
            <b>{toolMeta(tool).label}:</b> {draftCount ? `${draftCount} punto(s) · Enter o doble clic para cerrar · Esc cancela` : hint}
          </div>
        ) : null}
        {setbackWarnings.length ? <div className={styles.warnBanner}>Hardscape cruza el retiro del lote</div> : null}
        {siteOpen ? (
          <SiteImportPanel
            site={geometry.site}
            reference={geometry.reference}
            onLoad={loadSite}
            onClearSite={clearSite}
            onClearReference={clearReference}
            onReferenceFile={onReferenceFile}
            onReferenceWidth={(widthIn) => commit((prev) => setReferenceWidth(prev, widthIn))}
            onTraceFootprint={traceFootprint}
            onTraceManual={startManualTrace}
            onTraceHouseEasy={() => traceHouseEasy()}
            onStreetView={() => setStreetOpen(true)}
            onClose={() => setSiteOpen(false)}
          />
        ) : null}
        {streetOpen ? (
          <StreetViewPanel site={geometry.site} onApplyColor={applyHouseColor} onClose={() => setStreetOpen(false)} />
        ) : null}
        <div className={styles.zoomCluster}>
          <button type="button" className={styles.btn} data-size="icon" aria-label="Acercar" title="Acercar" onClick={() => zoomBy(1.25)}>
            <Icon name="plus" />
          </button>
          <button type="button" className={styles.btn} data-size="icon" aria-label="Alejar" title="Alejar" onClick={() => zoomBy(0.8)}>
            <Icon name="minus" />
          </button>
          <button type="button" className={styles.btn} data-size="icon" aria-label="Encuadrar" title="Encuadrar el diseño (F)" onClick={() => fitView()}>
            <Icon name="fit" />
          </button>
        </div>
      </main>

      <RightPanel tab={tab} onTab={setTab}>
        {tab === "props" ? (
          <PropertiesTab
            geometry={geometry}
            selected={selected}
            unitSystem={unitSystem}
            onApplySize={applySize}
            onRotate={rotateSelected}
            onNoteText={setNoteText}
            onApplySetbacks={applySetbacks}
            onApplyDrainageGrade={applyDrainageGrade}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
            onApplyProduct={applyProductToSelected}
            activeProductName={activeProduct && selected && selected.type !== "note" ? activeProduct.series || activeProduct.name : ""}
            onVertex={moveVertex}
            onEdgeLength={setEdgeLength}
            onConnectWalk={connectWalkToSelected}
            onQuick={quick}
            outdoor={outdoor}
            selectedOpeningId={selectedOpeningId}
            onNorth={rotateNorth}
            setbackWarningCount={setbackWarnings.length}
          />
        ) : null}
        {tab === "materials" ? (
          <MaterialsTab
            products={products}
            category={productCategory}
            onCategory={setProductCategory}
            query={productQuery}
            onQuery={setProductQuery}
            activeProductId={activeProductId}
            onPick={pickProduct}
            selectedLabel={selected ? selected.label || selected.type : ""}
            onApplyToSelected={applyProductToSelected}
            house={{
              building: selected && selected.kind === "building" ? selected : null,
              opening: selected && selected.kind === "building" ? findOpening(selected, selectedOpeningId) : null,
              buildings: listBuildings(geometry),
              geometry,
              h: outdoor,
              unitSystem,
              onSelectBuilding: (id) => {
                setSelectedId(id);
                setSelectedOpeningId("");
              },
            }}
          />
        ) : null}
        {tab === "layers" ? (
          <LayersTab geometry={geometry} activeLayerId={activeLayerId} onActiveLayer={setActiveLayerId} onToggleLayer={toggleLayer} />
        ) : null}
        {tab === "qty" ? (
          <QuantitiesTab
            geometry={geometry}
            totals={totals}
            liveTakeoffs={liveTakeoffs}
            assemblyLines={assemblyLines}
            groupId={selectedGroupId}
            onApplyAssembly={applyAssembly}
            unitSystem={unitSystem}
          />
        ) : null}
        {tab === "project" ? (
          <ProjectTab
            title={title}
            onTitle={setTitle}
            onTitleCommit={commitTitle}
            clients={clients}
            clientId={clientId}
            onClient={changeClient}
            drawings={drawings}
            activeId={activeId}
            onOpen={openDrawing}
            onNew={newDesign}
            estimate={lastEstimate}
            canApplyEstimate={canApplyEstimate}
            applyingEstimate={applyingEstimate}
            onApplyEstimate={applyEstimate}
            hasId={Boolean(activeId)}
            dirty={dirty}
          />
        ) : null}
        <AiDock quote={designQuote} onRun={runAssist} getSnapshot={() => window.__fieldbaseCadSnapshot?.() || {}} />
      </RightPanel>

      <StatusBar
        tool={tool}
        cursor={cursor}
        snapKind={snap?.kind || ""}
        snaps={snaps}
        onSnaps={setSnaps}
        zoom={zoom}
        onZoom={zoomBy}
        onFit={() => fitView()}
        unitSystem={unitSystem}
        onUnitSystem={shapeCount === 0 ? setUnitSystem : undefined}
        message={status}
        viewMode={viewMode}
      />
    </div>
  );

  return createPortal(studio, document.body);
}
