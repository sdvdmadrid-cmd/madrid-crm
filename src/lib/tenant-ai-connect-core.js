export function normalizePairingCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

export function formatPairingCode(raw) {
  const core = normalizePairingCode(raw);
  if (!core) return "";
  return core.length <= 4 ? core : `FB-${core.slice(0, 8)}`;
}