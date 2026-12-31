import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCatalogRowsForTrade,
  computeTradeEstimate,
  listTradeEstimateTemplates,
} from "../../src/lib/trade-estimate-templates-core.js";
import { customerDocumentServices, isLaborService, lineCostKind } from "../../src/lib/trade-estimate-pricing.js";
import { CREW_TRADES, suggestedQuantities } from "../../src/lib/trade-estimate-entered-qty.js";
import {
  countVisibleSimpleFields,
  isFieldShown,
  TRADE_SIMPLE_SCOPE_LAYOUT,
} from "../../src/lib/trade-estimate-simple-ui.js";
import { hasExactTradeUiLabel, tradeUiLineDetail } from "../../src/lib/trade-ui-i18n.js";
import { TRADE_OPTIONS } from "../../src/lib/trade-estimate-options.js";
import {
  refreshSuggestedInputs,
  wizardInputsForCalculate,
} from "../../src/lib/trade-estimate-wizard-inputs.js";

const TEMPLATES = listTradeEstimateTemplates();
const template = (key) => TEMPLATES.find((tpl) => tpl.key === key);
const cents = (n) => Math.round(Number(n) * 100);
const sum = (rows) => rows.reduce((total, row) => total + cents(row.price), 0) / 100;
const line = (result, id) => result.services.find((row) => row.id === id);
const laborLines = (result) => result.services.filter(isLaborService);
const signature = (row) => `${row.id}|${row.qty}|${row.unitPrice}|${row.price}`;

/** Fields that show but do not change the price, with the reason. */
const NO_PRICE_EFFECT = {
  "dog_walking.minutesPerWalk": "describes the walk; walks are priced per visit",
};

/** Lines that are a percentage of other lines, so they move with them. */
const PERCENT_LINES = new Set(["semi-haul-fuel", "semi-haul-night"]);

/** Options that check on with nothing entered, so no work is invented. */
const STARTS_EMPTY = new Set([
  "tree_care.grindStumps",
  "semi_hauling.includeSemiHourly",
  "semi_hauling.includeSemiTravelTime",
  "semi_hauling.includeSemiLoadOut",
]);

const isPriceField = (tpl, key) => /\$/.test(tpl.inputFields.find((field) => field.key === key)?.label || "");

function priceModes(tpl) {
  const shown = tpl.scopeModules.flatMap((mod) => mod.fields).find((field) => field.key === "priceBy");
  return shown ? shown.options.map((option) => option.value) : [null];
}

/**
 * Everything included and nothing left at zero, so each field can matter.
 * Suggested quantities are left out so they keep following the job size.
 */
function everythingOn(tpl, mode) {
  const inputs = { ...tpl.defaultInputs };
  for (const key of Object.keys(suggestedQuantities(tpl.key, inputs))) delete inputs[key];
  for (const [key, value] of Object.entries(inputs)) {
    // A price of 0 is left alone so it shows up as a field that does nothing.
    if (value === "" || (value === 0 && !isPriceField(tpl, key))) inputs[key] = 2;
    if (value === false) inputs[key] = true;
  }
  for (const mod of tpl.scopeModules) if (mod.enableKey) inputs[mod.enableKey] = true;
  if (mode) inputs.priceBy = mode;
  // The extra-dog price only applies from the second dog.
  if (tpl.key === "dog_walking") inputs.dogCount = 2;
  // Entering dumpsters suggests no separate haul; keep both to test both rates.
  if (tpl.key === "demolition") inputs.debrisCy = 12;
  return inputs;
}

function eachMode(run) {
  for (const tpl of TEMPLATES) for (const mode of priceModes(tpl)) run(tpl, mode, mode ? `${tpl.key} (${mode})` : tpl.key);
}

function assertTotalsAgree(result, label) {
  assert.equal(sum(result.services), result.jobCost, `${label} line sum`);
  const overhead = cents(result.jobCost * 0.12) / 100;
  const profit = cents((result.jobCost + overhead) * 0.18) / 100;
  assert.equal(result.overheadAmount, overhead, `${label} overhead`);
  assert.equal(result.profitAmount, profit, `${label} profit`);
  assert.equal(cents(result.grandTotal), cents(result.jobCost + overhead + profit), `${label} total`);
  assert.equal(result.subtotal, result.grandTotal, `${label} subtotal`);
  assert.equal(
    result.services.some((row) => /overhead|profit/i.test(`${row.id} ${row.name}`)),
    false,
    `${label} names overhead or profit`,
  );
}

