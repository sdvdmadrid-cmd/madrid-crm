/**
 * Zustand store for FieldBase Studio V2.
 * Engine subscribes imperatively via useStudioStore.subscribe (no React re-renders per frame).
 */
import { create } from "zustand";
import { applyCommand, pushHistory } from "./commands.js";
import { cloneDoc, createEmptyDocument } from "./schema.js";

export const useStudioStore = create((set, get) => ({
  doc: createEmptyDocument(),
  docRev: 1,
  past: [],
  future: [],
  dirty: false,

  drawingId: null,
  drawingName: "Nuevo proyecto",
  openedFromV1: false,
  v1GeometryBase: null,
  saving: false,

  selection: null, // { kind: 'building'|'opening'|'hardscape'|'bed'|'plant', id, buildingId?, wallIndex? }
  activeTool: "select", // select | draw-patio | draw-walkway | draw-driveway | draw-bed | place-plant
  drawShape: "rect", // rect | poly
  activePlantSpecies: "tree-ornamental",
  transformMode: "translate", // translate | rotate

  view: {
    timeOfDay: "midday", // morning | midday | golden | night
    quality: "auto", // auto | interactive | presentation
    context3d: false,
    aerialOpacity: 0.0, // Default clean 3D turf studio; aerial is an on-demand reference layer
    aerialSource: "auto", // auto | google | esri
    showFootprints: true,
    showWorkspaceGrid: false,
    showHouse: true,
  },

  inspectorTab: "site", // props | site | takeoff
  footprintSummary: null,
  googleConfigured: false,
  streetView: { status: "idle", meta: null, heading: 0, imageUrl: null },
  aerialMeta: null,
  context3dStatus: "idle", // idle | loading | ready | unavailable
  context3dMessage: "",
  context3dCredits: "",
  manifest: null,
  statusMessage: "",
  errorMessage: "",
  addressModalOpen: false,
  cameraRequest: null, // { kind: 'front'|'rear'|'left'|'right'|'aerial'|'top'|'eye'|'frame', seq }
  drawDraftInfo: null, // { pointsCount, widthFt, depthFt, areaSqFt }

  dispatchCommand(command, { recordHistory = true } = {}) {
    const state = get();
    const nextDoc = applyCommand(state.doc, command);
    if (nextDoc === state.doc) return false;
    set({
      doc: nextDoc,
      docRev: state.docRev + 1,
      past: recordHistory ? pushHistory(state.past, state.doc) : state.past,
      future: recordHistory ? [] : state.future,
      dirty: true,
      errorMessage: "",
    });
    return true;
  },

  undo() {
    const state = get();
    if (!state.past.length) return false;
    const previous = state.past[state.past.length - 1];
    set({
      doc: previous,
      docRev: state.docRev + 1,
      past: state.past.slice(0, -1),
      future: [cloneDoc(state.doc), ...state.future],
      dirty: true,
      selection: null,
    });
    return true;
  },

  redo() {
    const state = get();
    if (!state.future.length) return false;
    const [next, ...rest] = state.future;
    set({
      doc: next,
      docRev: state.docRev + 1,
      past: [...state.past, cloneDoc(state.doc)],
      future: rest,
      dirty: true,
      selection: null,
    });
    return true;
  },

  loadProject({ doc, drawingId = null, drawingName = "Proyecto", openedFromV1 = false, v1GeometryBase = null }) {
    set((s) => ({
      doc: cloneDoc(doc),
      docRev: s.docRev + 1,
      past: [],
      future: [],
      dirty: false,
      drawingId,
      drawingName,
      openedFromV1,
      v1GeometryBase,
      selection: null,
      activeTool: "select",
      errorMessage: "",
      statusMessage: "",
    }));
  },

  setSelection: (selection) => set((s) => ({ selection, inspectorTab: selection ? "props" : s.inspectorTab })),
  setActiveTool: (activeTool) => set({ activeTool, drawDraftInfo: null }),
  setDrawShape: (drawShape) => set({ drawShape }),
  setActivePlantSpecies: (activePlantSpecies) => set({ activePlantSpecies }),
  setTransformMode: (transformMode) => set({ transformMode }),
  setView: (patch) => set((s) => ({ view: { ...s.view, ...patch } })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setFootprintSummary: (footprintSummary) => set({ footprintSummary }),
  setGoogleConfigured: (googleConfigured) => set({ googleConfigured }),
  setStreetView: (patch) => set((s) => ({ streetView: { ...s.streetView, ...patch } })),
  setAerialMeta: (aerialMeta) => set({ aerialMeta }),
  setContext3dState: (patch) => set(patch),
  setManifest: (manifest) => set({ manifest }),
  setStatus: (statusMessage, errorMessage = "") => set({ statusMessage, errorMessage }),
  setSaving: (saving) => set({ saving }),
  markSaved: ({ drawingId, drawingName, openedFromV1 = false }) =>
    set({ drawingId, drawingName, openedFromV1, dirty: false, saving: false, statusMessage: "Guardado correctamente." }),
  setAddressModalOpen: (addressModalOpen) => set({ addressModalOpen }),
  setDrawDraftInfo: (drawDraftInfo) => set({ drawDraftInfo }),
  requestCamera: (kind) => set((s) => ({ cameraRequest: { kind, seq: (s.cameraRequest?.seq || 0) + 1 } })),
}));
