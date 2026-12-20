/**
 * Professional damped architectural camera rig with OrbitControls, floor clamp, and smooth presets.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export class CameraRig {
  constructor(domElement, width, height) {
    this.camera = new THREE.PerspectiveCamera(38, Math.max(1, width) / Math.max(1, height), 0.2, 650);
    this.camera.position.set(16, 12, 22);

    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 320;
    this.controls.screenSpacePanning = false;
    this.controls.target.set(0, 1.8, 0);
    this.controls.update();

    this._anim = null;
  }

  setSize(width, height) {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  flyTo(position, target, durationMs = 420) {
    this._anim = {
      start: performance.now(),
      duration: Math.max(100, durationMs),
      fromPos: this.camera.position.clone(),
      toPos: position.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: target.clone(),
    };
  }

  applyPreset(kind, buildings = [], durationMs = 420) {
    const primary = buildings.find((b) => b.role === "primary") || buildings[0];
    const cx = primary?.transform?.x || 0;
    const cz = primary?.transform?.z || 0;
    const rot = primary?.transform?.rotationRad || 0;
    const span = Math.max(primary?.widthM || 12, primary?.depthM || 8);
    const h = (primary?.wallHeightM || 2.8) * (primary?.stories === 2 ? 1.8 : 1);

    // Local front direction is +Z (wallIndex 2)
    const fwd = new THREE.Vector3(Math.sin(rot), 0, Math.cos(rot)).normalize();
    const right = new THREE.Vector3(Math.cos(rot), 0, -Math.sin(rot)).normalize();
    const target = new THREE.Vector3(cx, Math.max(1.2, h * 0.45), cz);
    const dist = Math.max(14, span * 1.9);

    let pos;
    switch (kind) {
      case "front":
        pos = target.clone().addScaledVector(fwd, dist).add(new THREE.Vector3(0, 3.2, 0));
        break;
      case "rear":
        pos = target.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, 3.8, 0));
        break;
      case "left":
        pos = target.clone().addScaledVector(right, dist).add(new THREE.Vector3(0, 3.5, 0));
        break;
      case "right":
        pos = target.clone().addScaledVector(right, -dist).add(new THREE.Vector3(0, 3.5, 0));
        break;
      case "eye":
        pos = target.clone().addScaledVector(fwd, Math.max(10, span * 1.25)).addScaledVector(right, -span * 0.35);
        pos.y = 1.7;
        target.y = Math.max(1.6, h * 0.55);
        break;
      case "top":
        pos = new THREE.Vector3(cx, Math.max(28, span * 3.0), cz - 0.01);
        target.y = 0;
        break;
      case "aerial":
      case "frame":
      default:
        pos = target
          .clone()
          .addScaledVector(fwd, dist * 0.95)
          .addScaledVector(right, -dist * 0.72)
          .add(new THREE.Vector3(0, dist * 0.36, 0));
        break;
    }
    this.flyTo(pos, target, durationMs);
  }

  update() {
    if (this._anim) {
      const t = Math.min(1, (performance.now() - this._anim.start) / this._anim.duration);
      const ease = 1 - (1 - t) ** 3;
      this.camera.position.lerpVectors(this._anim.fromPos, this._anim.toPos, ease);
      this.controls.target.lerpVectors(this._anim.fromTarget, this._anim.toTarget, ease);
      if (t >= 1) this._anim = null;
    }
    this.controls.update();
    if (this.camera.position.y < 0.45) this.camera.position.y = 0.45;
  }

  dispose() {
    this.controls.dispose();
  }
}
