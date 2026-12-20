/**
 * Master imperative Three.js engine for FieldBase Studio V2.
 * Lives completely outside React render cycles; subscribes directly to useStudioStore.
 */
import * as THREE from "three";
import { useStudioStore } from "../document/store.js";
import { CameraRig } from "./CameraRig.js";
import { DrawToolController } from "./DrawToolController.js";
import { buildFootprintOutline, drapeFootprintOutline } from "./FootprintLayer.js";
import { buildHardscapeMesh, buildLightMesh, buildStructureMesh } from "./HardscapeBuilder.js";
import { buildBuildingMesh, disposeObject3D } from "./HouseBuilder.js";
import { LightingSystem } from "./LightingSystem.js";
import { MaterialLibrary } from "./MaterialLibrary.js";
import { PlantAssetCache, buildPlantingBedMesh } from "./PlantingBuilder.js";
import { PostPipeline } from "./PostPipeline.js";
import { SelectionController } from "./SelectionController.js";
import { TerrainStage } from "./TerrainStage.js";
import { drapeObjectOnTerrain, terrainSurfaceClearance } from "./terrain-drape.js";
import { TilesContextLayer } from "./TilesContextLayer.js";
import { getQualityProfile, normalizeQuality, resolveRenderQuality } from "./QualityProfile.js";

