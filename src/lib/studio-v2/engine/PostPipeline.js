/**
 * Merged-pass post-processing pipeline (postprocessing + N8AO + SMAA + ACES Filmic).
 * Falls back transparently to direct renderer.render if WebGL2 FBO setup fails.
 */
import * as THREE from "three";
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { getQualityProfile, resolveRenderQuality } from "./QualityProfile.js";

const SMAA_PRESETS = {
  low: SMAAPreset.LOW,
  medium: SMAAPreset.MEDIUM,
  high: SMAAPreset.HIGH,
};

export class PostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.composer = null;
    this.n8ao = null;
    this.bloom = null;
    this.enabled = false;
    this.quality = "interactive";
    this.isNight = false;
    this._init("interactive");
  }

  _init(quality) {
    this.dispose();
    const norm = resolveRenderQuality(quality);
    this.quality = norm;
    const profile = getQualityProfile(norm);

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, profile.pixelRatioCap));

    try {
      this.renderer.toneMapping = THREE.NoToneMapping;
      const composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
        multisampling: 0,
      });
      composer.addPass(new RenderPass(this.scene, this.camera));

      const size = this.renderer.getSize(new THREE.Vector2());
      const n8ao = new N8AOPostPass(this.scene, this.camera, size.x, size.y);
      n8ao.configuration.aoRadius = profile.aoRadius;
      n8ao.configuration.distanceFalloff = 1.1;
      n8ao.configuration.intensity = profile.aoIntensity;
      n8ao.configuration.halfRes = profile.aoHalfRes;
      n8ao.configuration.aoSamples = profile.aoSamples;
      n8ao.configuration.denoiseSamples = profile.aoDenoise;
      composer.addPass(n8ao);

      const smaa = new SMAAEffect({ preset: SMAA_PRESETS[profile.smaa] || SMAAPreset.LOW });
      const bloom = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.12,
        intensity: this.isNight ? 0.55 : profile.bloom,
      });
      const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
      const effects = profile.vignette
        ? [smaa, bloom, tone, new VignetteEffect({ darkness: 0.2, offset: 0.42 })]
        : [smaa, bloom, tone];
      composer.addPass(new EffectPass(this.camera, ...effects));

      this.composer = composer;
      this.n8ao = n8ao;
      this.bloom = bloom;
      this.enabled = true;
    } catch {
      this.enabled = false;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
  }

  setQuality(quality) {
    const norm = resolveRenderQuality(quality);
    if (norm === this.quality) return;
    this._init(norm);
  }

  setNightMode(isNight) {
    this.isNight = isNight;
    if (this.bloom) this.bloom.intensity = isNight ? 0.55 : getQualityProfile(this.quality).bloom;
  }

  setSize(width, height) {
    if (this.composer) this.composer.setSize(width, height, false);
  }

  render() {
    if (this.enabled && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this.composer) {
      for (const pass of this.composer.passes || []) pass.dispose?.();
      this.composer.dispose();
      this.composer = null;
    }
    this.n8ao = null;
    this.bloom = null;
    this.enabled = false;
  }
}