function assertNoEmptyLines(result, label) {
  for (const row of result.services) {
    assert.ok(row.qty > 0 && row.unitPrice > 0 && row.price > 0, `${label} empty line ${row.id}`);
  }
}

describe("every estimate template", () => {
  it("has one definition per field, unique modules and unique flags", () => {
    assert.equal(TEMPLATES.length, 40);
    for (const tpl of TEMPLATES) {
      const layout = TRADE_SIMPLE_SCOPE_LAYOUT[tpl.key];
      const known = new Set(tpl.inputFields.map((field) => field.key));
      for (const mod of layout) {
        for (const field of mod.fields) {
          assert.ok(known.has(field.key), `${tpl.key}.${field.key} has no field definition`);
          assert.notEqual(tpl.defaultInputs[field.key], undefined, `${tpl.key}.${field.key} has no default`);
          if (field.showWhen) {
            assert.notEqual(tpl.defaultInputs[field.showWhen.key], undefined, `${tpl.key}.${field.key} condition`);
          }
        }
      }
      const ids = layout.map((mod) => mod.id);
      const flags = layout.map((mod) => mod.enableKey).filter(Boolean);
      assert.equal(new Set(ids).size, ids.length, `${tpl.key} module ids`);
      assert.equal(new Set(flags).size, flags.length, `${tpl.key} include flags`);
      assert.equal(new Set(tpl.inputFields.map((f) => f.key)).size, tpl.inputFields.length, `${tpl.key} duplicate fields`);
      for (const item of TRADE_OPTIONS[tpl.key] || []) {
        if (item.into) assert.ok(ids.includes(item.into), `${tpl.key} option target ${item.into}`);
      }
      const visible = countVisibleSimpleFields(tpl.key, tpl.defaultInputs);
      assert.ok(visible >= 2 && visible <= 10, `${tpl.key} shows ${visible} fields`);
    }
  });

  it("changes the quote when any visible number changes", () => {
    let checked = 0;
    const dead = [];
    eachMode((tpl, mode, label) => {
      const inputs = everythingOn(tpl, mode);
      const before = computeTradeEstimate(tpl.key, inputs).grandTotal;
      const seen = new Set();
      for (const mod of tpl.scopeModules) {
        for (const field of mod.fields) {
          if (field.type !== "number" || seen.has(field.key) || !isFieldShown(field.showWhen, inputs)) continue;
          seen.add(field.key);
          const current = inputs[field.key] ?? tpl.defaultInputs[field.key];
          const after = computeTradeEstimate(tpl.key, { ...inputs, [field.key]: current * 2 + 10 }).grandTotal;
          if (NO_PRICE_EFFECT[`${tpl.key}.${field.key}`]) assert.equal(after, before, `${label}.${field.key}`);
          else if (after === before) dead.push(`${label}.${field.key}`);
          checked += 1;
        }
      }
    });
    assert.deepEqual(dead, [], "fields that do not change the quote");
    assert.ok(checked > 600, `${checked} fields checked`);
  });

  it("never emits a zero line or forces a quantity that was not entered", () => {
    eachMode((tpl, mode, label) => {
      assertNoEmptyLines(computeTradeEstimate(tpl.key, mode ? { priceBy: mode } : {}), label);
      const full = everythingOn(tpl, mode);
      assertNoEmptyLines(computeTradeEstimate(tpl.key, full), `${label} everything on`);
      const zeroed = { ...full };
      for (const field of tpl.inputFields) if (field.type === "number") zeroed[field.key] = 0;
      assert.deepEqual(computeTradeEstimate(tpl.key, zeroed).services, [], `${label} all zero`);
    });
  });

  it("never adds a $0 line from a checked option or an entered quantity", () => {
    const zeroPrices = [];
    const uncharged = [];
    const startsEmpty = new Set();
    eachMode((tpl, mode, label) => {
      const quote = (inputs) => {
        const result = computeTradeEstimate(tpl.key, { ...(mode ? { priceBy: mode } : {}), ...inputs });
        assertNoEmptyLines(result, label);
        for (const row of customerDocumentServices(result.services, result.subtotal)) {
          assert.ok(row.qty > 0 && row.unitPrice > 0 && row.price > 0, `${label} customer line ${row.id}`);
        }
        return result;
      };
      const plain = quote({});
      for (const mod of tpl.scopeModules) {
        const included = mod.enableKey ? { [mod.enableKey]: true } : {};
        const before = quote(included);
        if (mod.enableKey && !tpl.defaultInputs[mod.enableKey] && before.grandTotal <= plain.grandTotal) {
          startsEmpty.add(`${tpl.key}.${mod.enableKey}`);
        }
        for (const field of mod.fields) {
          if (field.type !== "number" || tpl.defaultInputs[field.key] !== 0) continue;
          if (isPriceField(tpl, field.key)) zeroPrices.push(`${label}.${field.key}`);
          else if (isFieldShown(field.showWhen, { ...tpl.defaultInputs, ...included, ...(mode ? { priceBy: mode } : {}) })) {
            // Large enough to pass rounding up to whole sheets or rolls.
            const after = quote({ ...included, [field.key]: 100 });
            if (after.grandTotal <= before.grandTotal) uncharged.push(`${label}.${field.key}`);
          }
        }
      }
    });
    assert.deepEqual(zeroPrices, [], "prices that start at $0");
    assert.deepEqual(uncharged, [], "quantities that add nothing when entered");
    assert.deepEqual(startsEmpty, STARTS_EMPTY, "options that add nothing when checked");
  });

  it("shows no labor line until hours are entered", () => {
    eachMode((tpl, mode, label) => {
      const result = computeTradeEstimate(tpl.key, mode ? { priceBy: mode } : {});
      assert.deepEqual(laborLines(result), [], label);
      assert.equal(result.laborTotal, 0, label);
      assert.equal(result.laborHours, 0, label);
    });
  });

  it("removes only a module's own lines when Include is turned off", () => {
    eachMode((tpl, mode, label) => {
      const inputs = everythingOn(tpl, mode);
      const on = computeTradeEstimate(tpl.key, inputs).services;
      const onLines = new Set(on.map(signature));
      for (const mod of tpl.scopeModules.filter((item) => item.enableKey)) {
        const off = computeTradeEstimate(tpl.key, { ...inputs, [mod.enableKey]: false }).services;
        assert.ok(off.length < on.length, `${label} ${mod.id} removed nothing`);
        for (const row of off) {
          if (PERCENT_LINES.has(row.id)) continue;
          assert.ok(onLines.has(signature(row)), `${label} turning off ${mod.id} changed ${row.id}`);
        }
      }
    });
  });

  it("adds up to the total with overhead then profit", () => {
    eachMode((tpl, mode, label) => {
      assertTotalsAgree(computeTradeEstimate(tpl.key, mode ? { priceBy: mode } : {}), label);
      assertTotalsAgree(
        computeTradeEstimate(tpl.key, { ...everythingOn(tpl, mode), overheadPct: 12, profitPct: 18 }),
        `${label} everything on`,
      );
    });
  });

  it("classifies every added option as material or service, never labor", () => {
    for (const tpl of TEMPLATES) {
      const rows = computeTradeEstimate(tpl.key, everythingOn(tpl, null)).services.filter((row) => row.id.startsWith("opt-"));
      const expected = (TRADE_OPTIONS[tpl.key] || []).flatMap((item) => item.lines);
      assert.equal(rows.length, expected.length, `${tpl.key} option lines`);
      for (const row of rows) {
        const option = expected.find((item) => row.id === `opt-${tpl.key}-${item.key}`);
        assert.equal(lineCostKind(row), option.kind, row.id);
      }
    }
  });

  it("gives the catalog named rows with a price for every trade", () => {
    for (const tpl of TEMPLATES) {
      const rows = buildCatalogRowsForTrade(tpl.key);
      assert.ok(rows.length >= 1, tpl.key);
      for (const row of rows) assert.ok(row.name && row.priceMin > 0, `${tpl.key} ${row.name}`);
    }
  });

  it("falls back to the default when Price by is not one of the choices", () => {
    const result = computeTradeEstimate("carpet_cleaning", { priceBy: "nonsense" });
    assert.equal(line(result, "carpet-extract")?.price, 252);
  });
});

