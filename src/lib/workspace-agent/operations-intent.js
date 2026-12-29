const WEBSITE_ONLY_SLASH = new Set([
  "audit",
  "seo",
  "services",
  "pricing",
  "gallery",
  "hero",
  "images",
  "testimonials",
  "premium",
  "build",
]);

const OPS_SLASH = new Set([
  "estimate",
  "invoice",
  "schedule",
  "job",
  "client",
  "search",
  "payroll",
  "paid",
  "subscription",
  "calendar",
  "contract",
  "duplicate",
  "unpaid",
]);

const WEBSITE_ONLY_TEXT =
  /\b(website|site|seo|hero|gallery|testimonial|landing page|web page)\b/i;

const OPS_TRIGGER =
  /\b(create|schedule|book|find|search|show|list|send|invoice|estimate|contract|appointment|job|client|unpaid|tomorrow|payroll|paycheck|pay stub|w-?2|1099|withholding|run payroll|labor cost|profit|project p&l|reschedule|duplicate|subscription|trial|crew|convert|payment|record payment|approve|calendar|this week|next thursday|next tuesday|delete employee|remove employee)\b/i;

/** High-impact ops that must never run without an explicit confirm plan. */
const HIGH_IMPACT_OPS =
  /\b(create|draft|send|record|run|approve|delete|remove)\b[\s\S]{0,80}\b(invoice|estimate|payment|payroll|employee|paycheck)\b|\b(invoice|estimate)\b[\s\S]{0,40}\b(for|to)\b/i;

export function isHighImpactOperationsRequest(message) {
  const text = String(message || "").trim();
  if (!text) return false;
  return HIGH_IMPACT_OPS.test(text);
}

export function buildHighImpactConfirmation(message, language = "en") {
  const preview = String(message || "").trim().slice(0, 200);
  const spoken = String(language || "en").toLowerCase();
  const answer =
    spoken === "es"
      ? `${preview}. Pulsa **Aplicar plan** para confirmar esta acción.`
      : `${preview}. Press **Apply plan** to confirm this action.`;
  return {
    handled: true,
    answer,
    requiresConfirmation: true,
    plan: {
      type: "ai_tool",
      title: spoken === "es" ? "Confirmar acción" : "Confirm action",
      steps: [preview || "Confirm high-impact workspace action"],
      summaries: [preview],
    },
    actions: [],
    summaries: [preview],
    source: "operations_agent_guard",
  };
}

export function shouldRunOperationsAgent({ message, agentMode, pageId }) {
  if (!agentMode) return false;

  const text = String(message || "").trim();
  if (!text || text.startsWith("/help")) return false;

  if (text.startsWith("/")) {
    const cmd = text.slice(1).split(/\s/)[0].toLowerCase();
    if (OPS_SLASH.has(cmd)) return true;
    return false;
  }

  if (pageId === "website_builder") {
    return OPS_TRIGGER.test(text);
  }

  if (WEBSITE_ONLY_TEXT.test(text) && !OPS_TRIGGER.test(text)) {
    return false;
  }

  return true;
}
