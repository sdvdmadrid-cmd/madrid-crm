/**
 * 3D selection, TransformControls gizmo (buildings & plants), and draggable vertex handles
 * for reshaping patios, walkways, driveways, and planting beds.
 */
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";

export class SelectionController {
  constructor(camera, domElement, scene, orbitControls, { onSelect, onCommitTransform, onCommitVertex }) {
    this.camera = camera;
    this.domElement = domElement;
    this.scene = scene;
    this.orbit = orbitControls;
    this.onSelect = onSelect;
    this.onCommitTransform = onCommitTransform;
    this.onCommitVertex = onCommitVertex;

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.groundMesh = null;
    this.sampleHeight = () => 0;
    this.pointerDownPos = { x: 0, y: 0 };
    this.isDraggingGizmo = false;
    this.dragVertex = null; // { kind, id, index }

    this.gizmo = new TransformControls(camera, domElement);
    this.gizmo.setSize(0.75);
    this.gizmo.showY = false;
    this.gizmoHelper = this.gizmo.getHelper();
    this.scene.add(this.gizmoHelper);

    this.gizmo.addEventListener("dragging-changed", (e) => {
      this.isDraggingGizmo = e.value;
      this.orbit.enabled = !e.value;
      if (!e.value && this.attachedObj && this.attachedSel) {
        this.onCommitTransform?.(this.attachedSel, this.attachedObj);
      }
    });

    this.boxHelper = new THREE.BoxHelper(new THREE.Object3D(), 0x29b6f6);
    this.boxHelper.visible = false;
    this.scene.add(this.boxHelper);

    this.vertexGroup = new THREE.Group();
    this.vertexGroup.name = "vertex-handles";
    this.scene.add(this.vertexGroup);

    this.attachedObj = null;
    this.attachedSel = null;
    this.enabled = true;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    domElement.addEventListener("pointerdown", this._onPointerDown);
    domElement.addEventListener("pointermove", this._onPointerMove);
    domElement.addEventListener("pointerup", this._onPointerUp);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.clearGizmo();
    }
  }

  setMode(mode) {
    const m = mode === "rotate" ? "rotate" : "translate";
    this.gizmo.setMode(m);
    if (m === "rotate") {
      this.gizmo.showX = false;
      this.gizmo.showY = true;
      this.gizmo.showZ = false;
    } else {
      this.gizmo.showX = true;
      this.gizmo.showY = false;
      this.gizmo.showZ = true;
    }
  }

  clearGizmo() {
    this.gizmo.detach();
    this.attachedObj = null;
    this.attachedSel = null;
    this.boxHelper.visible = false;
    this._clearVertices();
  }

  _clearVertices() {
    while (this.vertexGroup.children.length) {
      const c = this.vertexGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
  }

  syncSelection(selection, objectMap, doc) {
    this.clearGizmo();
    if (!this.enabled || !selection) return;

    const key = selection.kind === "opening" ? `building:${selection.buildingId}` : `${selection.kind}:${selection.id}`;
    const obj = objectMap.get(key);
    if (!obj) return;

    if (selection.kind === "building" || selection.kind === "plant") {
      this.attachedObj = obj;
      this.attachedSel = selection;
      this.gizmo.attach(obj);
      this.setMode(this.gizmo.getMode());
    }

    if (selection.kind === "hardscape" || selection.kind === "bed") {
      const list = selection.kind === "hardscape" ? doc.hardscapes : doc.beds;
      const item = list?.find((x) => x.id === selection.id);
      if (item?.points?.length) {
        item.points.forEach((pt, idx) => {
          const handle = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 12, 12),
            new THREE.MeshBasicMaterial({ color: 0x00e5ff, depthTest: false }),
          );
          handle.position.set(pt.x, this.sampleHeight(pt.x, pt.z) + 0.2, pt.z);
          handle.renderOrder = 999;
          handle.userData.vertexHandle = { kind: selection.kind, id: selection.id, index: idx };
          this.vertexGroup.add(handle);
        });
      }
    }

    try {
      this.boxHelper.setFromObject(obj);
      this.boxHelper.visible = true;
    } catch {
      this.boxHelper.visible = false;
    }
  }

  _ndc(e) {
    const r = this.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  _onPointerDown(e) {
    if (!this.enabled || e.button !== 0) return;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };

    // Check vertex handles first
    if (this.vertexGroup.children.length) {
      this.raycaster.setFromCamera(this._ndc(e), this.camera);
      const hits = this.raycaster.intersectObjects(this.vertexGroup.children, false);
      if (hits.length) {
        this.dragVertex = hits[0].object.userData.vertexHandle;
        this.dragHandleObj = hits[0].object;
        this.orbit.enabled = false;
        return;
      }
    }
  }

  _onPointerMove(e) {
    if (!this.dragVertex || !this.dragHandleObj) return;
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hit = new THREE.Vector3();
    let hitPoint = null;
    if (this.groundMesh) {
      const hits = this.raycaster.intersectObject(this.groundMesh, false);
      if (hits.length) hitPoint = hits[0].point;
    } else if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      hitPoint = hit;
    }
    if (hitPoint) {
      this.dragHandleObj.position.set(hitPoint.x, this.sampleHeight(hitPoint.x, hitPoint.z) + 0.2, hitPoint.z);
    }
  }

  _onPointerUp(e) {
    if (this.dragVertex && this.dragHandleObj) {
      const { kind, id, index } = this.dragVertex;
      const p = this.dragHandleObj.position;
      this.dragVertex = null;
      this.dragHandleObj = null;
      this.orbit.enabled = true;
      this.onCommitVertex?.(kind, id, index, p.x, p.z);
      return;
    }

    if (!this.enabled || e.button !== 0 || this.isDraggingGizmo) return;
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 5) return; // Ignore orbit drags

    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hits = this.raycaster.intersectObjects(this.pickRoots || [], true);
    for (const hit of hits) {
      let cur = hit.object;
      while (cur) {
        if (cur.userData?.studio) {
          this.onSelect?.(cur.userData.studio);
          return;
        }
        cur = cur.parent;
      }
    }
    this.onSelect?.(null);
  }

  setPickRoots(roots) {
    this.pickRoots = roots;
  }

  dispose() {
    this.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.domElement.removeEventListener("pointermove", this._onPointerMove);
    this.domElement.removeEventListener("pointerup", this._onPointerUp);
    this.clearGizmo();
    this.gizmo.dispose();
    this.scene.remove(this.gizmoHelper);
    this.scene.remove(this.boxHelper);
    this.scene.remove(this.vertexGroup);
  }
}
