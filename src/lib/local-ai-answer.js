const RECORD_KEYS = ["clients", "jobs", "estimates", "invoices", "appointments"];

function slimRow(row) {
  if (!row || typeof row !== "object") return row;
  return {
    name: row.name || row.client_name || row.title || row.client || "",
    number: row.invoice_number || row.estimate_number || row.invoiceNumber || row.estimateNumber || "",
    city: row.city || "",
    status: row.status || "",
    amount: row.amount ?? row.total ?? row.price ?? "",
    phone: row.phone || "",
    date: row.date || row.due_date || row.dueDate || "",
  };
}

/** Smaller tool payload so a small local model lists records instead of describing the schema. */
export function localToolResultView(result) {
  if (!result || typeof result !== "object") return result;
  const view = {
    ok: result.ok,
    message: result.message,
    error: result.error,
    listedRecent: result.listedRecent,
  };
  for (const key of RECORD_KEYS) {
    if (Array.isArray(result[key])) {
      view[key] = result[key].slice(0, 8).map(slimRow);
    }
  }
  return view;
}

function rowLabel(row) {
  const name = String(row?.name || "").trim();
  const number = String(row?.number || "").trim();
  const city = String(row?.city || "").trim();
  const amount = row?.amount === "" || row?.amount == null ? "" : String(row.amount);
  const parts = [number, name].filter(Boolean);
  if (!parts.length) return "";
  const extra = [city, amount ? `$${amount}` : ""].filter(Boolean).join(", ");
  return extra ? `${parts.join(" ")} — ${extra}` : parts.join(" ");
}

/**
 * If the local model talks about the JSON instead of the records, list the records.
 */
export function preferListedRecords(spoken, toolResults, modelAnswer) {
  const answer = String(modelAnswer || "").trim();
  const last = Array.isArray(toolResults) ? toolResults[toolResults.length - 1]?.result : null;
  if (!last?.ok) return answer;
  const view = localToolResultView(last);
  const rows = RECORD_KEYS.flatMap((key) => (Array.isArray(view[key]) ? view[key] : []));
  const labels = rows.map(rowLabel).filter(Boolean).slice(0, 8);
  if (!labels.length) return answer;
  const firstName = String(rows[0]?.name || rows[0]?.number || "").trim();
  if (firstName && answer.includes(firstName)) return answer;
  const title = spoken === "es" ? "Esto es lo que hay:" : "Here is what I found:";
  return `${title}\n${labels.map((label) => `• ${label}`).join("\n")}`;
}
