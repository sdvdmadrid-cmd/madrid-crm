/**
 * Keep denormalized client fields in jobs, estimates, invoices, contracts,
 * and appointments aligned with the CRM client row (one shared record).
 */

import {
  applyPartyFieldsToInvoiceRow,
  buildInvoicePartyDbFields,
} from "./invoice-party.js";
import { parseEstimateNotes, stringifyEstimateNotes } from "./estimate-notes.js";

const PARTY_KEYS = [
  "name",
  "email",
  "phone",
  "address",
  "city",
  "state",
  "zip_code",
  "billing_address",
  "billing_city",
  "billing_state",
  "billing_zip",
  "billing_same_as_service",
];

function toText(value) {
  return String(value ?? "").trim();
}

export function clientPartyFieldsChanged(previous = {}, next = {}) {
  return PARTY_KEYS.some(
    (key) => String(previous?.[key] ?? "") !== String(next?.[key] ?? ""),
  );
}

export function estimateRowMatchesClient(
  row = {},
  { clientId, previousName, currentName } = {},
) {
  const id = toText(clientId);
  const parsed = parseEstimateNotes(row.notes);
  if (id && toText(parsed.clientUuid) === id) return true;
  if (id && toText(row.client_id) === id) return true;
  const name = toText(row.client_name);
  if (previousName && name === toText(previousName)) return true;
  if (currentName && name === toText(currentName)) return true;
  return false;
}

export function applyClientToEstimateRow(row = {}, client = {}) {
  const parsed = parseEstimateNotes(row.notes);
  const party = buildInvoicePartyDbFields(client, {
    clientEmail: parsed.clientEmail,
  });
  return {
    ...row,
    client_name: toText(client.name) || toText(row.client_name),
    notes: stringifyEstimateNotes({
      address: toText(parsed.address) || party.property_address,
      noteText: parsed.noteText,
      serviceTitle: parsed.serviceTitle,
      clientUuid: toText(parsed.clientUuid) || toText(client.id),
      clientEmail: toText(parsed.clientEmail) || party.client_email,
      clientPhone: toText(parsed.clientPhone) || party.client_phone,
      requestedItems: parsed.requestedItems,
      audit: parsed.audit,
    }),
  };
}