export class StudioEngine {
  constructor(container) {
    this.container = container;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.cameraRig = new CameraRig(this.renderer.domElement, width, height);
    this.matLib = new MaterialLibrary(this.renderer);
    this.lighting = new LightingSystem(this.renderer, this.scene, this.cameraRig.camera, null);
    this.post = new PostPipeline(this.renderer, this.scene, this.cameraRig.camera);
    this.terrain = new TerrainStage(this.scene, this.matLib);
    this.tiles = new TilesContextLayer(this.scene, this.cameraRig.camera, this.renderer, (patch) =>
      useStudioStore.getState().setContext3dState(patch),
    );
    this.plantCache = new PlantAssetCache(null, () => this.rebuildPlants());

    // Scene layer roots
    this.buildingRoot = new THREE.Group();
    this.footprintRoot = new THREE.Group();
    this.hardscapeRoot = new THREE.Group();
    this.bedRoot = new THREE.Group();
    this.plantRoot = new THREE.Group();
    this.structureRoot = new THREE.Group();
    this.lightRoot = new THREE.Group();
    this.scene.add(
      this.buildingRoot,
      this.footprintRoot,
      this.hardscapeRoot,
      this.bedRoot,
      this.plantRoot,
      this.structureRoot,
      this.lightRoot,
    );

    this.objectMap = new Map();

    this.selection = new SelectionController(
      this.cameraRig.camera,
      this.renderer.domElement,
      this.scene,
      this.cameraRig.controls,
      {
        onSelect: (sel) => useStudioStore.getState().setSelection(sel),
        onCommitTransform: (sel, obj) => {
          const st = useStudioStore.getState();
          if (sel.kind === "building") {
            st.dispatchCommand({
              type: "UPDATE_BUILDING",
              id: sel.id,
              patch: {
                transform: {
                  x: Number(obj.position.x.toFixed(2)),
                  z: Number(obj.position.z.toFixed(2)),
                  rotationRad: Number(obj.rotation.y.toFixed(4)),
                },
              },
            });
          } else if (sel.kind === "plant") {
            st.dispatchCommand({
              type: "UPDATE_PLANT",
              id: sel.id,
              patch: {
                x: Number(obj.position.x.toFixed(2)),
                z: Number(obj.position.z.toFixed(2)),
                rotationRad: Number(obj.rotation.y.toFixed(4)),
              },
            });
          }
        },
        onCommitVertex: (kind, id, index, x, z) => {
          const st = useStudioStore.getState();
          st.dispatchCommand({
            type: kind === "hardscape" ? "SET_HARDSCAPE_VERTEX" : "SET_BED_VERTEX",
            id,
            vertexIndex: index,
            x: Number(x.toFixed(2)),
            z: Number(z.toFixed(2)),
          });
        },
      },
    );
    this.selection.setPickRoots([
      this.buildingRoot,
      this.hardscapeRoot,
      this.bedRoot,
      this.plantRoot,
      this.structureRoot,
      this.lightRoot,
    ]);

    this.selection.groundMesh = this.terrain.workspace;
    this.selection.sampleHeight = (x, z) => this.terrain.sampleHeight(x, z);

    this.drawTool = new DrawToolController(this.cameraRig.camera, this.renderer.domElement, this.scene, {
      onFinishShape: (tool, points) => {
        const st = useStudioStore.getState();
        if (tool === "draw-bed") {
          st.dispatchCommand({ type: "ADD_BED", bed: { points } });
          const created = useStudioStore.getState().doc.beds.at(-1);
          if (created) st.setSelection({ kind: "bed", id: created.id });
        } else {
          const kind = tool === "draw-driveway" ? "driveway" : tool === "draw-walkway" ? "walkway" : "patio";
          st.dispatchCommand({ type: "ADD_HARDSCAPE", hardscape: { kind, points } });
          const created = useStudioStore.getState().doc.hardscapes.at(-1);
          if (created) st.setSelection({ kind: "hardscape", id: created.id });
        }
        st.setActiveTool("select");
      },
      onPlacePlant: (x, z) => {
        const st = useStudioStore.getState();
        const speciesId = st.activePlantSpecies;
        const info = st.manifest?.models?.find((m) => m.id === speciesId);
        st.dispatchCommand({
          type: "ADD_PLANT",
          plant: {
            speciesId,
            name: info?.label || speciesId,
            kind: info?.kind || (speciesId.startsWith("tree") ? "tree" : "shrub"),
            targetHeightM: info?.defaultHeightM || 1.2,
            x,
            z,
          },
        });
      },
      onDraftInfo: (info) => useStudioStore.getState().setDrawDraftInfo(info),
      onCancel: () => useStudioStore.getState().setActiveTool("select"),
    });
    this.drawTool.setTerrain(this.terrain.workspace, (x, z) => this.terrain.sampleHeight(x, z));

    // Resize handling
    this._ro = new ResizeObserver(() => this.handleResize());
    this._ro.observe(container);

    // Performance metrics ring buffer
    this._cpuSamples = [];
    this._frameCount = 0;
    this._lastFpsTime = performance.now();
    this._fps = 0;
    this._disposed = false;

    // Subscribe to Zustand store imperatively
    this._lastDocRev = -1;
    this._lastCamSeq = 0;
    this._lastTime = "";
    this._lastQuality = "";
    this._lastContext3d = false;
    this._lastDoc = null;
    this._renderQuality = "interactive";
    this._autoTier = "interactive";
    this._autoStable = 0;
    this._needsFrame = true;
    this._idleFrames = 0;
    this._lastCamKey = "";
    this._unsub = useStudioStore.subscribe((state) => this._syncFromStore(state));

    // Expose read-only diagnostics handle for browser verification
    if (typeof window !== "undefined") {
      window.__studioV2 = {
        engine: this,
        store: useStudioStore,
        getStats: () => {
          let sceneTriangles = 0;
          this.scene.traverse((o) => {
            if (o.isMesh && o.visible && o.geometry) {
              const g = o.geometry;
              const t = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
              sceneTriangles += o.isInstancedMesh ? t * o.count : t;
            }
          });
          const gl = this.renderer.getContext();
          const dbg = gl.getExtension("WEBGL_debug_renderer_info");
          return {
            fps: this._fps,
            cpuMedianMs: this._median(this._cpuSamples),
            quality: this.post.quality,
            requestedQuality: useStudioStore.getState().view.quality,
            drawCalls: this.renderer.info.render.calls,
            triangles: Math.round(sceneTriangles),
            geometries: this.renderer.info.memory.geometries,
            textures: this.renderer.info.memory.textures,
            postEnabled: this.post.enabled,
            grassTufts: this.terrain.grassInst?.count || 0,
            idle: this._idleFrames > 8,
            gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "unknown",
          };
        },
      };
    }

    this._initAssets();
    this._loop();
  }

  async _initAssets() {
    const manifest = await this.matLib.loadManifest();
    if (this._disposed) return;
    useStudioStore.getState().setManifest(manifest);
    this.lighting.manifest = manifest;
    this.plantCache.setManifest(manifest);
    this.terrain.refreshTurfMaterial();
    const st = useStudioStore.getState();
    this.lighting.setTimeOfDay(st.view.timeOfDay);
    this._lastDocRev = -1;
    this._syncFromStore(st);
  }

  setAerialPhoto(objectUrl, widthM, heightM) {
    const op = useStudioStore.getState().view.aerialOpacity;
    this.terrain.setAerialPhoto(objectUrl, widthM, heightM, op, () => this.invalidate());
    this.invalidate();
  }

