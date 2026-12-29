import test from "node:test";
import assert from "node:assert/strict";
import { externalAiFallbackAllowed, isLoopbackAiUrl } from "../../src/lib/ollama-policy.js";
import { preferListedRecords } from "../../src/lib/local-ai-answer.js";
import { pickLocalModel } from "../../src/lib/local-ai-model.js";
import { isBrowseQuery } from "../../src/lib/workspace-agent/tools/browse-query.js";
import {
  buildHighImpactConfirmation,
  isHighImpactOperationsRequest,
  shouldRunOperationsAgent,
} from "../../src/lib/workspace-agent/operations-intent.js";
import { resolveDateRange } from "../../src/lib/workspace-agent/tools/date-range.js";

test("shouldRunOperationsAgent detects create estimate intent", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "Create an estimate for John Smith for spring cleanup",
      agentMode: true,
      pageId: "dashboard",
    }),
    true,
  );
});

test("shouldRunOperationsAgent skips website-only slash on builder", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "/audit",
      agentMode: true,
      pageId: "website_builder",
    }),
    false,
  );
});

test("shouldRunOperationsAgent runs ops slash on website builder", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "/invoice unpaid",
      agentMode: true,
      pageId: "website_builder",
    }),
    true,
  );
});

test("shouldRunOperationsAgent skips free-form website design chat on builder", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "hazlo a tu manera basado en el nombre de la compañía",
      agentMode: true,
      pageId: "website_builder",
    }),
    false,
  );
});

test("shouldRunOperationsAgent defaults to ops on general pages", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "What should I focus on today?",
      agentMode: true,
      pageId: "dashboard",
    }),
    true,
  );
});

test("shouldRunOperationsAgent requires agent mode", () => {
  assert.equal(
    shouldRunOperationsAgent({
      message: "Create an estimate for Jane",
      agentMode: false,
      pageId: "dashboard",
    }),
    false,
  );
});

test("high-impact invoice create requires confirmation", () => {
  assert.equal(
    isHighImpactOperationsRequest(
      "Create a final invoice for job Workflow Test for $1000",
    ),
    true,
  );
  assert.equal(isHighImpactOperationsRequest("show my unpaid invoices"), false);
  const plan = buildHighImpactConfirmation(
    "Create a final invoice for job Workflow Test for $1000",
  );
  assert.equal(plan.requiresConfirmation, true);
  assert.match(String(plan.answer || ""), /confirm|aplicar plan/i);
});

test("local workspace traffic stays on loopback unless fallback is authorized", () => {
  assert.equal(isLoopbackAiUrl("http://127.0.0.1:11434/v1"), true);
  assert.equal(isLoopbackAiUrl("http://localhost:11434/v1"), true);
  assert.equal(isLoopbackAiUrl("https://api.openai.com/v1"), false);
  assert.equal(externalAiFallbackAllowed({ AI_EXTERNAL_FALLBACK: "true" }), true);
  assert.equal(externalAiFallbackAllowed({ AI_EXTERNAL_FALLBACK: "" }), false);
  assert.equal(externalAiFallbackAllowed({}), false);
});

test("preferListedRecords replaces a schema explanation with names", () => {
  const answer = preferListedRecords(
    "es",
    [{ result: { ok: true, clients: [{ name: "Maria Lopez", city: "Austin" }] } }],
    "The provided JSON represents a list of lead records.",
  );
  assert.match(answer, /Maria Lopez/);
  assert.match(answer, /Esto es lo que hay/);
});

test("pickLocalModel uses the installed small model", () => {
  assert.equal(pickLocalModel(["qwen2.5:3b"], "qwen2.5:3b"), "qwen2.5:3b");
  assert.equal(pickLocalModel(["qwen2.5:7b"], "qwen2.5:3b"), "qwen2.5:7b");
  assert.equal(pickLocalModel(["llama3.2:3b"], "qwen2.5:3b"), null);
  assert.equal(pickLocalModel([], "qwen2.5:3b"), null);
});

test("isBrowseQuery treats list requests as recent records", () => {
  assert.equal(isBrowseQuery(""), true);
  assert.equal(isBrowseQuery("show my jobs"), true);
  assert.equal(isBrowseQuery("muéstrame los clientes"), true);
  assert.equal(isBrowseQuery("facturas sin pagar"), true);
  assert.equal(isBrowseQuery("Maria Lopez"), false);
  assert.equal(isBrowseQuery("Est Kanban"), false);
});

test("resolveDateRange defaults to this week", () => {
  const range = resolveDateRange({ range: "this_week" });
  assert.match(range.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(range.to, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(range.from <= range.to);
});

test("resolveDateRange accepts explicit from/to", () => {
  assert.deepEqual(
    resolveDateRange({ from: "2026-06-01", to: "2026-06-07" }),
    { from: "2026-06-01", to: "2026-06-07" },
  );
});