describe("no double charge between unit prices and crew hours", () => {
  it("drops the size price when the crew is priced by the hour", () => {
    const crew = { priceBy: "hour", men: 2, laborHours: 4, laborRatePerHour: 50 };
    for (const [key, unitLine] of [
      ["cleaning", "cleaning-general"],
      ["demolition", "demo-tear-out"],
      ["window_cleaning", "window-panes"],
      ["snow_removal", "snow-plow"],
    ]) {
      const hourly = computeTradeEstimate(key, crew);
      assert.equal(line(hourly, unitLine), undefined, key);
      assert.equal(hourly.laborTotal, 400, key);
      const sized = computeTradeEstimate(key, { ...crew, priceBy: template(key).defaultInputs.priceBy });
      assert.ok(line(sized, unitLine), key);
      assert.equal(sized.laborTotal, 0, key);
    }
  });
});

describe("suggested quantities stay visible and editable", () => {
  it("follows the job size until the contractor types a quantity", () => {
    const tpl = template("fencing");
    const sized = refreshSuggestedInputs("fencing", { ...tpl.defaultInputs, fenceLf: "200" }, tpl.defaultInputs, new Set(["fenceLf"]));
    assert.equal(sized.postCount, 26);
    const typed = refreshSuggestedInputs(
      "fencing",
      { ...sized, postCount: "30", fenceLf: "80" },
      tpl.defaultInputs,
      new Set(["fenceLf", "postCount"]),
    );
    assert.equal(typed.postCount, "30");
    assert.equal(wizardInputsForCalculate("fencing", typed, tpl.defaultInputs).postCount, "30");
    const cleared = { ...typed, postCount: "" };
    assert.equal(wizardInputsForCalculate("fencing", cleared, tpl.defaultInputs).postCount, 11);
  });

  it("sizes demolition debris from the area and does not haul it twice", () => {
    assert.equal(line(computeTradeEstimate("demolition", { demoSqFt: 600 }), "demo-haul")?.qty, 18);
    const dumpsters = computeTradeEstimate("demolition", { demoSqFt: 600, dumpsterCount: 2 });
    assert.equal(line(dumpsters, "demo-haul"), undefined);
    assert.equal(line(dumpsters, "demo-dumpster")?.price, 1150);
    const both = computeTradeEstimate("demolition", { demoSqFt: 600, dumpsterCount: 2, debrisCy: 5 });
    assert.equal(line(both, "demo-haul")?.qty, 5);
  });

  it("keeps a typed zero at zero", () => {
    const result = computeTradeEstimate("fencing", { postCount: 0 });
    assert.equal(line(result, "fence-posts"), undefined);
    assert.equal(line(result, "fence-concrete"), undefined);
  });
});

