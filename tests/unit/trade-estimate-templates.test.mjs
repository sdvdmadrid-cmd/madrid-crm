import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeConcreteTradeEstimate,
  computeDrywallTradeEstimate,
  computeTradeEstimate,
  cubicYardsFromSlab,
  listTradeEstimateTemplates,
  rebarLinearFeet,
} from "../../src/lib/trade-estimate-templates-core.js";
import {
  TRADE_ESTIMATE_TEMPLATE_KEYS,
  resolveTradeProfessionKey,
  tradeHasEstimateTemplate,
} from "../../src/lib/trade-profession.js";
import {
  applyOverheadAndProfit,
  customerDocumentServices,
  customerFacingServices,
  DEFAULT_OVERHEAD_PCT,
  DEFAULT_PROFIT_PCT,
  foldOverheadAndProfitLines,
  lineCostKind,
  spreadAmountAcrossLines,
  tradeUsesOutdoorVisual,
} from "../../src/lib/trade-estimate-pricing.js";
import { serializeEstimateBase } from "../../src/lib/estimate-serializer.js";
import {
  countVisibleSimpleFields,
  TRADE_SIMPLE_SCOPE_LAYOUT,
} from "../../src/lib/trade-estimate-simple-ui.js";
import {
  isAllowedNumericDraft,
  nextScopeNotesAfterCalculatorApply,
  resolveWizardInputsForCalculate,
  scopeNotesAfterTradeSwitch,
  wizardFieldDisplayValue,
} from "../../src/lib/trade-estimate-wizard-inputs.js";

const LANDING_PROFESSION_MAP = {
  Cleaning: "cleaning",
  "Construction & Contracting": "general",
  Electrical: "electrical",
  HVAC: "hvac",
  Handyman: "handyman",
  Landscaping: "landscaping_hardscaping",
  "Lawn Care": "lawn_care",
  Painting: "painting",
  Plumbing: "plumbing",
  Roofing: "roofing",
  "Tree Care": "tree_care",
  "Appliance repair": "appliance_repair",
  Carpentry: "carpentry",
  "Carpet cleaning": "carpet_cleaning",
  "Chimney sweeping": "chimney",
  "Commercial cleaning": "cleaning",
  Concrete: "concrete",
  Construction: "general",
  Demolition: "demolition",
  "Dog walking": "dog_walking",
  Drywall: "drywall",
  "Electrical contracting": "electrical",
  "Elevator maintenance": "elevator_maintenance",
  Excavation: "excavation",
  "Fencing services": "fencing",
  Flooring: "flooring",
  "Garage door services": "garage_door",
  "General contracting": "general",
  "Irrigation services": "irrigation",
  "Concierge services": "concierge",
  "Garbage removal": "junk_removal",
  "Semi hauling": "semi_hauling",
  "Lawn maintenance": "lawn_care",
  "Locksmith services": "locksmith",
  Paving: "paving",
  "Pest control": "pest_control",
  "Pool and hot tub services": "pool_spa",
  "Pressure washing": "pressure_washing",
  "Property maintenance": "property_maintenance",
  Remodeling: "remodeling",
  "Residential cleaning": "cleaning",
  Restoration: "restoration",
  "Snow removal": "snow_removal",
  "Tile installation": "tile",
  "Tree maintenance": "tree_care",
  "Well services": "well_services",
  "Window cleaning": "window_cleaning",
};

const FOREIGN_LINE_IDS = {
  lawn_care: ["concrete-ready-mix", "shingles", "drywall-sheets", "hvac-unit"],
  painting: ["concrete-ready-mix", "lawn-mow", "tile-material"],
  locksmith: ["shingles", "paving-asphalt", "pool-visit"],
  tile: ["flooring-material", "paint-trim", "concrete-ready-mix"],
  semi_hauling: ["dump-fees", "hauling", "junk-appliances", "junk-mattress", "excavation-haul", "paving-asphalt"],
  junk_removal: ["semi-haul-loads", "semi-haul-dump", "semi-haul-loaded-miles"],
};

