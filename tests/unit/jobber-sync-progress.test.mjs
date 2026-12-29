import assert from "node:assert/strict";
import test from "node:test";
import {
  JOBBER_SYNC_STAGES,
  shouldSkipStage,
  stageIndex,
} from "../../src/lib/jobber/sync-progress.js";
import {
  isJobberGraphqlMockEnabled,
  mockJobberGraphqlData,
} from "../../src/lib/jobber/mock-graphql.js";

test("Jobber sync stages are ordered for resume", () => {
  assert.equal(stageIndex("clients"), 0);
  assert.equal(stageIndex("jobs"), 1);
  assert.equal(shouldSkipStage("quotes", "clients"), true);
  assert.equal(shouldSkipStage("quotes", "quotes"), false);
  assert.equal(shouldSkipStage("quotes", "invoices"), false);
  assert.ok(JOBBER_SYNC_STAGES.includes("products"));
});

test("mock GraphQL fixtures cover CRM entities", () => {
  const prev = process.env.JOBBER_GRAPHQL_MOCK;
  const prevNode = process.env.NODE_ENV;
  process.env.JOBBER_GRAPHQL_MOCK = "1";
  process.env.NODE_ENV = "development";
  try {
    assert.equal(isJobberGraphqlMockEnabled(), true);
    assert.ok(
      mockJobberGraphqlData("query JobberClients { clients(").clients.nodes
        .length >= 1,
    );
    assert.ok(mockJobberGraphqlData("query JobberJobs { jobs(").jobs.nodes.length >= 1);
    assert.ok(
      mockJobberGraphqlData("query JobberQuotes { quotes(").quotes.nodes.length >=
        1,
    );
    assert.ok(
      mockJobberGraphqlData("query JobberInvoices { invoices(").invoices.nodes
        .length >= 1,
    );
  } finally {
    if (prev === undefined) delete process.env.JOBBER_GRAPHQL_MOCK;
    else process.env.JOBBER_GRAPHQL_MOCK = prev;
    if (prevNode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNode;
  }
});