describe("shared calculator bugs", () => {
  it("HVAC line set, disconnect and condensate follow their Include", () => {
    const ids = ["hvac-lineset", "hvac-disconnect", "hvac-condensate"];
    const off = computeTradeEstimate("hvac", { linesetLf: 30, disconnectCount: 2, condensateLf: 15 });
    for (const id of ids) assert.equal(line(off, id), undefined, id);
    const on = computeTradeEstimate("hvac", { includeHvacHookup: true, linesetLf: 30, disconnectCount: 2, condensateLf: 15 });
    assert.deepEqual(ids.map((id) => line(on, id)?.qty), [30, 2, 15]);
  });

  it("appliance count drives the appliance repair quote", () => {
    const three = computeTradeEstimate("appliance_repair", { applianceCount: 3 });
    assert.equal(line(three, "appliance-diagnostic")?.qty, 3);
    assert.equal(line(three, "appliance-diagnostic")?.price, 267);
  });

  it("general contractor dumpsters and permits and carpentry trim are charged", () => {
    const general = computeTradeEstimate("general", { dumpsterCount: 3, permitFee: 600 });
    assert.equal(line(general, "dumpster")?.price, 1650);
    assert.equal(line(general, "permits")?.price, 600);
    assert.equal(line(general, "dump-fees-gc"), undefined);
    assert.equal(line(computeTradeEstimate("general", { extraDumpLoads: 2 }), "dump-fees-gc")?.price, 440);
    assert.equal(line(computeTradeEstimate("general", { includeSubs: true }), "opt-general-hvacSub")?.price, 2500);
    assert.equal(line(computeTradeEstimate("carpentry", { trimLf: 100 }), "carpentry-trim")?.price, 240);
  });

  it("tree care prices climbers and ground men separately", () => {
    const tree = computeTradeEstimate("tree_care", { climbers: 1, climbHours: 4, men: 2, groundHours: 3, laborRatePerHour: 100 });
    assert.equal(line(tree, "labor-tree-climb")?.price, 400);
    assert.equal(line(tree, "labor-tree")?.price, 600);
    assert.match(line(tree, "labor-tree").description, /2 men × 3 hours = 6 hours/);
    assert.match(line(tree, "labor-tree-climb").description, /1 man × 4 hours = 4 hours/);
  });

  it("semi hauling charges no dump fee when no tons are entered", () => {
    assert.equal(line(computeTradeEstimate("semi_hauling", { tons: 0 }), "semi-haul-dump"), undefined);
  });
});