describe("trade estimate templates", () => {
  it("resolves signup aliases to template trades", () => {
    assert.equal(resolveTradeProfessionKey("construction"), "general");
    assert.equal(resolveTradeProfessionKey("general_contractor"), "general");
    assert.equal(resolveTradeProfessionKey("other"), "general");
    assert.equal(resolveTradeProfessionKey("tree_service"), "tree_care");
    assert.equal(resolveTradeProfessionKey("semi_hauling"), "semi_hauling");
    assert.equal(resolveTradeProfessionKey("Semi hauling"), "semi_hauling");
    assert.equal(resolveTradeProfessionKey("semi-hauling"), "semi_hauling");
    assert.equal(resolveTradeProfessionKey("dump truck hauling"), "semi_hauling");
    assert.equal(resolveTradeProfessionKey("junk_removal"), "junk_removal");
    assert.equal(resolveTradeProfessionKey("garbage removal"), "junk_removal");
  });

  it("maps every landing profession name to a live template", () => {
    for (const [label, expected] of Object.entries(LANDING_PROFESSION_MAP)) {
      const key = resolveTradeProfessionKey(label);
      assert.equal(key, expected, `${label} -> ${key}`);
      assert.equal(tradeHasEstimateTemplate(label), true, label);
      assert.equal(TRADE_ESTIMATE_TEMPLATE_KEYS.has(expected), true, expected);
    }
  });

  it("exposes a calculator for every platform template trade", () => {
    const listed = listTradeEstimateTemplates().map((t) => t.key).sort();
    const expected = [...TRADE_ESTIMATE_TEMPLATE_KEYS].sort();
    assert.deepEqual(listed, expected);
    for (const key of expected) {
      assert.equal(tradeHasEstimateTemplate(key), true);
      const result = computeTradeEstimate(key, {});
      assert.equal(result.tradeKey, key);
      assert.ok(result.services.length >= 1, key);
      assert.ok(result.laborHours >= 0, key);
      assert.equal(
        result.services.some((s) => /^labor/i.test(s.id || "") || /^labor/i.test(s.name || "")),
        false,
        `${key} default quote has no labor line until hours are entered`,
      );
      assert.ok(result.subtotal > 0, key);
      assert.ok(result.grandTotal > result.jobCost, `${key} grand total includes markup`);
      assert.equal(result.overheadPct, DEFAULT_OVERHEAD_PCT, key);
      assert.equal(result.profitPct, DEFAULT_PROFIT_PCT, key);
      assert.ok(result.materialsTotal + result.servicesTotal + result.laborTotal > 0, key);
      assert.equal(
        Number((result.materialsTotal + result.servicesTotal + result.laborTotal).toFixed(2)),
        result.jobCost,
        `${key} job cost is materials + services + labor`,
      );
      assert.equal(
        result.services.some((s) => s.id === "overhead" || s.id === "profit-markup"),
        false,
        `${key} customer lines hide overhead/profit`,
      );
      assert.equal(
        result.services.some((s) => /overhead|profit\s*\/\s*markup/i.test(s.name || "")),
        false,
        `${key} customer line names`,
      );
      const lineSum = result.services.reduce((sum, row) => sum + Number(row.price || 0), 0);
      assert.equal(Number(lineSum.toFixed(2)), result.jobCost, `${key} entered-rate lines match job cost`);
      assert.equal(result.subtotal, result.grandTotal, `${key} quote subtotal includes overhead and profit`);
      const listedTpl = listTradeEstimateTemplates().find((t) => t.key === key);
      assert.ok(listedTpl.scopeModules.length >= 1, `${key} scope modules`);
      assert.ok(TRADE_SIMPLE_SCOPE_LAYOUT[key], `${key} simple layout`);
      assert.ok(countVisibleSimpleFields(key, listedTpl.defaultInputs) <= 10, `${key} simple field count`);
      assert.equal(listedTpl.defaultInputs.meshPricePerRoll ?? 120, listedTpl.defaultInputs.meshPricePerRoll ?? 120);
      if (key === "concrete") {
        assert.equal(listedTpl.defaultInputs.meshPricePerRoll, 120);
      }
    }
  });

  it("does not emit another trade's line ids", () => {
    for (const [trade, foreignIds] of Object.entries(FOREIGN_LINE_IDS)) {
      const result = computeTradeEstimate(trade, {});
      for (const id of foreignIds) {
        assert.equal(
          result.services.some((s) => s.id === id),
          false,
          `${trade} emitted ${id}`,
        );
      }
    }
    const lawn = computeTradeEstimate("lawn_care", {});
    assert.ok(lawn.services.some((s) => s.id === "lawn-mow"));
    const tile = computeTradeEstimate("tile", {});
    assert.ok(tile.services.some((s) => s.id === "tile-material"));
    const semi = computeTradeEstimate("semi_hauling", {});
    assert.equal(semi.tradeKey, "semi_hauling");
    assert.ok(semi.services.some((s) => s.id === "semi-haul-loads"));
    assert.equal(semi.services.some((s) => s.id === "labor-semi-driver"), false);
    const semiWithHours = computeTradeEstimate("semi_hauling", { laborHours: 4 });
    assert.ok(semiWithHours.services.some((s) => /labor/i.test(`${s.id} ${s.name}`)));
    assert.equal(semi.services.some((s) => /junk|appliance|mattress|excavation-haul|paving-asphalt/i.test(`${s.id} ${s.name}`)), false);
    const semiTpl = listTradeEstimateTemplates().find((t) => t.key === "semi_hauling");
    const semiLabels = (semiTpl.scopeModules || []).flatMap((mod) => (mod.fields || []).map((f) => f.label)).join(" ");
    assert.match(semiLabels, /Material/);
    assert.match(semiLabels, /Truck type/);
    assert.match(semiLabels, /Loads/);
    assert.match(semiLabels, /Loaded miles/);
    assert.equal(/Appliance|Mattress|Stair carries/i.test(semiLabels), false);
  });

  it("calculates cubic yards for a slab", () => {
    const cy = cubicYardsFromSlab({ lengthFt: 27, widthFt: 27, depthIn: 4 });
    assert.ok(cy > 8 && cy < 10);
  });

  it("computes concrete materials including rebar and mesh", () => {
    const result = computeConcreteTradeEstimate({
      lengthFt: 20,
      widthFt: 10,
      depthIn: 4,
      includeWireMesh: true,
    });
    assert.equal(result.tradeKey, "concrete");
    assert.ok(result.services.some((s) => s.id === "concrete-ready-mix"));
    assert.ok(result.services.some((s) => s.id === "rebar-grid"));
    assert.ok(result.services.some((s) => s.id === "wire-mesh"));
    assert.ok(result.laborHours > 0);
    assert.ok(result.subtotal > 0);
  });

  it("does not invent tree-care stump counts or hidden labor hours", () => {
    const blank = computeTradeEstimate("tree_care", {
      treeCount: 2,
      pruneCount: 1,
      avgHeightFt: 35,
      grindStumps: true,
      includeChipHaul: true,
      haulLoads: 1,
    });
    assert.equal(blank.services.some((s) => s.id === "stump-grind"), false);
    assert.equal(blank.services.some((s) => s.id === "labor-tree-climb"), false);
    assert.equal(blank.services.some((s) => s.id === "labor-tree"), false);
    assert.equal(
      blank.services.some((s) => Number(s.qty) === 6.53 || Number(s.qty) === 3.8),
      false,
    );

    const entered = computeTradeEstimate("tree_care", {
      treeCount: 2,
      pruneCount: 1,
      avgHeightFt: 35,
      grindStumps: true,
      stumpCount: 3,
      climbHours: 4,
      groundHours: 2,
      includeChipHaul: true,
      haulLoads: 1,
    });
    const stumps = entered.services.find((s) => s.id === "stump-grind");
    assert.equal(stumps?.qty, 3);
    assert.equal(entered.services.find((s) => s.id === "labor-tree-climb")?.qty, 4);
    assert.equal(entered.services.find((s) => s.id === "labor-tree")?.qty, 2);
  });

  it("uses entered labor hours instead of hidden derived hours", () => {
    const concrete = computeTradeEstimate("concrete", { laborHours: 5, laborRatePerHour: 65 });
    const labor = concrete.services.filter((s) => /labor/i.test(`${s.id} ${s.name}`));
    assert.equal(labor.length, 1);
    assert.equal(labor[0].qty, 5);
    assert.equal(
      concrete.services.some((s) => /form, base|pour & finish|saw control/i.test(s.name || "")),
      false,
    );
  });

  it("computes drywall sheet and consumable quantities", () => {
    const result = computeDrywallTradeEstimate({
      wallSqFt: 320,
      ceilingSqFt: 80,
    });
    assert.equal(result.tradeKey, "drywall");
    assert.ok(result.inputs.sheets >= 1);
    assert.ok(result.services.some((s) => s.id === "drywall-sheets"));
    assert.ok(result.services.some((s) => s.id === "joint-compound"));
  });

  it("roofing template uses shingle materials not concrete", () => {
    const roofing = computeTradeEstimate("roofing", { roofSqFt: 2000 });
    assert.ok(roofing.services.some((s) => s.id === "shingles"));
    assert.ok(!roofing.services.some((s) => s.id === "concrete-ready-mix"));
    assert.ok(!roofing.services.some((s) => s.id === "drywall-sheets"));
  });

  it("rebar LF increases with smaller spacing", () => {
    const wide = rebarLinearFeet({ lengthFt: 20, widthFt: 20, spacingIn: 18 });
    const tight = rebarLinearFeet({ lengthFt: 20, widthFt: 20, spacingIn: 12 });
    assert.ok(tight > wide);
  });

  it("applies overhead and profit on top of materials and labor", () => {
    const priced = applyOverheadAndProfit(
      {
        services: [
          { id: "mat", name: "Material", price: 100 },
          { id: "labor-job", name: "Labor — install", price: 50 },
        ],
      },
      { overheadPct: 10, profitPct: 20 },
    );
    assert.equal(priced.materialsTotal, 100);
    assert.equal(priced.servicesTotal, 0);
    assert.equal(priced.laborTotal, 50);
    assert.equal(priced.jobCost, 150);
    assert.equal(priced.overheadAmount, 15);
    assert.equal(priced.profitAmount, 33);
    assert.equal(priced.grandTotal, 198);
    assert.equal(priced.materialsTotal, 100);
    assert.equal(priced.laborTotal, 50);
    assert.equal(
      priced.services.some((s) => /overhead|profit/i.test(s.name || "")),
      false,
    );
    assert.equal(
      Number(priced.services.reduce((sum, row) => sum + Number(row.price || 0), 0).toFixed(2)),
      150,
    );
    assert.equal(priced.services[0].price, 100);
    assert.equal(priced.subtotal, 198);
  });

  it("keeps service work out of Materials and holds Labor at zero until hours are entered", () => {
    const tree = computeTradeEstimate("tree_care", {
      treeCount: 2,
      pruneCount: 1,
      avgHeightFt: 35,
      grindStumps: true,
      stumpCount: 0,
      climbHours: 0,
      groundHours: 0,
      includeChipHaul: true,
      haulLoads: 1,
    });
    assert.equal(tree.materialsTotal, 0);
    assert.equal(tree.servicesTotal, 2071.67);
    assert.equal(tree.laborTotal, 0);
    assert.equal(
      tree.costServices.every((row) => lineCostKind(row) === "service"),
      true,
    );
    assert.deepEqual(
      tree.costServices.map((row) => row.name),
      ["Tree removal", "Crown prune / thin", "Chip & haul debris"],
    );

    const roofing = computeTradeEstimate("roofing", {});
    assert.ok(roofing.materialsTotal > 0);
    assert.equal(roofing.servicesTotal, 525);
    assert.equal(roofing.laborTotal, 0);
    assert.deepEqual(
      roofing.costServices.filter((row) => lineCostKind(row) !== "material").map((row) => row.id),
      ["roof-dumpster"],
    );
    assert.ok(roofing.costServices.some((row) => row.id === "shingles"));

    const lawn = computeTradeEstimate("lawn_care", {});
    assert.equal(lawn.materialsTotal, 0);
    assert.ok(lawn.servicesTotal > 0);
    assert.equal(lawn.laborTotal, 0);
    assert.equal(
      lawn.costServices.every((row) => lineCostKind(row) === "service"),
      true,
    );
  });

  it("spreads leftover cents so baked lines equal the marked-up total", () => {
    const baked = spreadAmountAcrossLines(
      [
        { id: "a", name: "Shingles", qty: 3, price: 10.01 },
        { id: "b", name: "Labor — install", qty: 1, price: 5.01 },
      ],
      4.01,
    );
    const sum = baked.reduce((total, row) => total + Number(row.price || 0), 0);
    assert.equal(Number(sum.toFixed(2)), 19.03);
    assert.equal(baked[0].price + baked[1].price, 19.03);
  });

  it("folds stored overhead and profit lines without changing the line-item total", () => {
    const stored = [
      { id: "mat", name: "Material", qty: 1, unitPrice: 100, price: 100 },
      { id: "labor-job", name: "Labor — install", qty: 1, unitPrice: 50, price: 50 },
      { id: "overhead", name: "Overhead (10%)", qty: 1, unitPrice: 15, price: 15 },
      { id: "profit-markup", name: "Profit / markup (20%)", qty: 1, unitPrice: 33, price: 33 },
    ];
    const folded = foldOverheadAndProfitLines(stored);
    assert.equal(folded.length, 2);
    assert.equal(
      folded.some((s) => /overhead|profit/i.test(s.name || "")),
      false,
    );
    assert.equal(
      Number(folded.reduce((sum, row) => sum + Number(row.price || 0), 0).toFixed(2)),
      198,
    );

    const applied = customerFacingServices({
      services: stored,
      costServices: stored.slice(0, 2),
      overheadAmount: 15,
      profitAmount: 33,
    });
    assert.equal(
      applied.some((s) => /overhead|profit/i.test(`${s.name || ""} ${s.id || ""}`)),
      false,
    );

    const publicPayload = serializeEstimateBase({
      id: 821,
      items: stored,
      subtotal: 198,
      tax: 0,
      total: 198,
      status: "sent",
    });
    const customerLines = customerDocumentServices(
      publicPayload.services,
      publicPayload.subtotal,
    );
    assert.equal(
      customerLines.some((s) => /overhead|profit/i.test(s.name || "")),
      false,
    );
    assert.equal(publicPayload.subtotal, 198);
    assert.equal(publicPayload.total, 198);
    assert.equal(
      Number(customerLines.reduce((sum, row) => sum + Number(row.price || 0), 0).toFixed(2)),
      198,
    );
  });

  it("lets a contractor change overhead and profit on a trade quote", () => {
    const base = computeTradeEstimate("flooring", { overheadPct: 0, profitPct: 0 });
    const marked = computeTradeEstimate("flooring", { overheadPct: 12, profitPct: 18 });
    assert.equal(base.overheadAmount, 0);
    assert.equal(base.profitAmount, 0);
    assert.ok(marked.grandTotal > base.grandTotal);
    assert.ok(marked.overheadAmount > base.overheadAmount);
    assert.ok(marked.profitAmount > base.profitAmount);
    assert.equal(marked.subtotal, marked.grandTotal);
    assert.equal(base.subtotal, base.grandTotal);
  });

  it("hides Street View tools for indoor trades and keeps them for outdoor trades", () => {
    for (const key of ["flooring", "tile", "drywall", "painting", "carpet_cleaning", "cleaning", "appliance_repair"]) {
      assert.equal(tradeUsesOutdoorVisual(key), false, key);
    }
    for (const key of ["roofing", "landscaping_hardscaping", "concrete", "paving", "fencing", "pressure_washing", "semi_hauling"]) {
      assert.equal(tradeUsesOutdoorVisual(key), true, key);
    }
  });

  it("lists every platform template in the simple layout map", () => {
    for (const key of TRADE_ESTIMATE_TEMPLATE_KEYS) {
      assert.ok(TRADE_SIMPLE_SCOPE_LAYOUT[key], key);
    }
    assert.equal(Object.keys(TRADE_SIMPLE_SCOPE_LAYOUT).length, TRADE_ESTIMATE_TEMPLATE_KEYS.size);
  });

  it("keeps an empty number draft blank instead of snapping back to the template default", () => {
    const templates = listTradeEstimateTemplates();
    assert.equal(templates.length, TRADE_ESTIMATE_TEMPLATE_KEYS.size);
    const drafts = ["", "5", "5.", ".5"];
    for (const draft of drafts) {
      assert.equal(isAllowedNumericDraft(draft), true, draft);
    }

    // Prices with no usual amount start blank and add no line until entered.
    const startsBlank = new Set(["permitFee", "overweightFee", "pricePerTon", "pricePerCy"].map((key) => `semi_hauling.${key}`));
    let numberFieldCount = 0;
    for (const tpl of templates) {
      const inputs = { ...tpl.defaultInputs, laborRatePerHour: "", overheadPct: "", profitPct: "" };
      const numberKeys = new Set(["overheadPct", "profitPct"]);
      for (const mod of tpl.scopeModules || []) {
        for (const field of mod.fields || []) {
          if (field.type === "boolean" || field.type === "select") continue;
          numberKeys.add(field.key);
        }
      }
      for (const key of numberKeys) {
        numberFieldCount += 1;
        inputs[key] = "";
        assert.equal(
          wizardFieldDisplayValue(inputs, key),
          "",
          `${tpl.key}.${key} empty draft snapped back`,
        );
        assert.equal(
          String(tpl.defaultInputs[key] ?? "") === "",
          startsBlank.has(`${tpl.key}.${key}`),
          `${tpl.key}.${key} missing numeric default`,
        );
        const resolved = resolveWizardInputsForCalculate(inputs, tpl.defaultInputs);
        assert.equal(resolved[key], tpl.defaultInputs[key], `${tpl.key}.${key} calculate default`);
      }

      const laborDefault = tpl.defaultInputs.laborRatePerHour ?? tpl.defaultInputs.hourlyRate;
      const laborKey = tpl.defaultInputs.laborRatePerHour != null ? "laborRatePerHour" : "hourlyRate";
      const partial = { ...tpl.defaultInputs, [laborKey]: "5" };
      assert.equal(wizardFieldDisplayValue(partial, laborKey), "5", `${tpl.key} labor 5`);
      partial[laborKey] = "5.";
      assert.equal(wizardFieldDisplayValue(partial, laborKey), "5.", `${tpl.key} labor 5.`);
      partial[laborKey] = ".5";
      assert.equal(wizardFieldDisplayValue(partial, laborKey), ".5", `${tpl.key} labor .5`);
      partial[laborKey] = "";
      assert.equal(wizardFieldDisplayValue(partial, laborKey), "", `${tpl.key} labor cleared`);
      assert.ok(laborDefault != null, `${tpl.key} labor default`);
    }
    assert.ok(numberFieldCount > 40, "expected job, include, rate, overhead, and profit fields");

    const landscaping = listTradeEstimateTemplates().find((t) => t.key === "landscaping_hardscaping");
    assert.equal(landscaping.defaultInputs.laborRatePerHour, 50);
    const clearedLabor = resolveWizardInputsForCalculate(
      { ...landscaping.defaultInputs, laborRatePerHour: "" },
      landscaping.defaultInputs,
    );
    assert.equal(clearedLabor.laborRatePerHour, 50);
    const typedLabor = computeTradeEstimate("landscaping_hardscaping", {
      ...landscaping.defaultInputs,
      laborHours: 6,
      laborRatePerHour: 65,
    });
    const defaultLabor = computeTradeEstimate("landscaping_hardscaping", {
      ...landscaping.defaultInputs,
      laborHours: 6,
      laborRatePerHour: "",
    });
    assert.equal(
      defaultLabor.laborTotal,
      computeTradeEstimate("landscaping_hardscaping", {
        ...landscaping.defaultInputs,
        laborHours: 6,
      }).laborTotal,
    );
    assert.notEqual(typedLabor.laborTotal, defaultLabor.laborTotal);
  });

  it("multiplies landscaping crew men by entered labor hours at the typed rate", () => {
    const crew = computeTradeEstimate("landscaping_hardscaping", {
      includeMulch: true,
      mulchCy: 6,
      mulchPricePerCy: 55,
      men: 3,
      laborHours: 3,
      laborRatePerHour: 50,
      overheadPct: 12,
      profitPct: 18,
    });
    const labor = crew.services.find((row) => row.id === "labor-entered");
    assert.equal(labor?.qty, 9);
    assert.equal(labor?.unitPrice, 50);
    assert.equal(labor?.price, 450);
    assert.match(String(labor?.description || ""), /3 men × 3 hours = 9 hours/);
    assert.equal(crew.laborTotal, 450);
    assert.equal(crew.laborHours, 9);
    const lineSum = crew.services.reduce((sum, row) => sum + Number(row.price || 0), 0);
    assert.equal(Number(lineSum.toFixed(2)), crew.jobCost);
    assert.equal(crew.jobCost, 780);
    assert.equal(crew.overheadAmount, 93.6);
    assert.equal(crew.profitAmount, 157.25);
    assert.equal(crew.grandTotal, 1030.85);
    assert.equal(
      crew.services.some((row) => /overhead|profit/i.test(`${row.id} ${row.name}`)),
      false,
    );
  });

  it("omits landscaping labor when hours are zero and does not invent hours from quantities", () => {
    const blankHours = computeTradeEstimate("landscaping_hardscaping", {
      includeMulch: true,
      mulchCy: 6,
      sodSqFt: 800,
      includeSod: true,
      paverSqFt: 120,
      includePavers: true,
      men: 3,
      laborHours: 0,
      laborRatePerHour: 50,
    });
    assert.equal(
      blankHours.services.some((row) => /labor/i.test(`${row.id} ${row.name}`)),
      false,
    );
    assert.equal(blankHours.laborHours, 0);
    assert.equal(blankHours.laborTotal, 0);

    const hoursOnly = computeTradeEstimate("landscaping_hardscaping", {
      includeMulch: true,
      mulchCy: 6,
      men: 0,
      laborHours: 3,
      laborRatePerHour: 50,
    });
    const labor = hoursOnly.services.find((row) => row.id === "labor-entered");
    assert.equal(labor?.qty, 3);
    assert.equal(labor?.unitPrice, 50);
    assert.equal(labor?.price, 150);
  });

  it("keeps entered semi-hauling quantities and rates on the quote lines", () => {
    const result = computeTradeEstimate("semi_hauling", {
      loadCount: 2,
      loadedMiles: 10,
      emptyMiles: 10,
      cubicYards: 20,
      tons: 30,
      pricePerLoad: 285,
      loadedMilePrice: 4.25,
      emptyMilePrice: 2.75,
      dumpFeePerTon: 12,
      mobilizationFee: 185,
      includeSemiQuantity: true,
      includeSemiEmptyMiles: true,
      includeSemiDumpFees: true,
      includeSemiMinimum: true,
      includeSemiTravelTime: false,
      laborHours: 0,
      travelHours: 0,
    });
    const loads = result.services.find((row) => row.id === "semi-haul-loads");
    const loaded = result.services.find((row) => row.id === "semi-haul-loaded-miles");
    const empty = result.services.find((row) => row.id === "semi-haul-empty-miles");
    const dump = result.services.find((row) => row.id === "semi-haul-dump");
    const mobilization = result.services.find((row) => row.id === "semi-haul-mobilization");
    assert.equal(loads?.qty, 2);
    assert.equal(loads?.unitPrice, 285);
    assert.equal(loaded?.qty, 20);
    assert.equal(loaded?.unitPrice, 4.25);
    assert.match(String(loaded?.description || ""), /10 entered loaded mile/);
    assert.match(String(loaded?.description || ""), /2 load/);
    assert.equal(empty?.qty, 20);
    assert.equal(empty?.unitPrice, 2.75);
    assert.equal(dump?.qty, 30);
    assert.equal(dump?.unitPrice, 12);
    assert.equal(mobilization?.qty, 1);
    assert.equal(mobilization?.unitPrice, 185);
    assert.equal(result.services.some((row) => /travel|labor/i.test(`${row.id} ${row.name}`)), false);
    const lineSum = result.services.reduce((sum, row) => sum + Number(row.price || 0), 0);
    assert.equal(Number(lineSum.toFixed(2)), 1255);
    assert.equal(result.jobCost, 1255);
    assert.equal(result.overheadAmount, 150.6);
    assert.equal(result.profitAmount, 253.01);
    assert.equal(result.grandTotal, 1658.61);
    assert.equal(result.subtotal, 1658.61);
    const customerLines = customerDocumentServices(result.services, result.subtotal);
    assert.equal(
      customerLines.some((row) => /overhead|profit/i.test(`${row.id} ${row.name}`)),
      false,
    );
    assert.equal(
      Number(customerLines.reduce((sum, row) => sum + Number(row.price || 0), 0).toFixed(2)),
      1658.61,
    );
    const facing = customerFacingServices(result);
    assert.equal(facing.find((row) => row.id === "semi-haul-loads")?.unitPrice, 285);
    assert.equal(facing.find((row) => row.id === "semi-haul-dump")?.unitPrice, 12);
    assert.equal(facing.find((row) => row.id === "semi-haul-mobilization")?.unitPrice, 185);

    const typedRate = computeTradeEstimate("semi_hauling", {
      loadCount: 2,
      pricePerLoad: 310,
      includeSemiTravelTime: false,
    });
    assert.equal(typedRate.services.find((row) => row.id === "semi-haul-loads")?.unitPrice, 310);

    const blankRate = computeTradeEstimate("semi_hauling", {
      loadCount: 2,
      pricePerLoad: "",
      includeSemiTravelTime: false,
    });
    assert.equal(blankRate.services.find((row) => row.id === "semi-haul-loads")?.unitPrice, 285);

    const changed = computeTradeEstimate("semi_hauling", {
      loadCount: 3,
      loadedMiles: 12,
      emptyMiles: 10,
      cubicYards: 20,
      tons: 30,
      pricePerLoad: 285,
      loadedMilePrice: 4.25,
      emptyMilePrice: 2.75,
      dumpFeePerTon: 12,
      mobilizationFee: 185,
      includeSemiQuantity: true,
      includeSemiEmptyMiles: true,
      includeSemiDumpFees: true,
      includeSemiMinimum: true,
      includeSemiTravelTime: false,
    });
    assert.equal(changed.services.find((row) => row.id === "semi-haul-loads")?.qty, 3);
    assert.equal(changed.services.find((row) => row.id === "semi-haul-loaded-miles")?.qty, 36);
    assert.equal(changed.jobCost, 1635.5);
  });

  it("keeps semi-hauling travel time off until Include is on and hours are entered", () => {
    const defaults = computeTradeEstimate("semi_hauling", {});
    assert.equal(defaults.services.some((row) => /travel/i.test(`${row.id} ${row.name}`)), false);
    assert.equal(defaults.services.some((row) => row.id === "labor-semi-driver"), false);

    const hoursWithoutInclude = computeTradeEstimate("semi_hauling", {
      travelHours: 2,
      includeSemiTravelTime: false,
    });
    assert.equal(
      hoursWithoutInclude.services.some((row) => row.id === "labor-semi-travel"),
      false,
    );

    const includedNoHours = computeTradeEstimate("semi_hauling", {
      includeSemiTravelTime: true,
      travelHours: 0,
    });
    assert.equal(
      includedNoHours.services.some((row) => row.id === "labor-semi-travel"),
      false,
    );

    const entered = computeTradeEstimate("semi_hauling", {
      includeSemiTravelTime: true,
      travelHours: 1.67,
      laborRatePerHour: 42,
    });
    const travel = entered.services.find((row) => row.id === "labor-semi-travel");
    assert.equal(travel?.qty, 1.67);
    assert.equal(travel?.unitPrice, 42);
    assert.match(String(travel?.description || ""), /yard or shop to first load/i);
    assert.match(String(travel?.description || ""), /last unload back to the yard/i);
    assert.ok(entered.jobCost > defaults.jobCost);

    const junk = computeTradeEstimate("junk_removal", {});
    assert.equal(junk.services.some((row) => /travel|drive time/i.test(`${row.id} ${row.name}`)), false);
  });

  it("keeps tree-care entered quantities and rates on the quote lines", () => {
    const tree = computeTradeEstimate("tree_care", {
      treeCount: 2,
      pruneCount: 1,
      avgHeightFt: 30,
      treeRemovalPriceEach: 800,
      prunePriceEach: 275,
      includeChipHaul: true,
      haulLoads: 1,
      chipHaulPrice: 280,
      climbHours: 0,
      groundHours: 0,
      stumpCount: 0,
    });
    assert.equal(tree.services.find((row) => row.id === "tree-service")?.qty, 2);
    assert.equal(tree.services.find((row) => row.id === "tree-service")?.unitPrice, 800);
    const tall = computeTradeEstimate("tree_care", {
      treeCount: 2,
      avgHeightFt: 35,
      treeRemovalPriceEach: 650,
      climbHours: 0,
      groundHours: 0,
    });
    const removal = tall.services.find((row) => row.id === "tree-service");
    assert.equal(removal?.unitPrice, 758.33);
    assert.match(String(removal?.description || ""), /\$650/);
    assert.match(String(removal?.description || ""), /35 ft \/ 30 ft/);
    assert.equal(tree.services.find((row) => row.id === "tree-prune")?.unitPrice, 275);
    assert.equal(tree.services.find((row) => row.id === "chip-haul")?.unitPrice, 280);
    const facing = customerFacingServices(tree);
    assert.equal(facing.find((row) => row.id === "tree-service")?.unitPrice, 800);
  });

  it("replaces calculator scope notes when the trade changes", () => {
    const landscapeNotes = "Landscape scope: mulch 6 CY.";
    const concreteNotes = "Concrete flatwork 20×12 ft, 4\" slab.";
    assert.equal(scopeNotesAfterTradeSwitch(landscapeNotes, landscapeNotes), "");
    assert.equal(
      scopeNotesAfterTradeSwitch(`Keep this.\n\n${landscapeNotes}`, landscapeNotes),
      "Keep this.",
    );
    assert.equal(
      scopeNotesAfterTradeSwitch(`${landscapeNotes}\n\nKeep this.`, landscapeNotes),
      "Keep this.",
    );
    assert.equal(
      nextScopeNotesAfterCalculatorApply(landscapeNotes, landscapeNotes, concreteNotes),
      concreteNotes,
    );
  });
});
