import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { assertIsolated } from "file:///C:/Users/sdvdm/madrid-app/scripts/isolated-env.mjs";
import { applyCommand } from "../../src/lib/studio-v2/document/commands.js";
import { serializeForRevision } from "../../src/lib/studio-v2/document/migrate-v1.js";
import {
  createBuilding,
  createEmptyDocument,
  createHardscape,
  createStructure,
  PROVENANCE,
} from "../../src/lib/studio-v2/document/schema.js";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";

const BASE = "http://localhost:3010";
const ORIGIN = "http://localhost:3010";

const patioPts = [
  { x: -2.8, z: 5.05 },
  { x: 3.4, z: 5.05 },
  { x: 3.4, z: 9.25 },
  { x: -2.8, z: 9.25 },
];

function sampleDoc() {
  let doc = createEmptyDocument({
    buildings: [
      createBuilding({
        id: "house-1",
        name: "Casa estimada",
        widthM: 12.2,
        depthM: 7.9,
        provenance: PROVENANCE.ESTIMATED,
        isMassingOnly: true,
      }),
    ],
  });
  doc = applyCommand(doc, {
    type: "ADD_HARDSCAPE",
    hardscape: createHardscape({
      id: "patio-1",
      kind: "patio",
      materialId: "paver-running-bond",
      points: patioPts,
    }),
  });
  doc = applyCommand(doc, {
    type: "ADD_STRUCTURE",
    structure: createStructure({
      id: "wall-1",
      kind: "retaining_wall",
      heightM: 0.52,
      thicknessM: 0.34,
      points: [
        { x: -2.6, z: 9.95 },
        { x: 3.6, z: 9.95 },
        { x: 3.6, z: 12.65 },
      ],
    }),
  });
  return doc;
}

function quantityRows(lines) {
  return (lines || [])
    .map((line) => ({
      label: String(line.label || ""),
      qty: Number(line.qty),
      unit: String(line.unit || ""),
    }))
    .sort((a, b) => `${a.label}|${a.unit}|${a.qty}`.localeCompare(`${b.label}|${b.unit}|${b.qty}`));
}

function documentQuantityRows(doc) {
  const takeoff = computeTakeoff(doc);
  return quantityRows([...(takeoff.buildingLines || []), ...(takeoff.landscapeLines || [])]);
}

function cookieHeader(response) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

function loadIsolated() {
  const result = assertIsolated("C:/Users/sdvdm/madrid-app");
  assert.equal(result.ok, true, "isolated env must be local-only");
  const url = result.isolated.get("NEXT_PUBLIC_SUPABASE_URL") || "";
  assert.match(url, /^http:\/\/127\.0\.0\.1:54321$/);
  return result.isolated;
}

async function login(email, password) {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `login failed for ${email}: ${body.error || response.status}`);
  const cookie = cookieHeader(response);
  assert.ok(cookie, "login must set a session cookie");
  return cookie;
}