describe("Spanish and Polish calculator wording", () => {
  it("has a whole-phrase translation for every label, choice and line name", () => {
    const wording = new Set();
    eachMode((tpl, mode) => {
      wording.add(tpl.label);
      for (const mod of tpl.scopeModules) {
        wording.add(mod.label);
        for (const field of mod.fields) {
          wording.add(field.label);
          for (const option of field.options || []) wording.add(option.label);
        }
      }
      for (const inputs of [mode ? { priceBy: mode } : {}, everythingOn(tpl, mode)]) {
        for (const row of computeTradeEstimate(tpl.key, inputs).services) wording.add(row.name);
      }
    });
    const semi = template("semi_hauling").inputFields;
    const choices = (key) => semi.find((field) => field.key === key).options.map((option) => option.value);
    for (const materialType of choices("materialType")) {
      for (const truckType of choices("truckType")) {
        for (const row of computeTradeEstimate("semi_hauling", { materialType, truckType }).services) wording.add(row.name);
      }
    }
    for (const lang of ["es", "pl"]) {
      assert.deepEqual([...wording].filter((text) => !hasExactTradeUiLabel(text, lang)), [], lang);
    }
  });

  it("shows only translated crew math under a line, never an English detail", () => {
    const crew = "3 men × 3 hours = 9 hours";
    assert.equal(tradeUiLineDetail(crew, "en"), crew);
    assert.equal(tradeUiLineDetail(crew, "es"), "3 hombres × 3 horas = 9 horas");
    assert.equal(tradeUiLineDetail("Chip, drag. 1 man × 1 hour = 1 hour", "es"), "1 hombre × 1 hora = 1 hora");
    assert.equal(tradeUiLineDetail(crew, "pl"), "3 osoby × 3 godz. = 9 godz.");
    assert.equal(tradeUiLineDetail("150 LF × 6 ft", "es"), "");
  });
});