  _syncFromStore(state) {
    if (this._disposed) return;

    if (state.docRev !== this._lastDocRev) {
      this._lastDocRev = state.docRev;
      this.syncDocument(state.doc);
      this.invalidate();
    }

    const v = state.view;
    this.buildingRoot.visible = v.showHouse;
    this.footprintRoot.visible = v.showFootprints;
    this.terrain.setAerialOpacity(v.aerialOpacity);
    this.terrain.setGridVisible(v.showWorkspaceGrid);

    if (v.timeOfDay !== this._lastTime) {
      this._lastTime = v.timeOfDay;
      this.lighting.setTimeOfDay(v.timeOfDay);
      this.matLib.setNightMode(v.timeOfDay === "night");
      this.post.setNightMode(v.timeOfDay === "night");
      this.invalidate();
    }

    if (v.quality !== this._lastQuality) {
      this._lastQuality = v.quality;
      this._applyRenderQuality(resolveRenderQuality(v.quality, this._autoTier), state.doc);
      this.invalidate();
    }

    if (v.context3d !== this._lastContext3d) {
      this._lastContext3d = v.context3d;
      if (v.context3d) {
        this.tiles.enable(state.doc.site?.lat, state.doc.site?.lng);
      } else {
        this.tiles.disable();
      }
      this.invalidate();
    }

    const isSelect = state.activeTool === "select";
    this.selection.setEnabled(isSelect);
    this.selection.setMode(state.transformMode);
    this.selection.syncSelection(state.selection, this.objectMap, state.doc);

    if (this.drawTool.tool !== state.activeTool || this.drawTool.shapeMode !== state.drawShape) {
      this.drawTool.setTool(state.activeTool, state.drawShape);
      this.invalidate();
    }

    if (state.cameraRequest && state.cameraRequest.seq !== this._lastCamSeq) {
      this._lastCamSeq = state.cameraRequest.seq;
      this.cameraRig.applyPreset(state.cameraRequest.kind, state.doc.buildings);
    }
    this.invalidate();
  }

  invalidate() {
    this._needsFrame = true;
    this._idleFrames = 0;
    this.lighting.markShadowsDirty();
  }

  _applyRenderQuality(renderQuality, doc) {
    const changed = renderQuality !== this._renderQuality;
    this._renderQuality = renderQuality;
    this.lighting.setQuality(renderQuality);
    this.post.setQuality(renderQuality);
    this.terrain.setQuality(renderQuality);
    this.plantCache.setQuality(renderQuality);
    const profile = getQualityProfile(renderQuality);
    this.plantRoot.traverse((o) => {
      if (o.isLOD && o.levels.length > 1) {
        o.levels[1].distance = profile.plantLodDistance;
        o.levels[1].object.traverse((c) => {
          if (c.isMesh) c.castShadow = profile.plantLodShadows;
        });
      }
    });
    if (changed && doc) this._rebuildStructures(doc);
  }

  _sameCollection(prev, next, key) {
    return JSON.stringify(prev?.[key] || []) === JSON.stringify(next?.[key] || []);
  }

  syncDocument(doc) {
    if (!this._lastDoc) {
      this.rebuildAll(doc);
      this._lastDoc = doc;
      return;
    }
    const prev = this._lastDoc;
    this._lastDoc = doc;
    const buildingsChanged = !this._sameCollection(prev, doc, "buildings");
    const intelligenceChanged = prev.propertyIntelligence !== doc.propertyIntelligence;
    const terrainChanged = JSON.stringify(prev.terrain || null) !== JSON.stringify(doc.terrain || null);
    const hardscapesChanged = !this._sameCollection(prev, doc, "hardscapes");
    const bedsChanged = !this._sameCollection(prev, doc, "beds");
    const structuresChanged = !this._sameCollection(prev, doc, "structures");
    const lightsChanged = !this._sameCollection(prev, doc, "lights");
    const plantsChanged = !this._sameCollection(prev, doc, "plants");

    if (terrainChanged) this.terrain.applyTerrain(doc.terrain, this._renderQuality);
    if (buildingsChanged || intelligenceChanged || terrainChanged) this._rebuildBuildings(doc);
    if (hardscapesChanged || terrainChanged) this._rebuildHardscapes(doc);
    if (bedsChanged || terrainChanged) this._rebuildBeds(doc);
    if (structuresChanged || terrainChanged) this._rebuildStructures(doc);
    if (lightsChanged || terrainChanged) this._rebuildLights(doc);
    if (plantsChanged || bedsChanged || terrainChanged) this.rebuildPlants();
    if (buildingsChanged || hardscapesChanged || bedsChanged || structuresChanged || terrainChanged) {
      this.terrain.updateGrassExclusions(doc);
    }
    const st = useStudioStore.getState();
    this.selection.syncSelection(st.selection, this.objectMap, doc);
  }

