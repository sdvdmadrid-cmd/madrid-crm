/**
 * Profession-specific New Estimate placeholders.
 * Generic fallback never uses another trade's examples.
 */

const GENERIC = {
  en: {
    work: "Describe this job for the customer estimate…",
    scope: "List the tasks and materials for this job — one item per line.",
  },
  es: {
    work: "Describe este trabajo para el estimado del cliente…",
    scope: "Lista las tareas y materiales de este trabajo — un elemento por linea.",
  },
  pl: {
    work: "Opisz te prace dla wyceny klienta…",
    scope: "Wypisz zadania i materialy dla tej pracy — jeden element w linii.",
  },
};

const BY_TRADE = {
  tree_care: {
    en: {
      work: "Describe the tree work, access, and cleanup for the customer…",
      scope: "List tree-care tasks — one item per line, e.g.\n- Remove 2 trees\n- Haul chips and grind stumps",
    },
    es: {
      work: "Describe el trabajo de arboles, acceso y limpieza para el cliente…",
      scope: "Lista tareas de arboles — un elemento por linea, por ejemplo:\n- Retirar 2 arboles\n- Acarrear astillas y triturar tocones",
    },
    pl: {
      work: "Opisz prace przy drzewach, dostep i sprzatanie…",
      scope: "Wypisz prace przy drzewach — jeden element w linii",
    },
  },
  plumbing: {
    en: {
      work: "Describe the plumbing repair or install for the customer…",
      scope: "List plumbing tasks — one item per line, e.g.\n- Replace supply valves\n- Install faucet",
    },
    es: {
      work: "Describe la reparacion o instalacion de plomeria…",
      scope: "Lista tareas de plomeria — un elemento por linea",
    },
    pl: {
      work: "Opisz naprawe lub montaz hydrauliczny…",
      scope: "Wypisz prace hydrauliczne — jeden element w linii",
    },
  },
  roofing: {
    en: {
      work: "Describe the roof repair or replacement for the customer…",
      scope: "List roofing tasks — one item per line, e.g.\n- Tear off existing shingles\n- Install underlayment and shingles",
    },
    es: {
      work: "Describe la reparacion o reemplazo del techo…",
      scope: "Lista tareas de techo — un elemento por linea",
    },
    pl: {
      work: "Opisz naprawe lub wymiane dachu…",
      scope: "Wypisz prace dekarskie — jeden element w linii",
    },
  },
  concrete: {
    en: {
      work: "Describe the slab, flatwork, or concrete repair for the customer…",
      scope: "List concrete tasks — one item per line, e.g.\n- Form and pour patio slab\n- Cut control joints",
    },
    es: {
      work: "Describe la losa o el trabajo de concreto…",
      scope: "Lista tareas de concreto — un elemento por linea",
    },
    pl: {
      work: "Opisz wylewke lub prace betonowe…",
      scope: "Wypisz prace betonowe — jeden element w linii",
    },
  },
  landscaping_hardscaping: {
    en: {
      work: "Describe the landscape or hardscape work for the customer…",
      scope: "List landscape tasks — one item per line, e.g.\n- Install mulch beds\n- Lay pavers",
    },
    es: {
      work: "Describe el trabajo de jardineria…",
      scope: "Lista tareas de jardineria — un elemento por linea",
    },
    pl: {
      work: "Opisz prace ogrodowe…",
      scope: "Wypisz prace ogrodowe — jeden element w linii",
    },
  },
};

function langKey(language) {
  const raw = String(language || "en").toLowerCase();
  if (raw.startsWith("es")) return "es";
  if (raw.startsWith("pl")) return "pl";
  return "en";
}

function titleCaseTrade(tradeKey) {
  return String(tradeKey || "")
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function estimateEditorPlaceholder(kind, tradeKey, language, fallback = "") {
  const lang = langKey(language);
  const field = kind === "work" ? "work" : "scope";
  const trade = String(tradeKey || "").trim();
  const specific = trade && BY_TRADE[trade]?.[lang]?.[field];
  if (specific) return specific;
  if (trade) {
    const label = titleCaseTrade(trade);
    if (field === "work") {
      if (lang === "es") return `Describe el trabajo de ${label} para el cliente…`;
      if (lang === "pl") return `Opisz prace ${label} dla klienta…`;
      return `Describe the ${label} work for the customer estimate…`;
    }
    if (lang === "es") return `Lista las tareas de ${label} — un elemento por linea.`;
    if (lang === "pl") return `Wypisz zadania ${label} — jeden element w linii.`;
    return `List the ${label} tasks and materials — one item per line.`;
  }
  return GENERIC[lang][field] || fallback || GENERIC.en[field];
}
