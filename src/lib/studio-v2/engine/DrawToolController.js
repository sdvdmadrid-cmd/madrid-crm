/**
 * Interactive ground-plane drawing controller for patios, walkways, driveways, planting beds,
 * and click-to-place trees/shrubs.
 */
import * as THREE from "three";
import { polygonAreaM2 } from "../document/takeoff.js";
import { FEET_PER_METER, SQFT_PER_SQM } from "../document/schema.js";

const TOOL_COLORS = {
  "draw-patio": 0xd99b52,
  "draw-walkway": 0x90a4ae,
  "draw-driveway": 0x607d8b,
  "draw-bed": 0x8d6e63,
  "place-plant": 0x4caf50,
};

export class DrawToolController {
  constructor(camera, domElement, scene, { onFinishShape, onPlacePlant, onDraftInfo, onCancel }) {
    this.camera = camera;
    this.domElement = domElement;
    this.scene = scene;
    this.onFinishShape = onFinishShape;
    this.onPlacePlant = onPlacePlant;
    this.onDraftInfo = onDraftInfo;
    this.onCancel = onCancel;

    this.tool = "select";
    this.shapeMode = "rect"; // rect | poly
    this.points = [];
    this.hover = null;
    this.raycaster = new THREE.Raycaster();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.groundMesh = null;
    this.sampleHeight = () => 0;

    this.previewGroup = new THREE.Group();
    this.previewGroup.name = "draw-preview";
    this.scene.add(this.previewGroup);

    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onDbl = this._onDbl.bind(this);
    this._onKey = this._onKey.bind(this);
    domElement.addEventListener("pointerdown", this._onDown);
    domElement.addEventListener("pointermove", this._onMove);
    domElement.addEventListener("dblclick", this._onDbl);
    window.addEventListener("keydown", this._onKey);
  }

  setTerrain(groundMesh, sampleHeight) {
    this.groundMesh = groundMesh || null;
    this.sampleHeight = typeof sampleHeight === "function" ? sampleHeight : () => 0;
  }

  setTool(tool, shapeMode = "rect") {
    this.tool = tool;
    this.shapeMode = shapeMode;
    this.points = [];
    this.hover = null;
    this._clearPreview();
    this.onDraftInfo?.(null);
    this.domElement.style.cursor = tool === "select" ? "default" : "crosshair";
  }

  _groundHit(e) {
    const r = this.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const out = new THREE.Vector3();
    if (this.groundMesh) {
      const hits = this.raycaster.intersectObject(this.groundMesh, false);
      if (!hits.length) return null;
      out.copy(hits[0].point);
    } else if (!this.raycaster.ray.intersectPlane(this.ground, out)) {
      return null;
    }
    // Clamp inside 120x120 workspace
    return {
      x: Math.max(-59, Math.min(59, Number(out.x.toFixed(2)))),
      z: Math.max(-59, Math.min(59, Number(out.z.toFixed(2)))),
    };
  }

  _rectPoints(a, b) {
    return [
      { x: a.x, z: a.z },
      { x: b.x, z: a.z },
      { x: b.x, z: b.z },
      { x: a.x, z: b.z },
    ];
  }

  _onDown(e) {
    if (this.tool === "select" || e.button !== 0) return;
    const pt = this._groundHit(e);
    if (!pt) return;

    if (this.tool === "place-plant") {
      this.onPlacePlant?.(pt.x, pt.z);
      return;
    }

    if (this.shapeMode === "rect") {
      if (this.points.length === 0) {
        this.points = [pt];
      } else {
        const a = this.points[0];
        if (Math.hypot(pt.x - a.x, pt.z - a.z) > 0.35) {
          this._commit(this._rectPoints(a, pt));
        } else {
          this.points = [];
          this._clearPreview();
        }
      }
      return;
    }

    // Poly mode: close if clicking near first vertex
    if (this.points.length >= 3) {
      const first = this.points[0];
      if (Math.hypot(pt.x - first.x, pt.z - first.z) < 0.45) {
        this._commit([...this.points]);
        return;
      }
    }
    this.points.push(pt);
    this._rebuildPreview();
  }

  _onMove(e) {
    if (this.tool === "select" || this.tool === "place-plant") return;
    const pt = this._groundHit(e);
    if (!pt) return;
    this.hover = pt;
    if (this.points.length > 0) this._rebuildPreview();
  }

  _onDbl() {
    if (this.tool === "select" || this.shapeMode !== "poly") return;
    if (this.points.length >= 3) {
      // Remove duplicate vertex from double-click
      const pts = [...this.points];
      if (pts.length > 3) {
        const a = pts[pts.length - 1];
        const b = pts[pts.length - 2];
        if (Math.hypot(a.x - b.x, a.z - b.z) < 0.15) pts.pop();
      }
      if (pts.length >= 3) this._commit(pts);
    }
  }

  _onKey(e) {
    if (this.tool === "select") return;
    if (e.key === "Escape") {
      this.points = [];
      this._clearPreview();
      this.onDraftInfo?.(null);
      this.onCancel?.();
    } else if (e.key === "Enter" && this.shapeMode === "poly" && this.points.length >= 3) {
      this._commit([...this.points]);
    }
  }

  _commit(pts) {
    const tool = this.tool;
    this.points = [];
    this.hover = null;
    this._clearPreview();
    this.onDraftInfo?.(null);
    this.onFinishShape?.(tool, pts);
  }

  _clearPreview() {
    while (this.previewGroup.children.length) {
      const c = this.previewGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
  }

  _rebuildPreview() {
    this._clearPreview();
    const previewPts =
      this.shapeMode === "rect" && this.hover
        ? this._rectPoints(this.points[0], this.hover)
        : this.hover
          ? [...this.points, this.hover]
          : [...this.points];

    if (!previewPts.length) return;
    const color = TOOL_COLORS[this.tool] || 0x29b6f6;

    const lineVerts = previewPts.map((p) => new THREE.Vector3(p.x, 0.12, p.z));
    if (previewPts.length >= 3) lineVerts.push(lineVerts[0].clone());
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(lineVerts), new THREE.LineBasicMaterial({ color }));
    this.previewGroup.add(line);

    if (previewPts.length >= 3) {
      const shape = new THREE.Shape();
      shape.moveTo(previewPts[0].x, previewPts[0].z);
      for (let i = 1; i < previewPts.length; i++) shape.lineTo(previewPts[i].x, previewPts[i].z);
      shape.closePath();
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
      );
      mesh.rotation.x = Math.PI / 2;
      mesh.position.y = 0.08;
      this.previewGroup.add(mesh);

      const areaM2 = polygonAreaM2(previewPts);
      const info = { pointsCount: this.points.length, areaSqFt: Number((areaM2 * SQFT_PER_SQM).toFixed(0)) };
      if (this.shapeMode === "rect" && this.hover) {
        info.widthFt = Number((Math.abs(this.hover.x - this.points[0].x) * FEET_PER_METER).toFixed(1));
        info.depthFt = Number((Math.abs(this.hover.z - this.points[0].z) * FEET_PER_METER).toFixed(1));
      }
      this.onDraftInfo?.(info);
    }
  }

  dispose() {
    this.domElement.removeEventListener("pointerdown", this._onDown);
    this.domElement.removeEventListener("pointermove", this._onMove);
    this.domElement.removeEventListener("dblclick", this._onDbl);
    window.removeEventListener("keydown", this._onKey);
    this._clearPreview();
    this.scene.remove(this.previewGroup);
  }
}
