import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyClientToEstimateRow,
  clientPartyFieldsChanged,
  estimateRowMatchesClient,
  syncRelatedRecordsForClient,
} from "../../src/lib/client-related-sync.js";
import { ESTIMATE_NOTES_KIND, parseEstimateNotes } from "../../src/lib/estimate-notes.js";

describe("client-related-sync", () => {
  it("detects CRM party field changes", () => {
    assert.equal(
      clientPartyFieldsChanged({ name: "A" }, { name: "B" }),
      true,
    );
    assert.equal(
      clientPartyFieldsChanged({ name: "A", notes: "old" }, { name: "A", notes: "new" }),
      false,
    );
  });

  it("matches estimates by notes clientUuid even when the name is stale", () => {
    const row = {
      client_id: "99",
      client_name: "Old Name",
      notes: JSON.stringify({
        kind: ESTIMATE_NOTES_KIND,
        clientUuid: "client-1",
        noteText: "Scope",
      }),
    };
    assert.equal(
      estimateRowMatchesClient(row, {
        clientId: "client-1",
        previousName: "Old Name",
        currentName: "New Name",
      }),
      true,
    );
  });

  it("rewrites estimate notes and display name from the CRM client", () => {
    const next = applyClientToEstimateRow(
      {
        client_name: "Old Name",
        notes: JSON.stringify({
          kind: ESTIMATE_NOTES_KIND,
          noteText: "Scope",
          clientUuid: "client-1",
        }),
      },
      {
        id: "client-1",
        name: "New Name",
        email: "new@example.com",
        phone: "+15550001111",
        address: "10 Main",
        city: "Austin",
        state: "TX",
        zip_code: "78701",
        billing_same_as_service: true,
      },
    );
    assert.equal(next.client_name, "New Name");
    const parsed = parseEstimateNotes(next.notes);
    assert.equal(parsed.clientUuid, "client-1");
    assert.equal(parsed.clientEmail, "new@example.com");
    assert.match(parsed.address, /10 Main/);
  });

  it("fans out client name to jobs, invoices, and appointments", async () => {
    const store = {
      jobs: [{ id: "job-1", tenant_id: "t1", client_id: "c1", client_name: "Old" }],
      invoices: [
        {
          id: "inv-1",
          tenant_id: "t1",
          client_id: "c1",
          client_name: "Old",
          client_address: "",
        },
      ],
      contracts: [],
      appointments: [{ id: "apt-1", tenant_id: "t1", client: "Old" }],
      estimates: [
        {
          id: "est-1",
          tenant_id: "t1",
          client_id: null,
          client_name: "Old",
          notes: JSON.stringify({
            kind: ESTIMATE_NOTES_KIND,
            clientUuid: "c1",
            noteText: "Work",
          }),
        },
      ],
    };

    const report = await syncRelatedRecordsForClient({
      supabase: createMemorySupabase(store),
      tenantId: "t1",
      previousName: "Old",
      client: {
        id: "c1",
        name: "New Co",
        email: "new@example.com",
        phone: "555",
        address: "1 Oak",
        city: "Austin",
        state: "TX",
        zip_code: "78701",
        billing_same_as_service: true,
      },
    });

    assert.equal(report.jobs, 1);
    assert.equal(report.invoices, 1);
    assert.equal(report.appointments, 1);
    assert.equal(report.estimates, 1);
    assert.equal(report.errors.length, 0);
    assert.equal(store.jobs[0].client_name, "New Co");
    assert.equal(store.invoices[0].client_name, "New Co");
    assert.equal(store.appointments[0].client, "New Co");
    assert.equal(store.estimates[0].client_name, "New Co");
  });
});

function matchesFilters(row, filters) {
  return filters.every(([op, key, value]) => {
    if (op === "eq") return String(row[key] ?? "") === String(value ?? "");
    if (op === "is") {
      if (value === null) return row[key] == null;
      return row[key] === value;
    }
    if (op === "ilike") {
      const needle = String(value || "")
        .replaceAll("%", "")
        .toLowerCase();
      return String(row[key] || "")
        .toLowerCase()
        .includes(needle);
    }
    return true;
  });
}

function createMemorySupabase(store) {
  return {
    from(table) {
      const state = { action: "select", payload: null, filters: [] };
      const api = {
        select() {
          return api;
        },
        update(row) {
          state.action = "update";
          state.payload = row;
          return api;
        },
        eq(key, value) {
          state.filters.push(["eq", key, value]);
          return api;
        },
        is(key, value) {
          state.filters.push(["is", key, value]);
          return api;
        },
        ilike(key, value) {
          state.filters.push(["ilike", key, value]);
          return api;
        },
        then(resolve, reject) {
          try {
            const rows = store[table] || [];
            const matched = rows.filter((row) =>
              matchesFilters(row, state.filters),
            );
            if (state.action === "update") {
              for (const row of matched) {
                Object.assign(row, state.payload);
              }
              resolve({ data: matched.map((row) => ({ id: row.id })), error: null });
              return;
            }
            resolve({ data: matched, error: null });
          } catch (error) {
            reject(error);
          }
        },
      };
      return api;
    },
  };
}
