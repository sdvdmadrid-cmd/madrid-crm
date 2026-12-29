/**
 * Registration trade / profession keys for estimate templates + website packs.
 */

/** Trades with a calculator template in trade-estimate-templates-core.js */
export const TRADE_ESTIMATE_TEMPLATE_KEYS = new Set([
  "concrete",
  "drywall",
  "landscaping_hardscaping",
  "cleaning",
  "general",
  "electrical",
  "hvac",
  "handyman",
  "painting",
  "plumbing",
  "roofing",
  "tree_care",
  "junk_removal",
  "remodeling",
]);

/**
 * All profession keys exposed in signup + website packs (unique canonical keys).
 * Aliases (construction, general_contractor, other) map via resolveTradeProfessionKey.
 */
export const PLATFORM_PROFESSION_KEYS = [
  ...TRADE_ESTIMATE_TEMPLATE_KEYS,
];

/** Options shown at signup (value → i18n under auth.industries.*). */
export const REGISTRATION_TRADE_OPTIONS = [
  { value: "concrete", labelKey: "concrete" },
  { value: "drywall", labelKey: "drywall" },
  { value: "landscaping_hardscaping", labelKey: "landscapingHardscaping" },
  { value: "cleaning", labelKey: "cleaning" },
  { value: "construction", labelKey: "construction" },
  { value: "remodeling", labelKey: "remodeling" },
  { value: "general_contractor", labelKey: "generalContractor" },
  { value: "electrical", labelKey: "electrical" },
  { value: "hvac", labelKey: "hvac" },
  { value: "handyman", labelKey: "handyman" },
  { value: "painting", labelKey: "painting" },
  { value: "plumbing", labelKey: "plumbing" },
  { value: "roofing", labelKey: "roofing" },
  { value: "tree_care", labelKey: "treeCare" },
  { value: "junk_removal", labelKey: "junkRemoval" },
  { value: "other", labelKey: "other" },
];

const SIGNUP_ALIASES = {
  general_contractor: "general",
  landscaping: "landscaping_hardscaping",
  landscape: "landscaping_hardscaping",
  construction: "concrete",
  other: "general",
  tree_service: "tree_care",
  cleaning_services: "cleaning",
  cleaning_service: "cleaning",
};

/**
 * Normalize signup industry to a stable trade key for templates + catalog seeding.
 */
export function resolveTradeProfessionKey(raw = "") {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  if (TRADE_ESTIMATE_TEMPLATE_KEYS.has(normalized)) {
    return normalized;
  }

  if (SIGNUP_ALIASES[normalized]) {
    const mapped = SIGNUP_ALIASES[normalized];
    if (TRADE_ESTIMATE_TEMPLATE_KEYS.has(mapped)) {
      return mapped;
    }
    return mapped;
  }

  return normalized || "general";
}

export function tradeHasEstimateTemplate(tradeKey) {
  const key = resolveTradeProfessionKey(tradeKey);
  return TRADE_ESTIMATE_TEMPLATE_KEYS.has(key);
}