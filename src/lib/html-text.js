/**
 * Text that is safe to place in HTML body or attributes.
 * Does not allow markup from callers.
 */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * http(s) URL safe for an href or img src. Other schemes, including
 * javascript: and data:, become an empty string.
 */
export function escapeUrl(value) {
  const raw = String(value || "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  return escapeHtml(raw);
}

/**
 * JSON for a script tag. Escapes characters that would close the tag.
 */
export function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Contractor notification for a public website lead.
 * Every visitor-supplied field is escaped. The inbox link must be http(s).
 */
export function buildContractorLeadNotificationHtml({
  leadName = "",
  leadEmail = "",
  leadPhone = "",
  serviceNeeded = "",
  description = "",
  budgetRange = "",
  timeline = "",
  contactPreference = "",
  address = "",
  slug = "",
  leadInboxUrl = "",
} = {}) {
  const inbox = escapeUrl(leadInboxUrl);
  const inboxLink = inbox
    ? `<a href="${inbox}" style="display:inline-block;background:#0f172a;color:#fff;font-weight:700;padding:12px 18px;border-radius:10px;text-decoration:none">Open Lead Inbox</a>`
    : "";

  return `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px">
      <h2 style="color:#0f172a;margin-bottom:12px">New website lead</h2>
      <p style="color:#475569">A new lead was submitted from your public website.</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:20px 0;color:#0f172a">
        <p><strong>Site:</strong> ${escapeHtml(slug || "N/A")}</p>
        <p><strong>Name:</strong> ${escapeHtml(leadName || "N/A")}</p>
        <p><strong>Email:</strong> ${escapeHtml(leadEmail || "N/A")}</p>
        <p><strong>Phone:</strong> ${escapeHtml(leadPhone || "N/A")}</p>
        <p><strong>Service:</strong> ${escapeHtml(serviceNeeded || "N/A")}</p>
        <p><strong>Budget:</strong> ${escapeHtml(budgetRange || "N/A")}</p>
        <p><strong>Timeline:</strong> ${escapeHtml(timeline || "N/A")}</p>
        <p><strong>Contact via:</strong> ${escapeHtml(contactPreference || "N/A")}</p>
        <p><strong>Address:</strong> ${escapeHtml(address || "N/A")}</p>
        <p><strong>Message:</strong><br/>${escapeHtml(description || "N/A")}</p>
      </div>
      ${inboxLink}
    </div>`;
}
