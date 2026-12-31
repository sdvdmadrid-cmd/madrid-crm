import "server-only";

import { resolveOpenAiClient } from "@/lib/openai-client";
import { ensureOllamaReady } from "@/lib/ollama-supervisor";
import { externalAiFallbackAllowed } from "@/lib/ollama-policy";
import { WORKSPACE_OPERATIONS_TOOLS } from "./tools/definitions.js";
import { executeWorkspaceTool } from "./tools/execute.js";
import { localToolResultView, preferListedRecords } from "@/lib/local-ai-answer";
import {
  buildLocalOperationsPrompt,
  buildOperationsAgentSystemPrompt,
} from "./operations-prompt.js";
import {
  buildHighImpactConfirmation,
  isHighImpactOperationsRequest,
  shouldRunOperationsAgent,
} from "./operations-intent.js";
import { detectAssistantLanguage } from "./assistant-language.js";
import {
  explainCalculatorFromSnapshot,
  isQuestionOnlyMessage,
} from "./calculator-explain.js";
import { missingAssistantModelResult, resolveAssistantBrain } from "./resolve-brain.js";

export { shouldRunOperationsAgent } from "./operations-intent.js";

const MAX_TOOL_TURNS = 5;
const MINI_MODEL = process.env.OPENAI_MODEL_DEFAULT || "gpt-4.1-mini";
const STRONG_MODEL = process.env.OPENAI_MODEL_STRONG || "gpt-4.1";

function replyLanguage(message, fallback = "en") {
  return detectAssistantLanguage(message, fallback);
}

const MUTATING_TOOLS = new Set([
  "createClient",
  "createJob",
  "createEstimate",
  "createInvoice",
  "createAppointment",
  "createContract",
]);

function isMissingModelError(err) {
  const code = String(err?.code || err?.error?.code || "");
  const msg = String(err?.message || "");
  return code === "model_not_found" || /model .*does not exist|invalid model/i.test(msg);
}

/**
 * Run tool-calling operations agent. Returns { handled, answer, actions, summaries }.
 */