  _clearGroup(group, disposeGeo = true) {
    while (group.children.length) {
      const c = group.children.pop();
      if (disposeGeo) disposeObject3D(c);
    }
  }

  _rebuildBuildings(doc) {
    this._clearGroup(this.buildingRoot, true);
    this._clearGroup(this.footprintRoot, true);
    for (const key of [...this.objectMap.keys()]) {
      if (key.startsWith("building:")) this.objectMap.delete(key);
    }
    const sample = (x, z) => this.terrain.sampleHeight(x, z);
    const reconstructed = new Set();
    for (const b of doc.buildings || []) {
      const mesh = buildBuildingMesh(b, this.matLib);
      mesh.position.y = sample(b.transform?.x || 0, b.transform?.z || 0);
      this.buildingRoot.add(mesh);
      this.objectMap.set(`building:${b.id}`, mesh);
      reconstructed.add(b.id);
      this.footprintRoot.add(drapeFootprintOutline(buildFootprintOutline(b), sample));
    }
    for (const observed of doc.propertyIntelligence?.observedFootprints || []) {
      if (reconstructed.has(observed.id)) continue;
      const outline = buildFootprintOutline(observed);
      this.footprintRoot.add(drapeFootprintOutline(outline, sample));
    }
  }

  _rebuildHardscapes(doc) {
    this._clearGroup(this.hardscapeRoot, true);
    for (const key of [...this.objectMap.keys()]) {
      if (key.startsWith("hardscape:")) this.objectMap.delete(key);
    }
    const clearanceM = terrainSurfaceClearance(this.terrain.terrainDoc);
    const sample = (x, z) => this.terrain.sampleHeight(x, z);
    for (const hs of doc.hardscapes || []) {
      const mesh = buildHardscapeMesh(hs, this.matLib);
      if (mesh) {
        mesh.position.y = 0;
        drapeObjectOnTerrain(mesh, sample, { clearanceM });
        this.hardscapeRoot.add(mesh);
        this.objectMap.set(`hardscape:${hs.id}`, mesh);
      }
    }
  }

  _rebuildBeds(doc) {
    this._clearGroup(this.bedRoot, true);
    for (const key of [...this.objectMap.keys()]) {
      if (key.startsWith("bed:")) this.objectMap.delete(key);
    }
    const clearanceM = terrainSurfaceClearance(this.terrain.terrainDoc);
    const sample = (x, z) => this.terrain.sampleHeight(x, z);
    for (const bed of doc.beds || []) {
      const mesh = buildPlantingBedMesh(bed, this.matLib);
      if (mesh) {
        mesh.position.y = 0;
        drapeObjectOnTerrain(mesh, sample, { clearanceM });
        this.bedRoot.add(mesh);
        this.objectMap.set(`bed:${bed.id}`, mesh);
      }
    }
  }

  _rebuildStructures(doc) {
    this._clearGroup(this.structureRoot, true);
    for (const key of [...this.objectMap.keys()]) {
      if (key.startsWith("structure:")) this.objectMap.delete(key);
    }
    for (const st of doc.structures || []) {
      const mesh = buildStructureMesh(st, this.matLib, { quality: this._renderQuality });
      if (mesh) {
        const x = st.x ?? st.points?.[0]?.x ?? 0;
        const z = st.z ?? st.points?.[0]?.z ?? 0;
        mesh.position.y = this.terrain.sampleHeight(x, z);
        this.structureRoot.add(mesh);
        this.objectMap.set(`structure:${st.id}`, mesh);
      }
    }
  }

  _rebuildLights(doc) {
    this._clearGroup(this.lightRoot, true);
    for (const key of [...this.objectMap.keys()]) {
      if (key.startsWith("light:")) this.objectMap.delete(key);
    }
    for (const lgt of doc.lights || []) {
      const mesh = buildLightMesh(lgt, this.matLib);
      if (mesh) {
        mesh.position.y = this.terrain.sampleHeight(lgt.x || 0, lgt.z || 0);
        this.lightRoot.add(mesh);
        this.objectMap.set(`light:${lgt.id}`, mesh);
      }
    }
  }

