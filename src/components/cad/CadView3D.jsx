"use client";

import { useEffect, useRef } from "react";
import { buildExtrusionMeshes, sceneBoundsFromMeshes } from "@/lib/cad-geometry-3d";
import { patternSpec } from "@/lib/cad-house-materials";
import styles from "./studio/studio.module.css";

/**
 * Real Three.js orbit view of the same inch geometry (2D is source of truth).
 * Dynamically imports `three` so the CRM bundle stays light until 3D opens.
 */
export default function CadView3D({ geometry }) {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let renderer;
    let animationId = 0;
    let controls = null;
    let resizeObserver;

    (async () => {
      const THREE = await import("three");
      if (disposed) return;

      const meshes = buildExtrusionMeshes(geometry);
      const bounds = sceneBoundsFromMeshes(meshes);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#1b2a3d");

      const camera = new THREE.PerspectiveCamera(45, 1, 1, 100000);
      const span = bounds.span;
      camera.position.set(bounds.cx + span * 1.35, span * 1.05, bounds.cy + span * 1.35);
      camera.lookAt(bounds.cx, 0, bounds.cy);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(host.clientWidth || 800, host.clientHeight || 600);
      host.innerHTML = "";
      host.appendChild(renderer.domElement);

      const ambient = new THREE.AmbientLight(0xffffff, 0.95);
      scene.add(ambient);
      const sun = new THREE.DirectionalLight(0xffffff, 1.1);
      sun.position.set(span, span * 1.4, span * 0.4);
      scene.add(sun);

      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(span * 2.4, span * 2.4),
        new THREE.MeshStandardMaterial({ color: "#3b5236", roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(bounds.cx, -0.5, bounds.cy);
      scene.add(ground);

      const textureCache = new Map();
      const makePatternMap = (pattern, baseColor) => {
        const key = `${pattern}|${baseColor}`;
        if (textureCache.has(key)) return textureCache.get(key);
        if (typeof document === "undefined" || !pattern) {
          textureCache.set(key, null);
          return null;
        }
        const size = 64;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          textureCache.set(key, null);
          return null;
        }
        ctx.fillStyle = baseColor;
        ctx.fillRect(0, 0, size, size);
        ctx.strokeStyle = "rgba(0,0,0,0.22)";
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        if (pattern === "soldier") {
          for (let y = 0; y < size; y += 16) {
            ctx.strokeRect(1, y + 1, size - 2, 14);
          }
        } else if (pattern === "herringbone") {
          for (let y = 0; y < size; y += 16) {
            for (let x = 0; x < size; x += 16) {
              ctx.beginPath();
              ctx.moveTo(x, y + 8);
              ctx.lineTo(x + 8, y);
              ctx.lineTo(x + 16, y + 8);
              ctx.stroke();
            }
          }
        } else if (pattern === "running" || pattern === "field") {
          for (let y = 0; y < size; y += 12) {
            const offset = (y / 12) % 2 === 0 ? 0 : 10;
            for (let x = -10; x < size; x += 20) {
              ctx.strokeRect(x + offset, y + 1, 18, 10);
            }
          }
        } else if (pattern === "basket") {
          for (let y = 0; y < size; y += 16) {
            for (let x = 0; x < size; x += 16) {
              if (((x + y) / 16) % 2 === 0) ctx.fillRect(x, y, 16, 16);
              ctx.strokeRect(x, y, 16, 16);
            }
          }
        }
        const map = new THREE.CanvasTexture(canvas);
        map.wrapS = THREE.RepeatWrapping;
        map.wrapT = THREE.RepeatWrapping;
        map.colorSpace = THREE.SRGBColorSpace;
        textureCache.set(key, map);
        return map;
      };

      // Procedural siding / roofing textures from the shared recipes (same as the SVG patterns on the plan).
      const specCache = new Map();
      const makeSpecMap = (patternId, baseColor) => {
        const spec = patternSpec(patternId);
        if (!spec || typeof document === "undefined") return null;
        const key = `${patternId}|${baseColor}`;
        if (specCache.has(key)) return specCache.get(key);
        const px = 128;
        const canvas = document.createElement("canvas");
        canvas.width = px;
        canvas.height = px;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = baseColor;
        ctx.fillRect(0, 0, px, px);
        for (const op of spec.ops) {
          const tone = op.tone === "light" ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.32)";
          if (op.t === "l") {
            ctx.strokeStyle = tone;
            ctx.lineWidth = Math.max(1, (op.w || 1) * 1.1);
            ctx.beginPath();
            ctx.moveTo(op.x1 * px, op.y1 * px);
            ctx.lineTo(op.x2 * px, op.y2 * px);
            ctx.stroke();
          } else {
            ctx.fillStyle = tone;
            ctx.fillRect(op.x * px, op.y * px, op.w * px, op.h * px);
          }
        }
        const map = new THREE.CanvasTexture(canvas);
        map.wrapS = THREE.RepeatWrapping;
        map.wrapT = THREE.RepeatWrapping;
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        // plan/world units are inches: one tile = tileW x tileH inches
        map.repeat.set(1 / spec.tileW, 1 / spec.tileH);
        specCache.set(key, map);
        return map;
      };

      const group = new THREE.Group();
      for (const mesh of meshes) {
        const opacity = Number(mesh.opacity ?? 0.9);
        const roughness = Number(mesh.roughness ?? 0.7);
        const metalness = Number(mesh.metalness ?? 0.05);
        const mapScale = Math.max(4, Number(mesh.mapScale || 18));
        const specMap = makeSpecMap(mesh.pattern, mesh.color);
        const map = specMap || makePatternMap(mesh.pattern, mesh.color);
        if (map && !specMap) {
          map.repeat.set(Math.max(1, 48 / mapScale), Math.max(1, 48 / mapScale));
        }
        if (mesh.kind === "cylinder") {
          const geo = new THREE.CylinderGeometry(mesh.r, mesh.r, mesh.heightIn, 16);
          const mat = new THREE.MeshStandardMaterial({
            color: mesh.color,
            map: map || null,
            transparent: opacity < 0.999,
            opacity,
            roughness,
            metalness,
          });
          const obj = new THREE.Mesh(geo, mat);
          obj.position.set(mesh.cx, mesh.heightIn / 2, mesh.cy);
          group.add(obj);
          continue;
        }
        if (mesh.kind === "trimesh") {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.Float32BufferAttribute(mesh.positions, 3));
          if (specMap) {
            const uv = [];
            for (let i = 0; i < mesh.positions.length; i += 3) uv.push(mesh.positions[i], mesh.positions[i + 2]);
            geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
          }
          geo.computeVertexNormals();
          const mat = new THREE.MeshStandardMaterial({
            color: specMap ? "#ffffff" : mesh.color,
            map: specMap || null,
            transparent: opacity < 0.999,
            opacity,
            roughness,
            metalness,
            side: THREE.DoubleSide,
          });
          group.add(new THREE.Mesh(geo, mat));
          continue;
        }
        // Plan (x, y) -> world (x, z=y): the shape is built with -y because rotateX(-90deg) maps y -> -z.
        const shape2d = new THREE.Shape();
        mesh.points.forEach((p, i) => {
          if (i === 0) shape2d.moveTo(p.x, -p.y);
          else shape2d.lineTo(p.x, -p.y);
        });
        shape2d.closePath();
        const geo = new THREE.ExtrudeGeometry(shape2d, {
          depth: Math.max(0.5, mesh.heightIn),
          bevelEnabled: false,
        });
        // Extrude along +Z in local space; rotate so Z becomes world Y (up).
        geo.rotateX(-Math.PI / 2);
        if (mesh.baseIn) geo.translate(0, mesh.baseIn, 0);
        const mat = new THREE.MeshStandardMaterial({
          color: specMap ? "#ffffff" : mesh.color,
          map: map || null,
          transparent: opacity < 0.999,
          opacity,
          roughness,
          metalness,
        });
        const obj = new THREE.Mesh(geo, mat);
        group.add(obj);
      }
      scene.add(group);

      // Lightweight orbit (no OrbitControls dependency): drag + wheel.
      const state = {
        theta: Math.PI / 4,
        phi: Math.PI / 3.2,
        radius: span * 1.9,
        target: new THREE.Vector3(bounds.cx, 0, bounds.cy),
        dragging: false,
        lastX: 0,
        lastY: 0,
      };

      const placeCamera = () => {
        const sinPhi = Math.sin(state.phi);
        camera.position.set(
          state.target.x + state.radius * sinPhi * Math.cos(state.theta),
          state.target.y + state.radius * Math.cos(state.phi),
          state.target.z + state.radius * sinPhi * Math.sin(state.theta),
        );
        camera.lookAt(state.target);
      };
      placeCamera();

      const onPointerDown = (event) => {
        state.dragging = true;
        state.lastX = event.clientX;
        state.lastY = event.clientY;
        try { renderer.domElement.setPointerCapture?.(event.pointerId); } catch {}
      };
      const onPointerUp = (event) => {
        state.dragging = false;
        try { renderer.domElement.releasePointerCapture?.(event.pointerId); } catch {}
      };
      const onPointerMove = (event) => {
        if (!state.dragging) return;
        const dx = event.clientX - state.lastX;
        const dy = event.clientY - state.lastY;
        state.lastX = event.clientX;
        state.lastY = event.clientY;
        state.theta -= dx * 0.01;
        state.phi = Math.min(Math.PI * 0.48, Math.max(0.12, state.phi + dy * 0.01));
        placeCamera();
      };
      const onWheel = (event) => {
        event.preventDefault();
        state.radius = Math.min(span * 6, Math.max(span * 0.35, state.radius * (event.deltaY > 0 ? 1.08 : 0.92)));
        placeCamera();
      };

      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);
      renderer.domElement.addEventListener("pointermove", onPointerMove);
      renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
      controls = { onPointerDown, onPointerUp, onPointerMove, onWheel };

      const resize = () => {
        const w = host.clientWidth || 800;
        const h = host.clientHeight || 600;
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      resize();
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);

      const tick = () => {
        if (disposed) return;
        animationId = requestAnimationFrame(tick);
        renderer.render(scene, camera);
      };
      tick();
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(animationId);
      resizeObserver?.disconnect();
      if (renderer && controls) {
        renderer.domElement.removeEventListener("pointerdown", controls.onPointerDown);
        renderer.domElement.removeEventListener("pointerup", controls.onPointerUp);
        renderer.domElement.removeEventListener("pointermove", controls.onPointerMove);
        renderer.domElement.removeEventListener("wheel", controls.onWheel);
      }
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement?.parentNode === host) host.removeChild(renderer.domElement);
      }
      host.innerHTML = "";
    };
  }, [geometry]);

  return <div className={styles.view3d} data-testid="cad-view-3d" ref={hostRef} />;
}