async function updateWhere(supabase, table, tenantId, patch, applyFilters) {
  let query = supabase.from(table).update(patch).eq("tenant_id", tenantId);
  query = applyFilters(query);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

async function syncJobs(supabase, tenantId, client, previousName, nowIso) {
  const patch = {
    client_name: toText(client.name),
    updated_at: nowIso,
  };
  const byId = await updateWhere(supabase, "jobs", tenantId, patch, (query) =>
    query.eq("client_id", client.id),
  );
  let byName = [];
  const oldName = toText(previousName);
  if (oldName && oldName !== toText(client.name)) {
    byName = await updateWhere(
      supabase,
      "jobs",
      tenantId,
      { ...patch, client_id: client.id },
      (query) => query.eq("client_name", oldName).is("client_id", null),
    );
  }
  return new Set([...byId, ...byName].map((row) => row.id)).size;
}

async function syncInvoices(supabase, tenantId, client, previousName, nowIso) {
  const partyPatch = applyPartyFieldsToInvoiceRow(
    {
      client_name: toText(client.name),
      updated_at: nowIso,
    },
    client,
  );
  const byId = await updateWhere(
    supabase,
    "invoices",
    tenantId,
    partyPatch,
    (query) => query.eq("client_id", client.id),
  );
  let byName = [];
  const oldName = toText(previousName);
  if (oldName && oldName !== toText(client.name)) {
    byName = await updateWhere(
      supabase,
      "invoices",
      tenantId,
      partyPatch,
      (query) => query.eq("client_name", oldName).is("client_id", null),
    );
  }
  return new Set([...byId, ...byName].map((row) => row.id)).size;
}

async function syncContracts(supabase, tenantId, client, previousName, nowIso) {
  const patch = {
    client_name: toText(client.name),
    updated_at: nowIso,
  };
  const byId = await updateWhere(
    supabase,
    "contracts",
    tenantId,
    patch,
    (query) => query.eq("client_id", client.id),
  );
  let byName = [];
  const oldName = toText(previousName);
  if (oldName && oldName !== toText(client.name)) {
    byName = await updateWhere(
      supabase,
      "contracts",
      tenantId,
      { ...patch, client_id: client.id },
      (query) => query.eq("client_name", oldName).is("client_id", null),
    );
  }
  return new Set([...byId, ...byName].map((row) => row.id)).size;
}

async function syncAppointments(supabase, tenantId, client, previousName) {
  const target = toText(client.name);
  if (!target) return 0;
  const previous = toText(previousName);
  const matchName = previous && previous !== target ? previous : target;
  const rows = await updateWhere(
    supabase,
    "appointments",
    tenantId,
    { client: target },
    (query) => query.eq("client", matchName),
  );
  return rows.length;
}

async function fetchEstimateCandidates(supabase, tenantId, client, previousName) {
  const names = [
    ...new Set(
      [toText(previousName), toText(client.name)].filter(Boolean),
    ),
  ];
  const seen = new Map();

  const byId = await supabase
    .from("estimates")
    .select("id, client_id, client_name, notes")
    .eq("tenant_id", tenantId)
    .eq("client_id", client.id);
  if (byId.error) throw new Error(byId.error.message);
  for (const row of byId.data || []) seen.set(row.id, row);

  for (const name of names) {
    const byName = await supabase
      .from("estimates")
      .select("id, client_id, client_name, notes")
      .eq("tenant_id", tenantId)
      .eq("client_name", name);
    if (byName.error) throw new Error(byName.error.message);
    for (const row of byName.data || []) seen.set(row.id, row);
  }

  const byNotes = await supabase
    .from("estimates")
    .select("id, client_id, client_name, notes")
    .eq("tenant_id", tenantId)
    .ilike("notes", `%${client.id}%`);
  if (byNotes.error) throw new Error(byNotes.error.message);
  for (const row of byNotes.data || []) seen.set(row.id, row);

  return [...seen.values()];
}

async function syncEstimates(supabase, tenantId, client, previousName, nowIso) {
  const candidates = await fetchEstimateCandidates(
    supabase,
    tenantId,
    client,
    previousName,
  );
  const matches = candidates.filter((row) =>
    estimateRowMatchesClient(row, {
      clientId: client.id,
      previousName,
      currentName: client.name,
    }),
  );

  let updated = 0;
  for (const row of matches) {
    const next = applyClientToEstimateRow(row, client);
    const { error } = await supabase
      .from("estimates")
      .update({
        client_name: next.client_name,
        notes: next.notes,
        updated_at: nowIso,
      })
      .eq("tenant_id", tenantId)
      .eq("id", row.id);
    if (error) throw new Error(error.message);
    updated += 1;
  }
  return updated;
}

export async function syncRelatedRecordsForClient({
  supabase,
  tenantId,
  client,
  previousName = "",
} = {}) {
  const report = {
    jobs: 0,
    estimates: 0,
    invoices: 0,
    contracts: 0,
    appointments: 0,
    errors: [],
  };
  if (!supabase || !toText(tenantId) || !toText(client?.id)) return report;

  const nowIso = new Date().toISOString();
  const tasks = [
    ["jobs", () => syncJobs(supabase, tenantId, client, previousName, nowIso)],
    [
      "estimates",
      () => syncEstimates(supabase, tenantId, client, previousName, nowIso),
    ],
    [
      "invoices",
      () => syncInvoices(supabase, tenantId, client, previousName, nowIso),
    ],
    [
      "contracts",
      () => syncContracts(supabase, tenantId, client, previousName, nowIso),
    ],
    [
      "appointments",
      () => syncAppointments(supabase, tenantId, client, previousName),
    ],
  ];

  const results = await Promise.allSettled(tasks.map(([, run]) => run()));
  results.forEach((result, index) => {
    const key = tasks[index][0];
    if (result.status === "fulfilled") {
      report[key] = Number(result.value) || 0;
      return;
    }
    report.errors.push({
      table: key,
      message: result.reason?.message || String(result.reason),
    });
  });

  return report;
}