  rebuildAll(doc) {
    this.terrain.applyTerrain(doc.terrain, this._renderQuality);
    this.objectMap.clear();
    this._rebuildBuildings(doc);
    this._rebuildHardscapes(doc);
    this._rebuildBeds(doc);
    this._rebuildStructures(doc);
    this._rebuildLights(doc);
    this.rebuildPlants();
    this.terrain.updateGrassExclusions(doc);
  }

  rebuildPlants() {
    if (this._disposed) return;
    // Do NOT dispose cached GLTF prototype geometries
    this._clearGroup(this.plantRoot, false);
    const doc = useStudioStore.getState().doc;
    const beds = doc.beds || [];
    for (const p of doc.plants || []) {
      const mesh = this.plantCache.buildPlantMesh(p, beds);
      mesh.position.y += this.terrain.sampleHeight(p.x || 0, p.z || 0);
      this.plantRoot.add(mesh);
      this.objectMap.set(`plant:${p.id}`, mesh);
    }
    const st = useStudioStore.getState();
    this.selection.syncSelection(st.selection, this.objectMap, doc);
  }

  handleResize() {
    if (this._disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraRig.setSize(w, h);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
  }

  _median(arr) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    return Number(s[Math.floor(s.length / 2)].toFixed(2));
  }

  _cameraKey() {
    const p = this.cameraRig.camera.position;
    const t = this.cameraRig.controls.target;
    return `${p.x.toFixed(3)}:${p.y.toFixed(3)}:${p.z.toFixed(3)}:${t.x.toFixed(3)}:${t.y.toFixed(3)}:${t.z.toFixed(3)}`;
  }

  _updateAutoQuality() {
    const requested = normalizeQuality(useStudioStore.getState().view.quality);
    if (requested !== "auto") return;
    if (this._fps >= 56) this._autoStable += 1;
    else this._autoStable = 0;
    let next = this._autoTier;
    if (this._fps > 0 && this._fps < 42) next = "interactive";
    else if (this._autoStable >= 2) next = "presentation";
    if (next !== this._autoTier) {
      this._autoTier = next;
      this._applyRenderQuality(next, useStudioStore.getState().doc);
      this.invalidate();
    }
  }

  _loop() {
    if (this._disposed) return;
    this._raf = requestAnimationFrame(() => this._loop());
    const t0 = performance.now();
    this.cameraRig.update();
    const camKey = this._cameraKey();
    if (camKey !== this._lastCamKey) {
      this._lastCamKey = camKey;
      this.terrain.updateView(this.cameraRig.controls.target.x, this.cameraRig.controls.target.z);
      this.invalidate();
    }
    this.lighting.update();
    this.tiles.update();
    if (this.tiles.active) this.invalidate();

    if (this._needsFrame || this._idleFrames < 2) {
      this.renderer.info.reset();
      this.post.render();
      this._needsFrame = false;
      this._idleFrames += 1;
    }

    const dt = performance.now() - t0;
    this._cpuSamples.push(dt);
    if (this._cpuSamples.length > 60) this._cpuSamples.shift();
    this._frameCount++;
    const now = performance.now();
    if (now - this._lastFpsTime >= 1000) {
      this._fps = Math.round((this._frameCount * 1000) / (now - this._lastFpsTime));
      this._frameCount = 0;
      this._lastFpsTime = now;
      this._updateAutoQuality();
    }
  }

  dispose() {
    this._disposed = true;
    cancelAnimationFrame(this._raf);
    this._unsub?.();
    this._ro?.disconnect();
    this.drawTool.dispose();
    this.selection.dispose();
    this.tiles.dispose();
    this.terrain.dispose();
    this.post.dispose();
    this.lighting.dispose();
    this.cameraRig.dispose();
    this.matLib.dispose();
    this._clearGroup(this.buildingRoot, true);
    this._clearGroup(this.footprintRoot, true);
    this._clearGroup(this.hardscapeRoot, true);
    this._clearGroup(this.bedRoot, true);
    this._clearGroup(this.structureRoot, true);
    this._clearGroup(this.lightRoot, true);
    this._clearGroup(this.plantRoot, false);
    this.plantCache.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    if (typeof window !== "undefined" && window.__studioV2?.engine === this) {
      delete window.__studioV2;
    }
  }
}
