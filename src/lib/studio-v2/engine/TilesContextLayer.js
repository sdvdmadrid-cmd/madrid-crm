/**
 * Lazy loader for Google Photorealistic 3D Tiles (Contexto 3D mode only).
 * Disposes completely when returning to Estudio mode.
 */
import * as THREE from "three";
import { checkTiles3dStatus } from "./GeoBridge.js";

export class TilesContextLayer {
  constructor(scene, camera, renderer, onState) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.onState = onState;
    this.tiles = null;
    this.group = new THREE.Group();
    this.group.name = "context-3d-tiles";
    this.scene.add(this.group);
    this.active = false;
  }

  async enable(lat, lng) {
    this.disable();
    if (!lat || !lng) {
      this.onState?.({ context3dStatus: "unavailable", context3dMessage: "Carga una dirección primero." });
      return;
    }
    this.onState?.({ context3dStatus: "loading", context3dMessage: "Cargando Contexto 3D..." });

    try {
      const status = await checkTiles3dStatus();
      if (!status?.ok || !status?.clientToken) {
        this.onState?.({ context3dStatus: "unavailable", context3dMessage: status?.message || "Google 3D Tiles no disponible." });
        return;
      }

      const mod = await import("3d-tiles-renderer");
      const plugins = await import("3d-tiles-renderer/plugins");
      const { TilesRenderer } = mod;
      const { GoogleCloudAuthPlugin, ReorientationPlugin, GLTFExtensionsPlugin } = plugins;
      const { DRACOLoader } = await import("three/examples/jsm/loaders/DRACOLoader.js");

      const tiles = new TilesRenderer();
      tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: status.clientToken, autoRefreshToken: true }));
      tiles.registerPlugin(
        new ReorientationPlugin({
          lat: (lat * Math.PI) / 180,
          lon: (lng * Math.PI) / 180,
          height: 0,
        }),
      );

      const draco = new DRACOLoader();
      draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));

      tiles.setCamera(this.camera);
      tiles.setResolutionFromRenderer(this.camera, this.renderer);
      tiles.errorTarget = 8;

      this.group.add(tiles.group);
      this.tiles = tiles;
      this.active = true;
      this.onState?.({
        context3dStatus: "ready",
        context3dMessage: "Google Photorealistic 3D Tiles activo",
        context3dCredits: "© Google · Map Tiles API",
      });
    } catch (err) {
      this.disable();
      this.onState?.({
        context3dStatus: "unavailable",
        context3dMessage: err?.message || "No se pudo iniciar Contexto 3D.",
      });
    }
  }

  update() {
    if (!this.active || !this.tiles) return;
    this.camera.updateMatrixWorld();
    this.tiles.update();
    try {
      const attrs = this.tiles.getAttributions?.() || [];
      if (attrs.length) {
        const text = [...new Set(attrs.map((a) => a.value).filter(Boolean))].join(" · ");
        if (text && text !== this._lastCredits) {
          this._lastCredits = text;
          this.onState?.({ context3dCredits: text });
        }
      }
    } catch {
      // Ignore attribution formatting errors
    }
  }

  disable() {
    this.active = false;
    this._lastCredits = "";
    if (this.tiles) {
      this.group.remove(this.tiles.group);
      try {
        this.tiles.dispose();
      } catch {
        // Ignore disposal race
      }
      this.tiles = null;
    }
    this.onState?.({ context3dStatus: "idle", context3dMessage: "", context3dCredits: "" });
  }

  dispose() {
    this.disable();
    this.scene.remove(this.group);
  }
}
