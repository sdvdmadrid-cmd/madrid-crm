import test from "node:test";
import assert from "node:assert/strict";
import {
  assistantMissingModelMessage,
  detectAssistantLanguage,
} from "../../src/lib/workspace-agent/assistant-language.js";
import {
  explainCalculatorFromSnapshot,
  isCalculatorExplainQuestion,
  isQuestionOnlyMessage,
} from "../../src/lib/workspace-agent/calculator-explain.js";

test("Spanish hours question is detected without accents", () => {
  assert.equal(
    detectAssistantLanguage("como esta calculando las horas aqui ?", "en"),
    "es",
  );
  assert.equal(isCalculatorExplainQuestion("como esta calculando las horas aqui ?"), true);
  assert.equal(isQuestionOnlyMessage("como esta calculando las horas aqui ?"), true);
});

test("calculator explanation uses current fields and does not invent services", () => {
  const answer = explainCalculatorFromSnapshot({
    message: "como esta calculando las horas aqui ?",
    language: "en",
    snapshot: {
      calculator: {
        tradeKey: "tree_care",
        tradeLabel: "Tree Care",
        laborHours: 12.4,
        fields: [
          { key: "treeCount", label: "Trees to remove", value: 2 },
          { key: "avgHeightFt", label: "Avg height (ft)", value: 35 },
          { key: "laborRatePerHour", label: "Crew labor ($/hr)", value: 125 },
        ],
        laborRows: [{ name: "Labor — climb & cut", qty: 6.2 }],
      },
      editor: {
        lineItems: [{ description: "Tree removal", qty: 2 }],
      },
    },
  });
  assert.match(answer, /calculadora/i);
  assert.match(answer, /Trees to remove: 2/);
  assert.match(answer, /12.4/);
  assert.match(answer, /No agregué servicios/);
  assert.doesNotMatch(answer, /stump grinding extra/i);
});

test("missing model message follows saved UI language", () => {
  assert.match(assistantMissingModelMessage("es"), /No envié los datos/);
  assert.match(assistantMissingModelMessage("en"), /Business data was not sent/);
  assert.match(assistantMissingModelMessage("pl"), /nie zostały wysłane/);
});
