import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogItemBelongsToTrade,
  catalogItemKind,
  companyPricingFromProfile,
  computeSimpleEstimateMarkup,
  mergeEstimateCatalog,
  tableHasLabor,
} from "../../src/lib/simple-estimate-table.js";

const templates = [
  { key: "concrete", label: "Concrete", catalogCategory: "Concrete" },
  { key: "plumbing", label: "Plumbing", catalogCategory: "Plumbing" },
];

test("hides catalog categories that do not belong to the selected trade", () => {
  assert.equal(
    catalogItemBelongsToTrade({ category: "Concrete" }, "concrete", templates),
    true,
  );
  assert.equal(
    catalogItemBelongsToTrade({ category: "Plumbing" }, "concrete", templates),
    false,
  );
  assert.equal(
    catalogItemBelongsToTrade({ category: "General" }, "concrete", templates),
    false,
  );
});

test("splits catalog materials from services and labor", () => {
  assert.equal(catalogItemKind({ name: "Ready-mix concrete" }), "material");
  assert.equal(catalogItemKind({ name: "Tree removal" }), "service");
  assert.equal(catalogItemKind({ name: "Labor — lawn crew" }), "labor");
});

test("detects labor already on the table so it is not added twice", () => {
  assert.equal(tableHasLabor([{ description: "Tree removal", unitPrice: 400 }]), false);
  assert.equal(
    tableHasLabor([{ description: "Labor — climb & cut", unitPrice: 50 }]),
    true,
  );
});

test("trade catalog hides other categories and still offers this trade's items", () => {
  const merged = mergeEstimateCatalog(
    "roofing",
    [
      { id: "1", name: "Lawn mow", category: "Lawn", priceMin: 40 },
      { id: "2", name: "Audit item", category: "Audit", priceMin: 100 },
    ],
    templates,
  );
  assert.equal(merged.some((row) => row.category === "Lawn"), false);
  assert.equal(merged.some((row) => row.category === "Audit"), false);
  assert.equal(merged.some((row) => /shingle/i.test(row.name)), true);
  const services = merged.filter((row) => catalogItemKind(row) !== "material");
  assert.equal(services.some((row) => /dumpster/i.test(row.name)), true);
  assert.equal(services.some((row) => /repair/i.test(row.name)), true);
  assert.equal(services.some((row) => /permit/i.test(row.name)), true);
  assert.equal(services.some((row) => /labor/i.test(row.name)), true);
  assert.equal(services.length > 1, true);
});

test("overhead and profit apply only when the company has them on", () => {
  const off = companyPricingFromProfile(
    { serviceCatalogPreferences: { overheadEnabled: false, profitEnabled: false } },
    { overheadPct: 12, profitPct: 18 },
  );
  assert.equal(off.overheadOn, false);
  assert.equal(off.profitOn, false);
  const markupOff = computeSimpleEstimateMarkup(100, off);
  assert.equal(markupOff.totalMarkup, 0);
  assert.equal(markupOff.markedPretax, 100);

  const on = companyPricingFromProfile(
    { serviceCatalogPreferences: {} },
    { overheadPct: 12, profitPct: 18 },
  );
  assert.equal(on.overheadOn, true);
  assert.equal(on.profitOn, true);
  const markupOn = computeSimpleEstimateMarkup(100, on);
  assert.equal(markupOn.overheadAmount, 12);
  assert.equal(markupOn.profitAmount, 20.16);
  assert.equal(markupOn.markedPretax, 132.16);
});
