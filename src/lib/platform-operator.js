import "server-only";

/**
 * Platform operators come only from SUPER_ADMIN_EMAIL and SUPER_ADMIN_EMAILS.
 * Public signup never grants this role.
 */
export function getPlatformOperatorEmails() {
  const emails = new Set();
  const single = String(process.env.SUPER_ADMIN_EMAIL || "")
    .trim()
    .toLowerCase();
  const many = String(process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  if (single) emails.add(single);
  for (const email of many) {
    emails.add(email);
  }

  return emails;
}

export function isPlatformOperatorListConfigured() {
  return getPlatformOperatorEmails().size > 0;
}

export function isPlatformOperatorEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return false;
  return getPlatformOperatorEmails().has(normalized);
}
