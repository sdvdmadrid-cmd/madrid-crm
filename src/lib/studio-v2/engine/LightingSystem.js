/**
 * HDRI Sky + Cascaded Shadow Maps (CSM) + Hemisphere fill + Atmospheric Fog.
 * Supports cached switching between morning, midday, golden, and night.
 */
import * as THREE from "three";
import { CSM } from "three/examples/jsm/csm/CSM.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { getQualityProfile, resolveRenderQuality } from "./QualityProfile.js";

const PRESETS = {
  morning: {
    sunDir: new THREE.Vector3(-0.68, -0.52, -0.51).normalize(),
    sunColor: 0xfff0da,
    sunIntensity: 2.3,
    hemiSky: 0xc9e0ff,
    hemiGround: 0x5c5346,
    hemiIntensity: 0.55,
    fogColor: 0xd9e6f4,
    fogDensity: 0.0018,
    exposure: 1.0,
    envIntensity: 0.9,
  },
  midday: {
    sunDir: new THREE.Vector3(-0.66, -0.44, -0.61).normalize(),
    sunColor: 0xfff1dc,
    sunIntensity: 4.2,
    hemiSky: 0xcfe4fa,
    hemiGround: 0x736954,
    hemiIntensity: 0.48,
    fogColor: 0xc9dced,
    fogDensity: 0.0014,
    exposure: 1.06,
    envIntensity: 0.66,
  },
  golden: {
    sunDir: new THREE.Vector3(0.72, -0.34, -0.6).normalize(),
    sunColor: 0xffb974,
    sunIntensity: 2.6,
    hemiSky: 0xffd1a9,
    hemiGround: 0x4b3b30,
    hemiIntensity: 0.45,
    fogColor: 0xe6c3a5,
    fogDensity: 0.0022,
    exposure: 0.98,
    envIntensity: 0.85,
  },
  night: {
    sunDir: new THREE.Vector3(-0.4, -0.75, 0.52).normalize(),
    sunColor: 0x8fb2e8,
    sunIntensity: 0.55,
    hemiSky: 0x2a3f66,
    hemiGround: 0x161a20,
    hemiIntensity: 0.3,
    fogColor: 0x141d2e,
    fogDensity: 0.0028,
    exposure: 0.9,
    envIntensity: 0.35,
  },
};

export class LightingSystem {
  constructor(renderer, scene, camera, manifest) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.manifest = manifest;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.rgbe = new RGBELoader();
    this.envCache = new Map(); // id -> { envRT, bgTex }
    this.currentTime = "midday";
    this.currentQuality = "interactive";

    this.hemi = new THREE.HemisphereLight(0xcfe4fa, 0x736954, 0.52);
    this.scene.add(this.hemi);

    this.csm = null;
    this.fallbackSun = null;
    this._buildShadows("interactive");

    this.fog = new THREE.Fog(0xcfe2f5, 70, 260);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0xc7dcf2);
  }

  _buildShadows(quality) {
    if (this.csm) {
      for (const l of this.csm.lights || []) l.shadow?.map?.dispose();
      this.csm.remove();
      this.csm.dispose();
      this.csm = null;
    }
    if (this.fallbackSun) {
      this.scene.remove(this.fallbackSun);
      this.fallbackSun = null;
    }

    const p = PRESETS[this.currentTime] || PRESETS.midday;
    const profile = getQualityProfile(resolveRenderQuality(quality));
    const cascades = profile.shadowCascades;
    const shadowMapSize = profile.shadowMapSize;
    const maxFar = profile.shadowFar;

    try {
      this.csm = new CSM({
        maxFar,
        cascades,
        mode: "practical",
        parent: this.scene,
        shadowMapSize,
        lightDirection: p.sunDir.clone(),
        camera: this.camera,
        lightIntensity: p.sunIntensity / cascades,
        lightColor: new THREE.Color(p.sunColor),
        shadowBias: -0.0003,
      });
      this.csm.fade = true;
      for (const light of this.csm.lights) {
        light.shadow.normalBias = 0.035;
      }
    } catch {
      const sun = new THREE.DirectionalLight(p.sunColor, p.sunIntensity);
      sun.position.copy(p.sunDir).multiplyScalar(-60);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -45;
      sun.shadow.camera.right = 45;
      sun.shadow.camera.top = 45;
      sun.shadow.camera.bottom = -45;
      sun.shadow.normalBias = 0.04;
      this.scene.add(sun);
      this.fallbackSun = sun;
    }
  }

  setQuality(quality) {
    const norm = resolveRenderQuality(quality);
    if (norm === this.currentQuality) return;
    this.currentQuality = norm;
    this._buildShadows(norm);
    this.applyPreset(this.currentTime);
  }

  markShadowsDirty() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  applyPreset(timeId) {
    const p = PRESETS[timeId] || PRESETS.midday;
    this.currentTime = timeId;
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.fog.color.setHex(p.fogColor);
    this.fog.near = timeId === "night" ? 38 : 45;
    this.fog.far = timeId === "night" ? 145 : 175;
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = p.envIntensity;

    if (this.csm) {
      this.csm.lightDirection.copy(p.sunDir);
      const perCascade = p.sunIntensity / this.csm.lights.length;
      for (const l of this.csm.lights) {
        l.color.setHex(p.sunColor);
        l.intensity = perCascade;
      }
      this.csm.update();
    } else if (this.fallbackSun) {
      this.fallbackSun.position.copy(p.sunDir).multiplyScalar(-60);
      this.fallbackSun.color.setHex(p.sunColor);
      this.fallbackSun.intensity = p.sunIntensity;
    }

    if (this.envCache.has(timeId)) {
      const cached = this.envCache.get(timeId);
      this.scene.environment = cached.envRT.texture;
      this.scene.background = cached.bgTex || cached.envRT.texture;
      this.scene.backgroundBlurriness = 0.0;
      this.scene.backgroundIntensity = timeId === "night" ? 0.65 : 0.92;
    } else {
      this.scene.background = new THREE.Color(p.fogColor);
    }
  }

  async setTimeOfDay(timeId) {
    this.applyPreset(timeId);
    if (this.envCache.has(timeId)) return;
    const entry = this.manifest?.hdris?.find((h) => h.id === timeId);
    if (!entry?.url) return;
    try {
      const hdr = await this.rgbe.loadAsync(entry.url);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const envRT = this.pmrem.fromEquirectangular(hdr);
      // Keep raw HDR equirectangular texture as crisp unblurred sky background
      this.envCache.set(timeId, { envRT, bgTex: hdr });
      if (this.currentTime === timeId) {
        this.scene.environment = envRT.texture;
        this.scene.background = hdr;
        this.scene.backgroundBlurriness = 0.0;
        this.scene.backgroundIntensity = timeId === "night" ? 0.65 : 0.92;
      }
    } catch {
      // Keep clean atmospheric gradient fallback
    }
  }

  update() {
    if (this.csm) this.csm.update();
  }

  dispose() {
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
    }
    if (this.fallbackSun) this.scene.remove(this.fallbackSun);
    for (const { envRT, bgTex } of this.envCache.values()) {
      envRT?.dispose();
      bgTex?.dispose();
    }
    this.envCache.clear();
    this.pmrem.dispose();
  }
}
