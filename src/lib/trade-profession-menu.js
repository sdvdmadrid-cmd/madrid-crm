/**
 * Grouped profession / template menu data for signup and New Estimate.
 */

export const PROFESSION_MENU_GROUPS = [
  {
    id: "build",
    labelKey: "build",
    templateKeys: ["general", "remodeling", "carpentry", "drywall", "painting", "flooring", "tile", "concrete", "roofing", "demolition"],
    signupValues: ["construction", "general_contractor", "remodeling", "carpentry", "drywall", "painting", "flooring", "tile", "concrete", "roofing", "demolition"],
  },
  {
    id: "outdoor",
    labelKey: "outdoor",
    templateKeys: ["landscaping_hardscaping", "lawn_care", "excavation", "paving", "fencing", "irrigation", "tree_care", "snow_removal", "chimney", "well_services"],
    signupValues: ["landscaping_hardscaping", "lawn_care", "excavation", "paving", "fencing", "irrigation", "tree_care", "snow_removal", "chimney", "well_services"],
  },
  {
    id: "hauling",
    labelKey: "hauling",
    templateKeys: ["semi_hauling", "junk_removal"],
    signupValues: ["semi_hauling", "junk_removal"],
  },
  {
    id: "systems",
    labelKey: "systems",
    templateKeys: ["electrical", "plumbing", "hvac", "garage_door", "elevator_maintenance", "locksmith"],
    signupValues: ["electrical", "plumbing", "hvac", "garage_door", "elevator_maintenance", "locksmith"],
  },
  {
    id: "cleaning",
    labelKey: "cleaning",
    templateKeys: ["cleaning", "carpet_cleaning", "window_cleaning", "pressure_washing", "pool_spa", "pest_control", "restoration", "property_maintenance"],
    signupValues: ["cleaning", "carpet_cleaning", "window_cleaning", "pressure_washing", "pool_spa", "pest_control", "restoration", "property_maintenance"],
  },
  {
    id: "services",
    labelKey: "services",
    templateKeys: ["handyman", "appliance_repair", "dog_walking", "concierge"],
    signupValues: ["handyman", "appliance_repair", "dog_walking", "concierge", "other"],
  },
];

export const PROFESSION_SEARCH_KEYWORDS = {
  semi_hauling: ["semi", "hauling", "dump truck", "end dump", "belly dump", "aggregate", "dirt", "gravel", "tons", "loads", "acarreo", "volteo"],
  junk_removal: ["junk", "garbage", "debris", "cleanout", "haul away", "basura"],
  excavation: ["dig", "cut", "fill", "grade", "spoil"],
  paving: ["asphalt", "mill", "sealcoat"],
  general: ["construction", "contractor", "general contractor"],
  construction: ["general contractor", "builder"],
  general_contractor: ["construction", "builder"],
  landscaping_hardscaping: ["landscape", "hardscape", "mulch", "sod"],
  lawn_care: ["mowing", "lawn"],
  other: ["general"],
};

function haystackFor(item) {
  const keywords = PROFESSION_SEARCH_KEYWORDS[item.value] || [];
  return [item.value, item.label, item.groupLabel, ...keywords]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function professionMenuMatches(item, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return haystackFor(item).includes(q);
}

export function groupProfessionMenuItems(items = [], query = "") {
  const byValue = new Map((items || []).map((item) => [item.value, item]));
  const grouped = [];
  const used = new Set();

  for (const group of PROFESSION_MENU_GROUPS) {
    const groupItems = [];
    const keys = items.some((item) => group.signupValues.includes(item.value) && !group.templateKeys.includes(item.value))
      ? group.signupValues
      : group.templateKeys;
    for (const key of keys) {
      const item = byValue.get(key);
      if (!item) continue;
      used.add(key);
      if (professionMenuMatches({ ...item, groupLabel: group.id }, query)) {
        groupItems.push(item);
      }
    }
    if (groupItems.length) {
      grouped.push({ ...group, items: groupItems });
    }
  }

  const leftovers = (items || []).filter((item) => !used.has(item.value) && professionMenuMatches(item, query));
  if (leftovers.length) {
    grouped.push({
      id: "more",
      labelKey: "more",
      items: leftovers,
    });
  }
  return grouped;
}
