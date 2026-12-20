#!/usr/bin/env node
/**
 * Repeatable offline CSP-safe GLTF/GLB ingestion utility for FieldBase Studio V2.
 * Converts any commercial or CC0 3D asset (.glb / .gltf) into unpacked
 * lod0/lod0.gltf + .bin + .webp and lod1/lod1.gltf + .bin + .webp so Three.js
 * GLTFLoader never performs blob: fetches blocked by next.config.mjs CSP.
 *
 * Usage:
 *   node scripts/studio-v2-ingest-model.mjs <input.glb|gltf> <species-id> [lod0Tris=16000] [lod1Tris=4000]
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const [inputArg, speciesId, tris0Arg = "16000", tris1Arg = "4000"] = process.argv.slice(2);
if (!inputArg || !speciesId) {
  console.error("Usage: node scripts/studio-v2-ingest-model.mjs <input.glb|gltf> <species-id> [lod0Tris] [lod1Tris]");
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
const tris0 = Math.max(500, Number(tris0Arg) || 16000);
const tris1 = Math.max(200, Number(tris1Arg) || 4000);
const outBase = path.resolve("public", "studio-v2", "assets", "models", speciesId);

function countGltfTriangles(gltfPath) {
  if (!gltfPath.endsWith(".gltf")) return 0;
  const j = JSON.parse(fs.readFileSync(gltfPath, "utf8"));
  let tris = 0;
  for (const m of j.meshes || []) {
    for (const p of m.primitives || []) {
      if (p.indices !== undefined && j.accessors?.[p.indices]) tris += j.accessors[p.indices].count / 3;
      else if (p.attributes?.POSITION !== undefined && j.accessors?.[p.attributes.POSITION]) tris += j.accessors[p.attributes.POSITION].count / 3;
    }
  }
  return Math.round(tris);
}

const rawTris = countGltfTriangles(inputPath) || 120000;
const r0 = Math.min(1, Math.max(0.001, tris0 / rawTris));
const r1 = Math.min(r0 * 0.45, Math.max(0.0004, tris1 / rawTris));

for (const [lvl, ratio, texSize] of [["lod0", r0, 512], ["lod1", r1, 256]]) {
  const dir = path.join(outBase, lvl);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const outGltf = path.join(dir, `${lvl}.gltf`);
  const cmd = `npx --yes @gltf-transform/cli optimize "${inputPath}" "${outGltf}" --compress false --simplify true --simplify-ratio ${ratio.toFixed(5)} --simplify-error 0.5 --texture-compress webp --texture-size ${texSize}`;
  execSync(cmd, { stdio: "inherit" });
}

console.log(`Ingested ${speciesId} -> ${outBase}`);
console.log(`  lod0: ${countGltfTriangles(path.join(outBase, "lod0", "lod0.gltf"))} tris`);
console.log(`  lod1: ${countGltfTriangles(path.join(outBase, "lod1", "lod1.gltf"))} tris`);
console.log("Remember to add the species entry to public/studio-v2/assets/manifest.json and LICENSES.txt.");