describe("David's acceptance list", () => {
  it("acceptance 1: roofing charges the dumpsters entered", () => {
    const result = computeTradeEstimate("roofing", { dumpsterCount: 2 });
    assert.equal(line(result, "roof-dumpster")?.qty, 2);
    assert.equal(line(result, "roof-dumpster")?.price, 1050);
    assert.equal(result.grandTotal, 7584.45);
  });

  it("acceptance 2: painting charges the trim LF entered", () => {
    const result = computeTradeEstimate("painting", { trimLf: 100 });
    assert.equal(line(result, "paint-trim")?.qty, 100);
    assert.equal(line(result, "paint-trim")?.price, 180);
    assert.equal(result.grandTotal, 1188.12);
  });

  it("acceptance 3: carpet cleaning charges the stairs entered", () => {
    const result = computeTradeEstimate("carpet_cleaning", { stairFlights: 2 });
    assert.equal(line(result, "carpet-stairs")?.qty, 2);
    assert.equal(line(result, "carpet-stairs")?.price, 56);
    assert.equal(result.grandTotal, 407.05);
  });

  it("acceptance 4: 400 sq ft of demolition quotes the demolition and debris haul", () => {
    const result = computeTradeEstimate("demolition", { demoSqFt: 400 });
    assert.equal(line(result, "demo-tear-out")?.price, 1400);
    assert.equal(line(result, "demo-haul")?.price, 504);
    assert.equal(result.grandTotal, 2715.89);
  });

  it("acceptance 5: the default cleaning quote prices the cleaning itself", () => {
    const result = computeTradeEstimate("cleaning", {});
    assert.equal(line(result, "cleaning-general")?.qty, 1800);
    assert.equal(line(result, "cleaning-general")?.price, 108);
    assert.equal(line(result, "cleaning-bathrooms")?.price, 30);
    assert.equal(line(result, "cleaning-bedrooms")?.price, 24);
    assert.equal(result.grandTotal, 260.36);
  });

  it("acceptance 6: a default fence is quoted with visible, editable posts", () => {
    const posts = template("fencing").scopeModules[0].fields.find((field) => field.key === "postCount");
    assert.equal(posts?.label, "Posts");
    assert.equal(template("fencing").defaultInputs.postCount, 20);
    const result = computeTradeEstimate("fencing", {});
    assert.equal(line(result, "fence-posts")?.qty, 20);
    assert.equal(line(result, "fence-posts")?.price, 440);
    assert.equal(result.grandTotal, 4870.1);
    assert.equal(line(computeTradeEstimate("fencing", { postCount: 24 }), "fence-posts")?.qty, 24);
  });

  it("acceptance 7: men x hours x rate works on every crew trade", () => {
    const hoursKey = { handyman: "serviceHours", property_maintenance: "visitHours", tree_care: "groundHours" };
    assert.equal(CREW_TRADES.size, 33);
    for (const key of CREW_TRADES) {
      const tpl = template(key);
      const hours = hoursKey[key] || "laborHours";
      const byHour = priceModes(tpl).includes("hour") ? { priceBy: "hour" } : {};
      const shown = tpl.scopeModules
        .filter((mod) => !mod.enableKey)
        .flatMap((mod) => mod.fields)
        .filter((field) => isFieldShown(field.showWhen, { ...tpl.defaultInputs, ...byHour }));
      assert.equal(shown.filter((field) => field.key === "men").length, 1, `${key} Men field`);
      assert.equal(shown.filter((field) => field.key === hours).length, 1, `${key} one hours field`);

      const crew = computeTradeEstimate(key, { ...byHour, men: 3, [hours]: 3, laborRatePerHour: 50 });
      const labor = laborLines(crew);
      assert.equal(labor.length, 1, key);
      assert.deepEqual([labor[0].qty, labor[0].unitPrice, labor[0].price], [9, 50, 450], key);
      assert.match(labor[0].description, /3 men × 3 hours = 9 hours/, key);

      for (const men of ["", 0]) {
        const alone = laborLines(computeTradeEstimate(key, { ...byHour, men, [hours]: 3, laborRatePerHour: 50 }));
        assert.equal(alone[0]?.price, 150, `${key} blank or 0 men counts as 1`);
      }
    }
  });

  it("acceptance 8: handyman, appliance repair, concierge and property maintenance start with 0 hours", () => {
    for (const [key, hours] of [
      ["handyman", "serviceHours"],
      ["appliance_repair", "laborHours"],
      ["concierge", "hoursPerVisit"],
      ["property_maintenance", "visitHours"],
    ]) {
      assert.equal(template(key).defaultInputs[hours], 0, key);
      const result = computeTradeEstimate(key, {});
      assert.deepEqual(laborLines(result), [], key);
      assert.equal(result.laborTotal, 0, key);
      assert.ok(result.grandTotal > 0, key);
    }
  });
});
