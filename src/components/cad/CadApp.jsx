"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  formatArea,
  formatLength,
  rollupTakeoffs,
  hitTest,
  offsetClosed,
  shapePoints,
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
import {
  CAD_PRODUCT_CATEGORIES,
  CAD_PRODUCTS,
  productSnapshot,
  toolForProduct,
} from "@/lib/cad-product-library";
import {
  createBackyardPatio,
  createConnectedWalkway,
  createFirePitRing,
  createHouseFromCorners,
  createPatioFromWall,
  createWalkway,
  hardscapeGroupIdOf,
  houseCentroid,
  patioAnchor,
  shapeAnchorBox,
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
import CadDesignWizard from "./CadDesignWizard";
import CadInspector from "./CadInspector";
import CadProductPalette from "./CadProductPalette";
import CadSiteImport from "./CadSiteImport";
import CadStage from "./CadStage";
import CadStudioBar from "./CadStudioBar";
import { cadEarthAvailable } from "./CadEarth";
import { applyCadActions } from "@/lib/cad-assist-apply";
import { makeFakeAerialDataUrl } from "@/lib/cad-fake-earth";
import styles from "./cad.module.css";

const TOOLS = [
  { id: "select", label: "Sel", key: "V" },
  { id: "pan", label: "Pan", key: "H" },
  { id: "house", label: "Casa", key: "4" },
  { id: "property", label: "Lote", key: "T" },
  { id: "drainage", label: "Dren", key: "G" },
  { id: "stamp", label: "Sello", key: "B" },
  { id: "rect", label: "Rect", key: "R" },
  { id: "line", label: "Línea", key: "L" },
  { id: "wall", label: "Muro", key: "W" },
  { id: "dimension", label: "Cota", key: "D" },
  { id: "poly", label: "Poli", key: "P" },
  { id: "arc", label: "Arco", key: "A" },
  { id: "note", label: "Nota", key: "N" },
];

const BAR_TOOLS = [
  "select",
  "pan",
  "line",
  "rect",
  "poly",
  "arc",
  "dimension",
  "note",
  "house",
  "property",
  "drainage",
];

const ALL_TOOLS = [
  ...TOOLS,
  { id: "circle", label: "Circle", key: "C" },
  { id: "measure", label: "Measure", key: "M" },
];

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

export default function CadApp() {
  const [drawings, setDrawings] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [geometry, setGeometry] = useState(() => createEmptyGeometry());
  const [tool, setTool] = useState("select");
  const [pan, setPan] = useState({ x: 40, y: 28 });
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [activeLayerId, setActiveLayerId] = useState("layer-hardscape");
  const [draft, setDraft] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [snap, setSnap] = useState(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("Pick a product, then stamp or draw");
  const [products, setProducts] = useState(CAD_PRODUCTS);
  const [productQuery, setProductQuery] = useState("");
  const [productCategory, setProductCategory] = useState("pavers");
  const [activeProductId, setActiveProductId] = useState("cad-unilock-beacon-hill-alpine-grey");
  const [viewMode, setViewMode] = useState("plan");
  const [boardOpen, setBoardOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [applyingEstimate, setApplyingEstimate] = useState(false);
  const mapRef = useRef(null);
  const dragRef = useRef(null);
  const geometryRef = useRef(geometry);
  const pendingAssistRef = useRef([]);
  geometryRef.current = geometry;
  const spaceRef = useRef(false);
  const historyRef = useRef([]);
  const historyIndex = useRef(-1);

  const unitSystem = geometry.unitSystem || "imperial";
  const liveTakeoffs = useMemo(() => rollupTakeoffs(computeTakeoffs(geometry)), [geometry]);
  const assemblyLines = useMemo(() => computeAssemblyTakeoffs(geometry), [geometry]);
  const totals = useMemo(() => summarizeTakeoffs(liveTakeoffs), [liveTakeoffs]);
  const selected = useMemo(
    () => geometry.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === selectedId),
    [geometry, selectedId],
  );
  const hasHouse = useMemo(
    () => geometry.layers.some((layer) => layer.shapes?.some((shape) => shape.label === "Building")),
    [geometry],
  );
  /** 3D orbit is useful for free patio / hardscape without a house footprint. */
  const canShow3d = useMemo(
    () =>
      hasHouse ||
      geometry.layers.some((layer) =>
        layer.shapes?.some(
          (shape) =>
            shape.hardscapeGroupId ||
            shape.layerId === "layer-hardscape" ||
            (shape.type === "poly" && shape.closed) ||
            shape.type === "rect" ||
            shape.type === "wall",
        ),
      ),
    [geometry, hasHouse],
  );
  const hasProperty = useMemo(
    () => geometry.layers.some((layer) => layer.shapes?.some((shape) => isPropertyShape(shape))),
    [geometry],
  );
  const setbackWarnings = useMemo(() => hardscapeOutsideSetback(geometry), [geometry]);
  const coach = useMemo(() => {
    const n = (draft?.points || []).length;
    if (!geometry.site && !boardOpen) {
      return { step: "1 / 3", title: "Dirección", body: "Escribe la dirección de la casa o abre un plano en blanco." };
    }
    if (!geometry.site) {
      return {
        step: "Plano",
        title: "Dibuja a escala",
        body: "Rectángulo, polígono, lote o drenaje. La medida exacta va en el panel. Ctrl + rueda para zoom.",
      };
    }
    if (!hasHouse) {
      return {
        step: "2 / 3",
        title: n ? `Esquina ${n + 1} de 4` : "Clic en las 4 esquinas del techo",
        body: "Un clic por esquina. Arrastra para mover la foto. Ctrl + rueda para zoom.",
      };
    }
    if (!hasProperty) {
      return {
        step: "Sitio",
        title: "Línea de propiedad",
        body: "Herramienta Lote: clic en las esquinas del predio (Enter cierra) o arrastra un rectángulo. Luego ajusta retiros en el panel.",
      };
    }
    if (setbackWarnings.length) {
      return {
        step: "Aviso",
        title: "Hardscape cruza el retiro",
        body: "El patio o hardscape queda fuera de la zona edificable. Muévelo o reduce los retiros — no se borra solo.",
      };
    }
    if (tool === "drainage") {
      return {
        step: "Drenaje",
        title: n ? `Punto ${n + 1}` : "Ruta de drenaje",
        body: "Clics a lo largo de la pendiente. Enter termina. La flecha indica el flujo; el % de pendiente se edita en el panel.",
      };
    }
    if (tool === "property") {
      return {
        step: "Lote",
        title: n ? `Vértice ${n + 1}` : "Límite del predio",
        body: "Clics en las esquinas. Enter cierra el polígono, o arrastra para un lote rectangular.",
      };
    }
    return {
      step: "3 / 3",
      title: "Diseña el patio",
      body: "Patio atrás, fire pit, camino, retiros o drenaje. Dile a la IA qué quieres si hace falta.",
    };
  }, [boardOpen, draft, geometry.site, hasHouse, hasProperty, selected, setbackWarnings.length, tool]);
  const activeProduct = useMemo(
    () => products.find((item) => item.id === activeProductId) || null,
    [products, activeProductId],
  );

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

  const pushHistory = useCallback((next) => {
    const clone = JSON.parse(JSON.stringify(next));
    historyRef.current = historyRef.current.slice(0, historyIndex.current + 1);
    historyRef.current.push(clone);
    if (historyRef.current.length > 80) historyRef.current.shift();
    historyIndex.current = historyRef.current.length - 1;
  }, []);

  const commit = useCallback(
    (updater) => {
      setGeometry((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        pushHistory(next);
        return next;
      });
    },
    [pushHistory],
  );

  const undo = useCallback(() => {
    if (historyIndex.current <= 0) return;
    historyIndex.current -= 1;
    setGeometry(JSON.parse(JSON.stringify(historyRef.current[historyIndex.current])));
    setStatus("Undo");
  }, []);

  const redo = useCallback(() => {
    if (historyIndex.current >= historyRef.current.length - 1) return;
    historyIndex.current += 1;
    setGeometry(JSON.parse(JSON.stringify(historyRef.current[historyIndex.current])));
    setStatus("Redo");
  }, []);

  const loadList = useCallback(async () => {
    const payload = await getJsonOrThrow(await apiFetch("/api/cad/drawings"), "Unable to load drawings");
    setDrawings(payload?.data || []);
  }, []);

  useEffect(() => {
    loadList().catch((error) => setStatus(error.message));
    pushHistory(createEmptyGeometry());
    apiFetch("/api/cad/products")
      .then((response) => getJsonOrThrow(response, "Unable to load products"))
      .then((payload) => {
        if (Array.isArray(payload?.data?.products)) setProducts(payload.data.products);
      })
      .catch((error) => setStatus(error.message));
  }, [loadList, pushHistory]);

  const pointFromEvent = useCallback(
    (event, orthoFrom = null, { gridOnly = false } = {}) => {
      const raw = rawWorld(event, pan, zoom, unitSystem);
      const origin = orthoFrom || dragRef.current?.start || null;
      const grid = unitSystem === "metric" ? 100 : GRID_INCHES;
      const snapped = gridOnly
        ? { x: snapToGrid(raw.x, grid), y: snapToGrid(raw.y, grid), kind: "grid" }
        : snapWorld(raw, geometry, {
            unitSystem,
            orthoFrom: event.shiftKey ? origin : null,
            polarFrom: event.altKey ? origin : null,
          });
      setCursor({ x: snapped.x, y: snapped.y });
      setSnap(snapped);
      return snapped;
    },
    [geometry, pan, unitSystem, zoom],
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

  const openDrawing = useCallback(async (id) => {
    try {
      const payload = await getJsonOrThrow(
        await apiFetch(`/api/cad/drawings/${id}`),
        "Unable to open drawing",
      );
      const drawing = payload.data;
      const next = normalizeGeometry(drawing.revision?.geometry || createEmptyGeometry());
      setActiveId(drawing.id);
      setGeometry(next);
      pushHistory(next);
      setSelectedId("");
      setBoardOpen(true);
      setStatus(drawing.title);
      if (next.site?.lat) {
        apiFetch(`/api/cad/site/photo?lat=${next.site.lat}&lng=${next.site.lng}`)
          .then((response) => (response.ok ? response.blob() : null))
          .then((blob) => {
            if (!blob || blob.size < 4000) return;
            const imageUrl = URL.createObjectURL(blob);
            setGeometry((prev) => ({ ...prev, site: { ...prev.site, imageUrl } }));
            applyFit({ ...next.site, imageUrl });
          })
          .catch(() => {});
      }
    } catch (error) {
      setStatus(error.message || "Unable to open drawing");
    }
  }, [pushHistory]);

  const createDrawing = useCallback(
    async (templateKey = "patio_12x12") => {
      const payload = await getJsonOrThrow(
        await apiFetch("/api/cad/drawings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: templateKey === "patio_12x12" ? "Patio 12×12" : "Site plan",
            templateKey,
            unitSystem: "imperial",
          }),
        }),
        "Unable to create drawing",
      );
      await loadList();
      const drawing = payload.data;
      const next = normalizeGeometry(
        drawing.revision?.geometry || createEmptyGeometry({ templateKey }),
      );
      setActiveId(drawing.id);
      setGeometry(next);
      setBoardOpen(true);
      pushHistory(next);
      setStatus("Plan listo");
    },
    [loadList, pushHistory],
  );

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const safeGeometry = persistableGeometry(geometry);
      if (!activeId) {
        const payload = await getJsonOrThrow(
          await apiFetch("/api/cad/drawings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: "Plano",
              unitSystem: safeGeometry.unitSystem || "imperial",
              geometry: safeGeometry,
            }),
          }),
          "No se pudo guardar",
        );
        setActiveId(payload.data.id);
        setBoardOpen(true);
        await loadList();
        setStatus("Guardado");
        return payload.data.id;
      }
      await getJsonOrThrow(
        await apiFetch(`/api/cad/drawings/${activeId}/revisions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ geometry: safeGeometry }),
        }),
        "Unable to save drawing",
      );
      await loadList();
      setStatus("Guardado");
      return activeId;
    } catch (error) {
      setStatus(error.message || "No se pudo guardar");
      return null;
    } finally {
      setSaving(false);
    }
  }, [activeId, geometry, loadList]);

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
            clientName: drawings.find((item) => item.id === drawingId)?.title || "CAD takeoff",
          }),
        }),
        "No se pudo aplicar al estimado",
      );
      const estimateNumber = payload?.data?.estimate?.estimateNumber || "";
      setStatus(
        estimateNumber
          ? `Takeoff aplicado a ${estimateNumber} (precios en 0 — edítalos en Estimados)`
          : "Takeoff aplicado al estimado",
      );
      await loadList();
    } catch (error) {
      setStatus(error.message || "No se pudo aplicar al estimado");
    } finally {
      setApplyingEstimate(false);
    }
  }, [activeId, drawings, loadList, save]);

  const toggleLayer = (layerId, key = "visible") => {
    commit((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) =>
        layer.id === layerId ? { ...layer, [key]: !layer[key] } : layer,
      ),
    }));
  };

  const rotateNorth = () => {
    commit((prev) => ({ ...prev, northDeg: (Number(prev.northDeg || 0) + 90) % 360 }));
  };

  const placeDesign = useCallback(
    (pack) => {
      commit((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id === "layer-hardscape") {
            return { ...layer, shapes: [...layer.shapes, ...(pack.hardscape || [])] };
          }
          if (layer.id === "layer-dims") {
            return { ...layer, shapes: [...layer.shapes, ...(pack.dimensions || [])] };
          }
          if (layer.id === "layer-site") {
            return { ...layer, shapes: [...layer.shapes, ...(pack.features || []), ...(pack.siteShapes || [])] };
          }
          if (layer.id === "layer-walls") {
            return { ...layer, shapes: [...layer.shapes, ...(pack.walls || [])] };
          }
          return layer;
        }),
      }));
      setStatus(pack.walls?.length ? "House locked to satellite" : "Hardscape placed");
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
      setStatus("Línea de propiedad · ajusta retiros en el panel");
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
      setStatus(`Drenaje ${shape.gradePercent}% · ${formatLength(Math.hypot(
        points[points.length - 1].x - points[0].x,
        points[points.length - 1].y - points[0].y,
      ), unitSystem)}`);
    },
    [addShape, unitSystem],
  );

  const finishHouse = useCallback(
    (points) => {
      if (!points || points.length < 3) return;
      const pack = createHouseFromCorners(points);
      placeDesign(pack);
      setDraft(null);
      setTool("select");
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      if (!geometry.site?.lat) {
        const fitted = fitWorldToView({
          x: Math.min(...xs) - 120,
          y: Math.min(...ys) - 120,
          widthIn: Math.max(...xs) - Math.min(...xs) + 240,
          heightIn: Math.max(...ys) - Math.min(...ys) + 240,
          unitSystem,
        });
        setZoom(fitted.zoom);
        setPan(fitted.pan);
      }
    },
    [geometry.site?.lat, placeDesign, unitSystem],
  );

  const patioOffWall = useCallback(() => {
    if (selected?.type !== "wall") return;
    placeDesign(
      createPatioFromWall({
        wall: selected,
        depthIn: 144,
        inwardPoint: houseCentroid(geometry) || { x: selected.x1, y: selected.y1 },
        fieldProductId: activeProduct?.kind === "area" ? activeProduct.id : undefined,
      }),
    );
    setStatus("Patio hugging the house");
  }, [activeProduct, geometry, placeDesign, selected]);

  const patioBack = useCallback(() => {
    placeDesign(
      createBackyardPatio(geometry, {
        depthIn: 168,
        fieldProductId: activeProduct?.kind === "area" ? activeProduct.id : undefined,
      }),
    );
    setStatus("Patio behind the house");
  }, [activeProduct, geometry, placeDesign]);

  const addFire = useCallback(() => {
    const at = patioAnchor(geometry) || { x: 180, y: 180 };
    placeDesign(createFirePitRing({ cx: at.x, cy: at.y }));
    setStatus("Fire pit placed");
  }, [geometry, placeDesign]);

  const addWalk = useCallback(() => {
    const shapes = geometry.layers.flatMap((layer) => layer.shapes || []);
    const patio = (selected?.type === "rect" || (selected?.type === "poly" && selected.closed) ? selected : null)
      || shapes.find((shape) => shape.hardscapeRole === "field")
      || shapes.find((shape) => shape.type === "rect" && shape.layerId === "layer-hardscape")
      || shapes.find((shape) => shape.type === "poly" && shape.closed);
    if (patio) {
      placeDesign(createConnectedWalkway(patio, { lengthIn: 144, widthIn: 48, geometry }));
      const box = shapeAnchorBox(patio, geometry);
      setStatus(`Camino conectado al patio (${Math.round(box.width / 12)} ft)`);
      return;
    }
    const house = houseCentroid(geometry) || { x: 48, y: 48 };
    placeDesign(
      createWalkway({
        x: house.x - 24,
        y: house.y + 48,
        lengthIn: 216,
        widthIn: 48,
      }),
    );
    setStatus("Camino colocado");
  }, [geometry, placeDesign, selected]);

  const addTrees = useCallback(() => {
    const at = patioAnchor(geometry) || houseCentroid(geometry) || { x: 96, y: 96 };
    [-48, 0, 48].forEach((dx, index) => {
      addShape({
        id: `tree-${Date.now()}-${index}`,
        type: "block",
        layerId: "layer-plants",
        x: at.x + dx,
        y: at.y + 72,
        r: 22,
        symbol: "tree",
        label: "Tree",
        stroke: "#16a34a",
      });
    });
    setStatus("Trees planted");
  }, [addShape, geometry]);

  const applyFit = useCallback((box, unit = unitSystem) => {
    const host = typeof document !== "undefined" ? document.querySelector('[data-testid="cad-stage"]')?.parentElement : null;
    const fitted = fitWorldToView({
      ...box,
      unitSystem: unit,
      pad: box?.lat ? 0 : 12,
      viewW: host?.clientWidth,
      viewH: host?.clientHeight,
    });
    setZoom(fitted.zoom);
    setPan(fitted.pan);
  }, [unitSystem]);

  const onMapSync = useCallback((next) => {
    if (!next?.pan || !(next.zoom > 0)) return;
    setPan((prev) =>
      Math.abs(prev.x - next.pan.x) < 0.4 && Math.abs(prev.y - next.pan.y) < 0.4 ? prev : next.pan,
    );
    setZoom((value) => (Math.abs(value - next.zoom) < 0.0002 ? value : next.zoom));
  }, []);

  const fitView = useCallback(() => {
    const map = mapRef.current;
    const site = geometry.site;
    if (map && site?.lat) {
      map.setCenter({ lat: Number(site.lat), lng: Number(site.lng) });
      map.setZoom(20);
      setStatus("Centered on the house");
      return;
    }
    if (site?.widthIn) {
      applyFit(site);
      setStatus("Centered on the site");
      return;
    }
    applyFit({ x: 0, y: 0, widthIn: 240, heightIn: 240 });
    setStatus("Centered");
  }, [applyFit, geometry.site]);

  const loadSite = useCallback(
    (site) => {
      if (geometry.site?.imageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(geometry.site.imageUrl);
      }
      commit((prev) => ({ ...prev, site }));
      if (!cadEarthAvailable()) applyFit(site);
      setTool("house");
      setDraft(null);
      setStatus(`${site.address || "Site"} · click 4 corners of the house, or dile a la IA “dibuja la casa”`);
    },
    [applyFit, commit, geometry.site],
  );

  const runAssist = useCallback(
    (actions = []) => {
      if (!Array.isArray(actions) || !actions.length) return;
      const load = actions.find((action) => action.type === "load_site" && action.query);
      if (load) {
        pendingAssistRef.current = actions.filter((action) => action.type !== "load_site");
        (async () => {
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
              const kind = String(photo.headers.get("content-type") || "");
              if (photo.ok && kind.startsWith("image/")) {
                const blob = await photo.blob();
                if (blob && blob.size >= 4000) imageUrl = URL.createObjectURL(blob);
              }
            } catch {
              imageUrl = "";
            }
            loadSite({ ...site, imageUrl: imageUrl || makeFakeAerialDataUrl() });
          } catch (error) {
            pendingAssistRef.current = [];
            setStatus(error.message || "No pude cargar esa casa");
          }
        })();
        return;
      }

      const applied = applyCadActions(geometryRef.current, actions, {
        fieldProductId: activeProduct?.kind === "area" ? activeProduct.id : undefined,
      });
      if (applied.changed) {
        commit(() => applied.geometry);
        setTool("select");
        setDraft(null);
        setStatus(applied.notes.includes("house") ? "House locked to satellite" : "IA dibujó el diseño");
      }
      for (const effect of applied.effects) {
        if (effect.type === "undo") undo();
        if (effect.type === "fit") fitView();
        if (effect.type === "zoom_in" || effect.type === "zoom_out") {
          if (mapRef.current) {
            const z = Number(mapRef.current.getZoom?.() || 20);
            mapRef.current.setZoom(Math.max(17, Math.min(22, z + (effect.type === "zoom_in" ? 1 : -1))));
          } else {
            setZoom((value) =>
              Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value * (effect.type === "zoom_in" ? 1.25 : 0.8))),
            );
          }
        }
      }
    },
    [activeProduct, commit, fitView, loadSite, undo],
  );

  useEffect(() => {
    const onAssist = (event) => {
      const actions = event.detail?.actions || event.detail;
      if (Array.isArray(actions) && actions.length) runAssist(actions);
    };
    window.addEventListener("fieldbase:cad-assist", onAssist);
    return () => window.removeEventListener("fieldbase:cad-assist", onAssist);
  }, [runAssist]);

  useEffect(() => {
    if (!geometry.site || !pendingAssistRef.current.length) return;
    const rest = pendingAssistRef.current;
    pendingAssistRef.current = [];
    runAssist(rest);
  }, [geometry.site, runAssist]);

  useEffect(() => {
    window.__fieldbaseCadSnapshot = () => ({
      hasSite: Boolean(geometry.site),
      hasHouse,
      address: geometry.site?.address || "",
      patio: geometry.layers.some((layer) =>
        layer.shapes?.some((shape) => /patio/i.test(String(shape.label || ""))),
      ),
    });
    return () => {
      if (window.__fieldbaseCadSnapshot) delete window.__fieldbaseCadSnapshot;
    };
  }, [geometry, hasHouse]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    commit((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => ({
        ...layer,
        shapes: layer.shapes.filter((shape) => shape.id !== selectedId),
      })),
    }));
    setSelectedId("");
    setStatus("Deleted");
  }, [commit, selectedId]);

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
    addShape(copy);
    setStatus("Duplicated");
  }, [addShape, selected]);

  const pickProduct = useCallback((item) => {
    setActiveProductId(item.id);
    setActiveLayerId(item.layerId || "layer-hardscape");
    setTool(toolForProduct(item));
    setStatus(`${item.name} · ${toolForProduct(item)}`);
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
    setStatus(`Applied ${activeProduct.name}`);
  }, [activeProduct, commit, selected]);

  const offsetSelected = useCallback(() => {
    if (!selected) return;
    const verts = shapePoints(selected);
    if (verts.length < 3) return;
    const points = offsetClosed(verts, unitSystem === "metric" ? 100 : 6);
    addShape({
      id: newId("poly"),
      type: "poly",
      layerId: activeLayerId,
      points,
      closed: true,
      label: `${selected.label || "Offset"} +6 in`,
      fill: "rgba(251,191,36,0.12)",
      stroke: "#fbbf24",
    });
    setStatus("Offset 6 in");
  }, [activeLayerId, addShape, selected, unitSystem]);

  const addHousePoint = (point) => {
    const points = [...(draft?.points || []), point];
    const [first, ...rest] = points;
    if (tool === "house" && points.length >= 4) {
      finishHouse(points);
      return;
    }
    const closeHint = (tool === "house" || tool === "property") && points.length >= 3;
    setDraft({
      points,
      path: `M ${first.x} ${first.y} ${rest.map((item) => `L ${item.x} ${item.y}`).join(" ")}${closeHint ? " Z" : ""}`,
    });
  };

  const addDrainagePoint = (point) => {
    const points = [...(draft?.points || []), point];
    const [first, ...rest] = points;
    setDraft({
      points,
      path: `M ${first.x} ${first.y} ${rest.map((item) => `L ${item.x} ${item.y}`).join(" ")}`,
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
      addShape({
        id: newId("arc"),
        type: "arc",
        layerId: activeLayerId,
        ...arc,
        label: "Arco",
        fill: "none",
        stroke: "#38bdf8",
      });
      setStatus("Arco");
      return;
    }
    const [first, ...rest] = points;
    setDraft({
      points,
      path: `M ${first.x} ${first.y} ${rest.map((item) => `L ${item.x} ${item.y}`).join(" ")}`,
    });
  };

  const onPointerDown = (event) => {
    const view = clientToViewBox(event);
    const raw = rawWorld(event, pan, zoom, unitSystem);
    const point = pointFromEvent(event, null, { gridOnly: tool === "select" });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const panNow = tool === "pan" || event.button === 1 || event.button === 2 || spaceRef.current;
    if (panNow) {
      event.preventDefault();
      dragRef.current = { type: "pan", x: event.clientX, y: event.clientY, pan, scale: view.scale };
      return;
    }
    if (tool === "property" && draft?.points?.length) {
      dragRef.current = {
        type: "press",
        tool,
        start: point,
        x: event.clientX,
        y: event.clientY,
        pan,
        scale: view.scale,
      };
      return;
    }
    if (tool === "drainage") {
      dragRef.current = {
        type: "press",
        tool,
        start: point,
        x: event.clientX,
        y: event.clientY,
        pan,
        scale: view.scale,
      };
      return;
    }
    if (
      tool === "rect" ||
      tool === "property" ||
      tool === "circle" ||
      tool === "line" ||
      tool === "wall" ||
      tool === "dimension" ||
      tool === "measure"
    ) {
      dragRef.current = { type: tool, start: point, x: event.clientX, y: event.clientY, pan, scale: view.scale };
      setDraft({ path: `M ${point.x} ${point.y}` });
      return;
    }
    if (tool === "select") {
      const slop = Math.max(unitSystem === "metric" ? 40 : 6, handleSizeIn(zoom, unitSystem));
      const handle = hitHandle(shapeHandles(selected), raw, slop);
      if (handle && selected) {
        dragRef.current = {
          type: "resize",
          handle,
          id: selected.id,
          snapshot: JSON.parse(JSON.stringify(geometry)),
        };
        return;
      }
      const hit = hitTest(geometry, raw, slop);
      setSelectedId(hit?.id || "");
      if (hit) {
        setActiveLayerId(hit.layerId || activeLayerId);
        dragRef.current = {
          type: "move",
          id: hit.id,
          start: point,
          snapshot: JSON.parse(JSON.stringify(geometry)),
        };
      }
      return;
    }
    dragRef.current = {
      type: "press",
      tool,
      start: point,
      x: event.clientX,
      y: event.clientY,
      pan,
      scale: view.scale,
    };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    const editing = drag?.type === "move" || drag?.type === "resize";
    const point = pointFromEvent(event, drag?.start, { gridOnly: editing });
    if (drag?.type === "move") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      setGeometry(translateShapeById(drag.snapshot, drag.id, dx, dy));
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
      setPan({
        x: drag.pan.x + (event.clientX - drag.x) / scale,
        y: drag.pan.y + (event.clientY - drag.y) / scale,
      });
      return;
    }
    if (drag?.type === "rect" || drag?.type === "property") {
      setDraft({
        path: `M ${drag.start.x} ${drag.start.y} h ${point.x - drag.start.x} v ${point.y - drag.start.y} h ${drag.start.x - point.x} Z`,
        fill: drag.type === "property" ? "rgba(234,88,12,0.08)" : "rgba(251,191,36,0.08)",
      });
      return;
    }
    if (drag?.type === "circle") {
      const r = Math.hypot(point.x - drag.start.x, point.y - drag.start.y);
      setDraft({
        path: `M ${drag.start.x - r} ${drag.start.y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`,
      });
      return;
    }
    if (drag?.type === "line" || drag?.type === "wall" || drag?.type === "dimension" || drag?.type === "measure") {
      setDraft({
        path: `M ${drag.start.x} ${drag.start.y} L ${point.x} ${point.y}`,
        label: true,
        length: Math.hypot(point.x - drag.start.x, point.y - drag.start.y),
      });
      return;
    }
    if ((tool === "poly" || tool === "house" || tool === "property" || tool === "drainage" || tool === "arc") && draft?.points?.length) {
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
    const editing = drag?.type === "move" || drag?.type === "resize";
    const point = pointFromEvent(event, drag?.start, { gridOnly: editing });
    dragRef.current = null;
    if (!drag || drag.type === "pan") return;
    if (drag.type === "move" || drag.type === "resize") {
      if (JSON.stringify(geometryRef.current) !== JSON.stringify(drag.snapshot)) {
        pushHistory(geometryRef.current);
      }
      return;
    }
    if (drag.type === "press") {
      const start = drag.start || point;
      if (drag.tool === "note") {
        addShape({
          id: newId("note"),
          type: "note",
          layerId: "layer-dims",
          x: start.x,
          y: start.y,
          text: "Nota",
          label: "Nota",
        });
        setStatus("Nota");
        return;
      }
      if (drag.tool === "arc") {
        addArcPoint(start);
        return;
      }
      if (drag.tool === "stamp" && activeProduct) {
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
        setStatus(`Stamped ${activeProduct.name}`);
        return;
      }
      if (drag.tool === "poly" || drag.tool === "house" || drag.tool === "property") addHousePoint(start);
      if (drag.tool === "drainage") addDrainagePoint(start);
      return;
    }
    if (drag?.type === "property") {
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
          setStatus("Lote rectangular · ajusta retiros en el panel");
          setTool("select");
        }
      } else {
        addHousePoint(drag.start);
      }
      setDraft(null);
      return;
    }
    if (drag?.type === "rect") {
      const width = point.x - drag.start.x;
      const height = point.y - drag.start.y;
      if (Math.abs(width) > 3 && Math.abs(height) > 3) {
        const shape = withProduct({
          id: newId("rect"),
          type: "rect",
          layerId: activeLayerId,
          x: Math.min(drag.start.x, point.x),
          y: Math.min(drag.start.y, point.y),
          width: Math.abs(width),
          height: Math.abs(height),
          label: activeProduct?.kind === "area" ? activeProduct.name : "Patio",
        }, activeProduct?.kind === "area" ? activeProduct : null);
        commit((prev) => {
          const layerId = shape.layerId || activeLayerId;
          const layer = prev.layers.find((item) => item.id === layerId);
          if (layer?.locked) return prev;
          const withShape = {
            ...prev,
            layers: prev.layers.map((item) =>
              item.id === layerId ? { ...item, shapes: [...item.shapes, shape] } : item,
            ),
          };
          return withSyncedDimensions(withShape, shape.id);
        });
        setSelectedId(shape.id);
      }
      setDraft(null);
      return;
    }
    if (drag?.type === "circle") {
      const r = Math.hypot(point.x - drag.start.x, point.y - drag.start.y);
      if (r > 3) {
        addShape({
          id: newId("circle"),
          type: "circle",
          layerId: activeLayerId,
          cx: drag.start.x,
          cy: drag.start.y,
          r,
          label: "Circle",
        });
      }
      setDraft(null);
      return;
    }
    if (drag?.type === "line" || drag?.type === "wall" || drag?.type === "dimension" || drag?.type === "measure") {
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
      if (event.ctrlKey || event.metaKey) {
        const z = Number(mapRef.current.getZoom?.() || 20);
        mapRef.current.setZoom(Math.max(17, Math.min(22, z + (event.deltaY > 0 ? -1 : 1))));
        return;
      }
      mapRef.current.panBy(event.deltaX, event.deltaY);
      return;
    }
    const view = clientToViewBox(event);
    if (event.ctrlKey || event.metaKey) {
      const world = rawWorld(event, pan, zoom, unitSystem);
      const unit = worldUnit(unitSystem);
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * (event.deltaY > 0 ? 0.9 : 1.1)));
      setZoom(next);
      setPan({
        x: view.x - world.x * next * unit,
        y: view.y - world.y * next * unit,
      });
      return;
    }
    setPan((prev) => ({
      x: prev.x - event.deltaX / (view.scale || 1),
      y: prev.y - event.deltaY / (view.scale || 1),
    }));
  };

  useEffect(() => {
    const onKey = (event) => {
      if (event.target?.closest?.("input, textarea, select")) return;
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        setDraft(null);
        dragRef.current = null;
      }
      if (event.code === "Space") {
        spaceRef.current = true;
        event.preventDefault();
      }
      if (event.key === "Enter" && draft?.points?.length >= 2) {
        event.preventDefault();
        if (tool === "house" && draft.points.length >= 3) {
          finishHouse(draft.points);
          return;
        }
        if (tool === "property" && draft.points.length >= 3) {
          finishProperty(draft.points);
          return;
        }
        if (tool === "drainage" && draft.points.length >= 2) {
          finishDrainage(draft.points);
          return;
        }
        if (draft.points.length >= 3 && tool === "poly") {
          addShape(
            withProduct({
              id: newId("poly"),
              type: "poly",
              layerId: activeLayerId,
              points: draft.points,
              closed: true,
              label: activeProduct?.name || "Area",
            }, activeProduct?.kind === "area" ? activeProduct : null),
          );
          setDraft(null);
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
      if ((event.metaKey || event.ctrlKey) && key === "d") {
        event.preventDefault();
        duplicateSelected();
      }
      if (event.key === "Home" || key === "f") {
        event.preventDefault();
        fitView();
      }
      if (event.key === "Delete" || event.key === "Backspace") deleteSelected();
      if (!event.metaKey && !event.ctrlKey) {
        const match = ALL_TOOLS.find((item) => item.key.toLowerCase() === key);
        if (match) setTool(match.id);
      }
      if (key === "o") offsetSelected();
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
  }, [activeLayerId, activeProduct, addShape, deleteSelected, draft, duplicateSelected, finishDrainage, finishHouse, finishProperty, fitView, offsetSelected, redo, save, tool, undo, withProduct]);

  const handles = useMemo(() => shapeHandles(selected), [selected]);
  const canWalk = hasHouse || geometry.layers.some((layer) =>
    layer.shapes?.some((shape) => shape.type === "rect" || (shape.type === "poly" && shape.closed)),
  );

  const openBlank = () => {
    setBoardOpen(true);
    setTool("rect");
    const fitted = fitWorldToView({ x: -24, y: -24, widthIn: 720, heightIn: 480, unitSystem });
    setZoom(fitted.zoom);
    setPan(fitted.pan);
    setStatus("Plano en blanco. Cuadrícula en pies y pulgadas.");
  };

  const applySize = (widthIn, heightIn) => {
    if (!selected || !(widthIn > 0) || !(heightIn > 0)) return;
    commit((prev) => applySizeToShape(prev, selected.id, widthIn, heightIn));
    setStatus(
      hardscapeGroupIdOf(selected)
        ? "Medida exterior del patio aplicada (borde soldado regenerado)"
        : "Medida aplicada",
    );
  };

  const rotateSelected = (degrees) => {
    if (!selected) return;
    commit((prev) => updateShapeById(prev, selected.id, (shape) => rotateShape(shape, degrees)));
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
      groupId
        ? withGroupAssemblyProfile(prev, groupId, profilePatch)
        : withAssemblyProfile(prev, profilePatch),
    );
    setStatus(groupId ? "Ensamble del patio actualizado" : "Ensamble actualizado");
  };
  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      const response = await apiFetch("/api/cad/export/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: drawings.find((item) => item.id === activeId)?.title || "Plano",
          geometry: persistableGeometry(geometry),
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "No se pudo exportar el PDF");
      }
      downloadBlob(await response.blob(), "plano.pdf");
      setStatus("PDF listo");
    } catch (error) {
      setStatus(error.message || "No se pudo exportar el PDF");
    } finally {
      setExporting(false);
    }
  };

  const exportDxf = () => {
    downloadBlob(new Blob([geometryToDxf(geometry)], { type: "application/dxf" }), "plano.dxf");
    setStatus("DXF listo");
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
        setBoardOpen(true);
        const fitted = fitWorldToView({ x: 0, y: 0, widthIn, heightIn, unitSystem });
        setZoom(fitted.zoom);
        setPan(fitted.pan);
        setStatus("Referencia cargada. Ajusta el ancho real en pies.");
      };
      image.src = imageUrl;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className={styles.shell}
      data-testid="cad-workspace"
      data-mode={!geometry.site && !boardOpen ? "launch" : "studio"}
    >
      <aside className={styles.rail}>
        <div className={styles.kicker}>FieldBase</div>
        <h1 className={styles.title}>Outdoor design</h1>
        <div className={styles.wizardRow}>
          <button className={styles.ghost} type="button" onClick={() => createDrawing("patio_12x12")}>
            New
          </button>
          <button className={styles.ghost} type="button" onClick={() => createDrawing("")}>
            Blank
          </button>
        </div>
        <CadSiteImport onLoad={loadSite} loadedAddress={geometry.site?.address || ""} />
        <CadDesignWizard
          products={products}
          onPlace={placeDesign}
          onPatioOffWall={patioOffWall}
          canPatioOffWall={selected?.type === "wall"}
        />
        <CadProductPalette
          products={products}
          categories={CAD_PRODUCT_CATEGORIES}
          query={productQuery}
          category={productCategory}
          activeProductId={activeProductId}
          onQuery={setProductQuery}
          onCategory={setProductCategory}
          onPick={pickProduct}
        />
        <div className={styles.chips}>
          {geometry.layers.map((layer) => (
            <button
              key={layer.id}
              type="button"
              className={styles.chip}
              data-active={layer.id === activeLayerId}
              onClick={(event) => {
                if (event.shiftKey) toggleLayer(layer.id, "locked");
                else setActiveLayerId(layer.id);
              }}
              onDoubleClick={() => toggleLayer(layer.id, "visible")}
            >
              <span className={styles.swatch} style={{ background: layer.color }} />
              {layer.visible ? layer.name : `${layer.name} off`}
            </button>
          ))}
        </div>
        <div className={styles.list} data-testid="cad-drawing-list">
          {drawings.slice(0, 8).map((drawing) => (
            <button
              key={drawing.id}
              type="button"
              className={styles.planBtn}
              data-active={drawing.id === activeId}
              onClick={() => openDrawing(drawing.id)}
            >
              {drawing.title}
            </button>
          ))}
        </div>
      </aside>

      <section className={styles.stageWrap}>
        {!geometry.site && !boardOpen ? (
          <div className={styles.launch} data-testid="cad-launch">
            <CadSiteImport onLoad={loadSite} onBlank={openBlank} variant="launch" />
          </div>
        ) : null}
        <div className={styles.toolbar}>
          {TOOLS.filter((item) => BAR_TOOLS.includes(item.id)).map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.tool}
              data-active={tool === item.id}
              data-testid={`cad-tool-${item.id}`}
              title={`${item.label} (${item.key})`}
              onClick={() => setTool(item.id)}
            >
              {item.label}
            </button>
          ))}
          <button className={styles.primary} type="button" data-testid="cad-save" onClick={save} disabled={saving}>
            {saving ? "Saving" : "Save"}
          </button>
          <button className={styles.ghost} type="button" onClick={undo}>Undo</button>
          <button className={styles.ghost} type="button" data-testid="cad-fit" onClick={fitView}>
            Center
          </button>
          {hasHouse ? (
            <button className={styles.ghost} type="button" onClick={rotateNorth}>N</button>
          ) : null}
          {canShow3d ? (
            <button
              className={styles.ghost}
              type="button"
              data-active={viewMode === "iso"}
              data-testid="cad-view-iso"
              onClick={() => setViewMode((mode) => (mode === "iso" ? "plan" : "iso"))}
            >
              {viewMode === "iso" ? "Plano 2D" : "Vista 3D"}
            </button>
          ) : null}
        </div>
        <div className={styles.ticker} data-testid="cad-ticker">
          {totals.map((row) => (
            <span key={row.unit}>
              <em>{row.unit}</em>
              <strong>{row.qty.toFixed(0)}</strong>
            </span>
          ))}
        </div>
        <div className={styles.coach} data-testid="cad-coach">
          <div className={styles.kicker}>{coach.step}</div>
          <strong>{coach.title}</strong>
          <p className={styles.hint}>{coach.body}</p>
        </div>
        <CadStudioBar
          hasHouse={hasHouse}
          onPatio={patioBack}
          onFire={addFire}
          canWalk={canWalk}
          onWalk={addWalk}
          onTrees={addTrees}
          onAssist={runAssist}
        />
        <CadInspector
          geometry={geometry}
          selected={selected}
          drawings={drawings}
          activeId={activeId}
          activeLayerId={activeLayerId}
          totals={totals}
          exporting={exporting}
          setbackWarningCount={setbackWarnings.length}
          onApplySize={applySize}
          onRotate={rotateSelected}
          onNoteText={setNoteText}
          onApplySetbacks={applySetbacks}
          onApplyDrainageGrade={applyDrainageGrade}
          onApplyAssembly={applyAssembly}
          assemblyLines={assemblyLines}
          onDelete={deleteSelected}
          onDuplicate={duplicateSelected}
          onToggleLayer={toggleLayer}
          onActiveLayer={setActiveLayerId}
          onOpenDrawing={openDrawing}
          onExportPdf={exportPdf}
          onExportDxf={exportDxf}
          onApplyEstimate={applyEstimate}
          applyingEstimate={applyingEstimate}
          canApplyEstimate={Boolean(activeId) || assemblyLines.length > 0 || liveTakeoffs.length > 0}
          onReferenceFile={onReferenceFile}
          onReferenceWidth={(widthIn) => commit((prev) => setReferenceWidth(prev, widthIn))}
        />
        <CadStage
          geometry={geometry}
          pan={pan}
          zoom={zoom}
          draft={draft}
          cursor={cursor}
          snap={snap}
          selectedId={selectedId}
          handles={handles}
          viewMode={viewMode}
          mapRef={mapRef}
          onMapSync={onMapSync}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onWheel={onWheel}
        />
        <div className={styles.hud}>
          {snap ? `${snap.kind} snap` : "snap"}
          {cursor ? ` · ${formatLength(cursor.x, unitSystem)}, ${formatLength(cursor.y, unitSystem)}` : ""}
          {` · ${Math.round(zoom * 100)}%`}
          {status ? ` · ${status}` : ""}
          {geometry.site?.attribution ? ` · ${geometry.site.attribution}` : ""}
        </div>
      </section>

      <aside className={styles.takeoff}>
        <div className={styles.kicker}>Materiales</div>
        <p className={styles.hint}>Del plano. No se escribe en el estimado.</p>
        {totals.map((row) => (
          <div className={styles.takeoffRow} key={row.unit}>
            <span>Total {row.unit}</span>
            <strong>{row.qty.toFixed(1)}</strong>
          </div>
        ))}
        <div className={styles.kicker}>Ensamble</div>
        {assemblyLines.map((line, index) => (
          <div className={styles.takeoffRow} key={`asm-hud-${line.layer}-${index}`} data-testid={`cad-hud-assembly-${line.layer}`}>
            <span>{line.label}</span>
            <strong>
              {line.qty.toFixed(1)} {line.unit}
            </strong>
          </div>
        ))}
        <div className={styles.kicker}>Superficie</div>
        {liveTakeoffs.filter((line) => !line.assembly).map((line, index) => (
          <div className={styles.takeoffRow} key={`${line.label}-${index}`}>
            <span>{line.label}</span>
            <strong>
              {line.unit === "sq_ft" || line.unit === "m2"
                ? formatArea(line.unit === "m2" ? line.qty * 1_000_000 : line.qty * 144, unitSystem)
                : `${line.qty.toFixed(1)} ${line.unit}`}
            </strong>
          </div>
        ))}
        {selected ? (
          <>
            <div className={styles.kicker}>Selected</div>
            <p className={styles.hint}>{selected.label || selected.type}</p>
            {selected.productName ? <p className={styles.hint}>{selected.productName}</p> : null}
            {selected.brand ? (
              <p className={styles.hint}>
                {selected.brand}
                {selected.material ? ` · ${selected.material}` : ""}
                {selected.colorName ? ` · ${selected.colorName}` : ""}
              </p>
            ) : null}
            {selected.thickness != null ? (
              <p className={styles.hint}>Wall {selected.thickness} in thick</p>
            ) : null}
            <button className={styles.ghost} type="button" onClick={applyProductToSelected}>
              Apply product
            </button>
            <button className={styles.ghost} type="button" onClick={duplicateSelected}>Duplicate</button>
            <button className={styles.ghost} type="button" onClick={deleteSelected}>Delete</button>
          </>
        ) : null}
      </aside>
    </div>
  );
}
