const BROWSE_TOKENS = new Set([
  "all",
  "any",
  "recent",
  "latest",
  "list",
  "show",
  "me",
  "my",
  "the",
  "our",
  "a",
  "an",
  "of",
  "for",
  "to",
  "on",
  "in",
  "and",
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "de",
  "del",
  "al",
  "por",
  "para",
  "con",
  "job",
  "jobs",
  "estimate",
  "estimates",
  "invoice",
  "invoices",
  "client",
  "clients",
  "cliente",
  "clientes",
  "customer",
  "customers",
  "factura",
  "facturas",
  "trabajo",
  "trabajos",
  "estimado",
  "estimados",
  "cita",
  "citas",
  "appointment",
  "appointments",
  "calendar",
  "todo",
  "todos",
  "toda",
  "todas",
  "reciente",
  "recientes",
  "lista",
  "listar",
  "muestra",
  "muestrame",
  "muéstrame",
  "ver",
  "enseña",
  "enseñame",
  "mis",
  "unpaid",
  "open",
  "abierta",
  "abiertas",
  "sin",
  "pagar",
  "pendiente",
  "pendientes",
  "que",
  "hay",
]);

function fold(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** True when the user wants the latest records, not a name search. */
export function isBrowseQuery(query) {
  const raw = fold(query);
  if (!raw) return true;
  const words = raw.split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return true;
  if (words.length > 4) return false;
  return words.every((word) => BROWSE_TOKENS.has(word) || word.length < 3);
}