export async function runOperationsAgent({
  request,
  tenantId,
  userId,
  message,
  history = [],
  context,
  language = "en",
  confirmPlan = null,
  snapshot = null,
}) {
  const spokenNow = replyLanguage(message, language);
  const calculatorAnswer = explainCalculatorFromSnapshot({
    message,
    snapshot: snapshot || context?.snapshot || null,
    language,
  });
  if (!confirmPlan && calculatorAnswer) {
    return {
      handled: true,
      answer: calculatorAnswer,
      actions: [],
      summaries: [],
      source: "calculator_explain",
    };
  }
  // Deterministic gate: high-impact create/send/pay/payroll asks always need
  // Apply plan first, even when local/OpenAI tools are unavailable.
  if (!confirmPlan && isHighImpactOperationsRequest(message)) {
    return buildHighImpactConfirmation(message, spokenNow);
  }

  const resolvedBrain = await resolveAssistantBrain({ tenantId });
  let client = resolvedBrain.client;
  let model = resolvedBrain.model || MINI_MODEL;
  let brain = resolvedBrain.brain || "local";
  let localRecoveryUsed = false;
  if (!client) {
    return missingAssistantModelResult(spokenNow);
  }
  const source = () => (brain === "local" ? "operations_agent_local" : "operations_agent");

  const spoken = replyLanguage(message, language);
  const systemPrompt =
    brain === "local"
      ? buildLocalOperationsPrompt({ context, language: spoken })
      : buildOperationsAgentSystemPrompt({ context, language: spoken });
  const historyMessages = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content)
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: String(m.content).slice(0, 1500),
    }));

  const messages = [
    { role: "system", content: systemPrompt },
    ...historyMessages,
    { role: "user", content: String(message).slice(0, 4000) },
  ];

  const ctx = { tenantDbId: tenantId, userId, role: context?.role };
  const collectedActions = [];
  const summaries = [];
  let lastToolResults = [];

  for (let turn = 0; turn < MAX_TOOL_TURNS; turn += 1) {
    let completion;
    const timeoutMs =
      brain === "local"
        ? 90000
        : Math.min(
            Math.max(Number(process.env.AI_REQUEST_TIMEOUT_MS || 18000), 12000),
            28000,
          );
    try {
      completion = await client.chat.completions.create(
        {
          model,
          messages,
          tools:
            brain === "local"
              ? WORKSPACE_OPERATIONS_TOOLS.filter((tool) =>
                  [
                    "searchClients",
                    "createClient",
                    "searchJobs",
                    "createJob",
                    "searchEstimates",
                    "createEstimate",
                    "searchInvoices",
                    "createInvoice",
                    "searchAppointments",
                    "createAppointment",
                    "getOutstandingInvoices",
                  ].includes(tool.function?.name),
                )
              : WORKSPACE_OPERATIONS_TOOLS,
          tool_choice: "auto",
          temperature: 0.2,
          max_tokens: brain === "local" ? 700 : 900,
        },
        { timeout: timeoutMs },
      );
    } catch (err) {
      if (brain === "local" && !localRecoveryUsed) {
        localRecoveryUsed = true;
        try {
          const recovered = await ensureOllamaReady();
          if (recovered?.client) {
            client = recovered.client;
            model = recovered.model;
            turn -= 1;
            continue;
          }
        } catch {
          /* Stay on the local path. */
        }
        if (externalAiFallbackAllowed()) {
          try {
            client = await resolveOpenAiClient({ tenantId });
            model = STRONG_MODEL;
            brain = "openai";
            turn -= 1;
            continue;
          } catch {
            /* OpenAI is not configured. */
          }
        }
      }
      if (brain === "openai" && model !== MINI_MODEL && isMissingModelError(err)) {
        model = MINI_MODEL;
        turn -= 1;
        continue;
      }
      return {
        handled: true,
        answer:
          spoken === "es"
            ? "No pude hablar con la IA en este momento. Inténtalo otra vez en un momento."
            : "The AI service did not respond. Try again in a moment.",
        actions: collectedActions,
        summaries,
        source: source(),
      };
    }

    const choice = completion.choices?.[0]?.message;
    if (!choice) break;

    messages.push(choice);

    const toolCalls = choice.tool_calls || [];
    if (!toolCalls.length) {
      const answer = String(choice.content || "").trim();
      const spokenAnswer =
        brain === "local"
          ? preferListedRecords(spoken, lastToolResults, answer)
          : answer;
      return {
        handled: true,
        answer: spokenAnswer || formatFallbackAnswer(lastToolResults, summaries),
        actions: collectedActions,
        summaries,
        source: source(),
      };
    }

    for (const call of toolCalls) {
      const name = call.function?.name || "";
      let args = {};
      const rawArgs = call.function?.arguments;
      if (rawArgs && typeof rawArgs === "object") {
        args = rawArgs;
      } else {
        try {
          args = JSON.parse(rawArgs || "{}");
        } catch {
          args = {};
        }
      }

      let result;
      if (isQuestionOnlyMessage(message) && MUTATING_TOOLS.has(name)) {
        result = {
          ok: false,
          error:
            spoken === "es"
              ? "Esta pregunta no crea ni cambia registros. No agregué servicios, cantidades ni precios."
              : spoken === "pl"
                ? "To pytanie nie tworzy ani nie zmienia rekordow. Nie dodalem uslug, ilosci ani cen."
                : "This question does not create or change records. I did not add services, quantities, or prices.",
        };
      } else {
        try {
          result = await executeWorkspaceTool(name, args, ctx);
        } catch (err) {
          result = { ok: false, error: err?.message || "Tool failed" };
        }
      }

      if (result?.requiresConfirmation) {
        const preview = result.preview || result.message || "Confirm action";
        const answer =
          spoken === "es"
            ? `${preview}. Pulsa **Aplicar plan** para hacerlo.`
            : spoken === "pl"
              ? `${preview}. Naciśnij **Zastosuj plan**, aby to wykonać.`
              : result.message || `${preview}. Press **Apply plan** to confirm.`;
        return {
          handled: true,
          answer,
          requiresConfirmation: true,
          plan: {
            type: "ai_tool",
            toolName: name,
            args,
            title: spoken === "es" ? "Confirmar acción" : "Confirm action",
            steps: [preview],
            summaries: result.preview ? [result.preview] : [],
          },
          actions: [],
          summaries: result.preview ? [result.preview] : [],
          source: source(),
        };
      }

      if (Array.isArray(result.actions)) {
        collectedActions.push(...result.actions);
      }
      if (result.ok && result.invoice) {
        summaries.push(`Created invoice ${result.invoice.invoiceNumber}`);
      }
      if (result.ok && result.estimate) {
        summaries.push(`Created estimate ${result.estimate.estimateNumber}`);
      }
      if (result.ok && result.job) summaries.push(`Created job ${result.job.title}`);
      if (result.ok && result.appointment) {
        summaries.push(`Scheduled ${result.appointment.date} ${result.appointment.time}`);
      }
      if (result.ok && result.contract) summaries.push("Contract saved");
      if (result.ok && result.client?.name) summaries.push(`Client ${result.client.name}`);

      lastToolResults.push({ tool: name, result });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(brain === "local" ? localToolResultView(result) : result).slice(0, 8000),
      });
    }
  }

  return {
    handled: true,
    answer: formatFallbackAnswer(lastToolResults, summaries),
    actions: collectedActions,
    summaries,
    source: source(),
  };
}

function formatFallbackAnswer(toolResults, summaries) {
  const safeSummaries = Array.isArray(summaries) ? summaries : [];
  if (safeSummaries.length) {
    return `Done:\n${safeSummaries.map((s) => `• ${s}`).join("\n")}`;
  }
  const errors = (Array.isArray(toolResults) ? toolResults : [])
    .filter((t) => t.result && !t.result.ok)
    .map((t) => t.result.error)
    .filter(Boolean);
  if (errors.length) return errors[0];

  const last = Array.isArray(toolResults) ? toolResults[toolResults.length - 1] : null;
  const lastResult = last?.result;
  if (lastResult?.ok && Array.isArray(lastResult.clients) && !lastResult.clients.length) {
    return "No matching clients found. Add the client in Clients or provide a clearer name, email, or phone.";
  }
  if (lastResult?.ok && lastResult.client == null && last?.tool === "createEstimate") {
    return "I could not match a client for that estimate. Create the client first or use the exact name on file.";
  }

  return "I could not complete that action. Try rephrasing with the client name and service details.";
}
