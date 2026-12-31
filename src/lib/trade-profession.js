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
  "semi_hauling",
  "remodeling",
  "lawn_care",
  "appliance_repair",
  "carpentry",
  "carpet_cleaning",
  "chimney",
  "demolition",
  "dog_walking",
  "elevator_maintenance",
  "excavation",
  "fencing",
  "flooring",
  "garage_door",
  "irrigation",
  "concierge",
  "locksmith",
  "paving",
  "pest_control",
  "pool_spa",
  "pressure_washing",
  "property_maintenance",
  "restoration",
  "snow_removal",
  "tile",
  "well_services",
  "window_cleaning",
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
  { value: "semi_hauling", labelKey: "semiHauling" },
  { value: "lawn_care", labelKey: "lawnCare" },
  { value: "appliance_repair", labelKey: "applianceRepair" },
  { value: "carpentry", labelKey: "carpentry" },
  { value: "carpet_cleaning", labelKey: "carpetCleaning" },
  { value: "chimney", labelKey: "chimney" },
  { value: "demolition", labelKey: "demolition" },
  { value: "dog_walking", labelKey: "dogWalking" },
  { value: "elevator_maintenance", labelKey: "elevatorMaintenance" },
  { value: "excavation", labelKey: "excavation" },
  { value: "fencing", labelKey: "fencing" },
  { value: "flooring", labelKey: "flooring" },
  { value: "garage_door", labelKey: "garageDoor" },
  { value: "irrigation", labelKey: "irrigation" },
  { value: "concierge", labelKey: "concierge" },
  { value: "locksmith", labelKey: "locksmith" },
  { value: "paving", labelKey: "paving" },
  { value: "pest_control", labelKey: "pestControl" },
  { value: "pool_spa", labelKey: "poolSpa" },
  { value: "pressure_washing", labelKey: "pressureWashing" },
  { value: "property_maintenance", labelKey: "propertyMaintenance" },
  { value: "restoration", labelKey: "restoration" },
  { value: "snow_removal", labelKey: "snowRemoval" },
  { value: "tile", labelKey: "tile" },
  { value: "well_services", labelKey: "wellServices" },
  { value: "window_cleaning", labelKey: "windowCleaning" },
  { value: "other", labelKey: "other" },
];

const SIGNUP_ALIASES = {
  general_contractor: "general",
  general_contracting: "general",
  construction: "general",
  construction_contracting: "general",
  construction_and_contracting: "general",
  landscaping: "landscaping_hardscaping",
  landscape: "landscaping_hardscaping",
  other: "general",
  tree_service: "tree_care",
  tree_maintenance: "tree_care",
  cleaning_services: "cleaning",
  cleaning_service: "cleaning",
  residential_cleaning: "cleaning",
  commercial_cleaning: "cleaning",
  electrical_contracting: "electrical",
  lawn_maintenance: "lawn_care",
  garbage_removal: "junk_removal",
  junk_removal_hauling: "junk_removal",
  semi_haul: "semi_hauling",
  semi_hauling_dump: "semi_hauling",
  dump_truck: "semi_hauling",
  dump_truck_hauling: "semi_hauling",
  dump_truck_haul: "semi_hauling",
  end_dump: "semi_hauling",
  end_dump_hauling: "semi_hauling",
  belly_dump: "semi_hauling",
  belly_dump_hauling: "semi_hauling",
  aggregate_hauling: "semi_hauling",
  dirt_hauling: "semi_hauling",
  chimney_sweeping: "chimney",
  fencing_services: "fencing",
  garage_door_services: "garage_door",
  irrigation_services: "irrigation",
  concierge_services: "concierge",
  locksmith_services: "locksmith",
  pool_and_hot_tub_services: "pool_spa",
  pool_spa_services: "pool_spa",
  tile_installation: "tile",
};

function normalizeProfessionToken(raw = "") {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Normalize signup industry to a stable trade key for templates + catalog seeding.
 */
export function resolveTradeProfessionKey(raw = "") {
  const normalized = normalizeProfessionToken(raw);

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