async function api(cookie, path, { method = "GET", body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie,
      origin: ORIGIN,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

async function passwordGrant(isolated, email, password) {
  const response = await fetch(`${isolated.get("NEXT_PUBLIC_SUPABASE_URL")}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: isolated.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const json = await response.json();
  assert.equal(response.status, 200, "local password grant failed");
  assert.ok(json.access_token);
  return json.access_token;
}

async function restTakeoffs(isolated, token, drawingId) {
  const response = await fetch(
    `${isolated.get("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1/cad_takeoffs?drawing_id=eq.${drawingId}&select=label,qty,unit,tenant_id,revision_id`,
    {
      headers: {
        apikey: isolated.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
        authorization: `Bearer ${token}`,
      },
    },
  );
  const json = await response.json();
  return { status: response.status, json };
}

function sql(query) {
  return execFileSync(
    "docker",
    ["exec", "supabase_db_fieldbase", "psql", "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", query],
    { encoding: "utf8" },
  ).trim();
}

test("studio V2 takeoffs persist, reopen, update, and stay tenant-isolated", async () => {
  const isolated = loadIsolated();
  const adminEmail = isolated.get("DEV_ADMIN_EMAIL");
  const adminPassword = isolated.get("DEV_ADMIN_PASSWORD");
  const ownerEmail = isolated.get("DEV_SUPERADMIN_EMAIL");
  const ownerPassword = isolated.get("DEV_SUPERADMIN_PASSWORD");
  assert.ok(adminEmail && adminPassword && ownerEmail && ownerPassword);

  const health = await fetch(`${BASE}/api/cad/drawings`);
  assert.equal(health.status, 401);

  const adminCookie = await login(adminEmail, adminPassword);
  const ownerCookie = await login(ownerEmail, ownerPassword);

  const v1 = await api(adminCookie, "/api/cad/drawings", {
    method: "POST",
    body: { title: "V1 patio takeoff regression", templateKey: "patio_12x12" },
  });
  assert.equal(v1.status, 201, v1.json.error);
  const v1Area = (v1.json.data.takeoffs || []).find((line) => line.unit === "sq_ft");
  assert.equal(Number(v1Area?.qty), 144);
  const v1Get = await api(adminCookie, `/api/cad/drawings/${v1.json.data.id}`);
  assert.equal(v1Get.status, 200);
  assert.equal(Number((v1Get.json.data.takeoffs || []).find((line) => line.unit === "sq_ft")?.qty), 144);
  assert.ok((v1Get.json.data.takeoffs || []).some((line) => Array.isArray(line.source_shape_ids) && line.source_shape_ids.length > 0));

  const doc = sampleDoc();
  const created = await api(adminCookie, "/api/cad/drawings", {
    method: "POST",
    body: { title: "Studio V2 takeoff persistence", geometry: serializeForRevision(doc) },
  });
  assert.equal(created.status, 201, created.json.error);
  const drawingId = created.json.data.id;
  const firstRevisionId = created.json.data.currentRevisionId;
  assert.deepEqual(quantityRows(created.json.data.takeoffs), documentQuantityRows(doc));

  const reopened = await api(adminCookie, `/api/cad/drawings/${drawingId}`);
  assert.equal(reopened.status, 200);
  assert.deepEqual(quantityRows(reopened.json.data.takeoffs), documentQuantityRows(doc));
  assert.equal(reopened.json.data.takeoffs.find((line) => Number(line.qty) === 29.2 && line.unit === "ln_ft")?.qty != null, true);
  assert.equal(Number(reopened.json.data.takeoffs.find((line) => /bloques/.test(line.label))?.qty), 67);
  assert.equal(Number(reopened.json.data.takeoffs.find((line) => /tapas/.test(line.label))?.qty), 22);
  assert.equal(Number(reopened.json.data.takeoffs.find((line) => /grava/.test(line.label))?.qty), 2.99);
  for (const row of reopened.json.data.takeoffs) {
    assert.equal("points" in row, false);
    assert.equal("geometry" in row, false);
    assert.equal("meta" in row, false);
    assert.deepEqual(row.source_shape_ids, []);
  }

  const repeated = await api(adminCookie, `/api/cad/drawings/${drawingId}/revisions`, {
    method: "POST",
    body: { geometry: serializeForRevision(doc) },
  });
  assert.equal(repeated.status, 200, repeated.json.error);
  const repeatedGet = await api(adminCookie, `/api/cad/drawings/${drawingId}`);
  assert.deepEqual(quantityRows(repeatedGet.json.data.takeoffs), documentQuantityRows(doc));
  assert.equal(repeatedGet.json.data.takeoffs.length, documentQuantityRows(doc).length);
  assert.notEqual(repeatedGet.json.data.currentRevisionId, firstRevisionId);

  const updatedDoc = applyCommand(doc, {
    type: "UPDATE_STRUCTURE",
    id: "wall-1",
    patch: {
      points: [
        { x: 0, z: 0 },
        { x: 4.064, z: 0 },
      ],
    },
  });
  const updated = await api(adminCookie, `/api/cad/drawings/${drawingId}/revisions`, {
    method: "POST",
    body: { geometry: serializeForRevision(updatedDoc) },
  });
  assert.equal(updated.status, 200, updated.json.error);
  const updatedGet = await api(adminCookie, `/api/cad/drawings/${drawingId}`);
  assert.deepEqual(quantityRows(updatedGet.json.data.takeoffs), documentQuantityRows(updatedDoc));
  assert.notEqual(Number(updatedGet.json.data.takeoffs.find((line) => /bloques/.test(line.label))?.qty), 67);
  assert.equal(updatedGet.json.data.takeoffs.some((line) => Number(line.qty) === 67 && /bloques/.test(line.label)), false);

  const currentRevisionId = updatedGet.json.data.currentRevisionId;
  const currentCount = Number(
    sql(
      `select count(*) from public.cad_takeoffs where drawing_id = '${drawingId}' and revision_id = '${currentRevisionId}'`,
    ),
  );
  const duplicateLabels = Number(
    sql(
      `select count(*) from (select label, qty, unit, count(*) from public.cad_takeoffs where drawing_id = '${drawingId}' and revision_id = '${currentRevisionId}' group by label, qty, unit having count(*) > 1) d`,
    ),
  );
  const tenantMismatch = Number(
    sql(
      `select count(*) from public.cad_takeoffs t join public.cad_drawings d on d.id = t.drawing_id where t.drawing_id = '${drawingId}' and t.tenant_id <> d.tenant_id`,
    ),
  );
  assert.equal(currentCount, documentQuantityRows(updatedDoc).length);
  assert.equal(duplicateLabels, 0);
  assert.equal(tenantMismatch, 0);

  const foreignGet = await api(ownerCookie, `/api/cad/drawings/${drawingId}`);
  assert.equal(foreignGet.status, 404);
  const foreignSave = await api(ownerCookie, `/api/cad/drawings/${drawingId}/revisions`, {
    method: "POST",
    body: { geometry: serializeForRevision(doc) },
  });
  assert.equal(foreignSave.status, 404);

  const adminJwt = await passwordGrant(isolated, adminEmail, adminPassword);
  const ownerJwt = await passwordGrant(isolated, ownerEmail, ownerPassword);
  const ownRows = await restTakeoffs(isolated, adminJwt, drawingId);
  assert.equal(ownRows.status, 200);
  assert.ok(Array.isArray(ownRows.json) && ownRows.json.length > 0);
  const foreignRows = await restTakeoffs(isolated, ownerJwt, drawingId);
  assert.equal(foreignRows.status, 200);
  assert.deepEqual(foreignRows.json, []);

  const anon = await fetch(
    `${isolated.get("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1/cad_takeoffs?drawing_id=eq.${drawingId}&select=label,qty,unit`,
    { headers: { apikey: isolated.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") } },
  );
  assert.ok(anon.status === 401 || anon.status === 403 || (anon.status === 200 && (await anon.json()).length === 0));
});
