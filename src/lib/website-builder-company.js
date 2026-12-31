import { resolveCompanyLogoUrl } from "./resolve-company-logo-url.js";

export function getCompanyDisplayName(profile) {
  return String(profile?.publicDisplayName || profile?.companyName || "").trim();
}

/** City line for builder UI from profile address (Settings stores a single line). */
export function getCompanyCityLine(profile) {
  const explicit = String(profile?.businessCity || profile?.city || "").trim();
  if (explicit) return explicit;
  const address = String(
    profile?.businessAddress || profile?.business_address || "",
  ).trim();
  if (!address) return "";
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return parts[0] || "";
}

/** Normalize API / client shapes so builder always sees camelCase company fields. */
export function normalizeWebsiteCompanyProfile(profile) {
  if (!profile || typeof profile !== "object") return null;
  return {
    ...profile,
    companyName: profile.companyName || profile.company_name || "",
    publicDisplayName:
      profile.publicDisplayName ||
      profile.public_display_name ||
      profile.companyName ||
      profile.company_name ||
      "",
    businessType: profile.businessType || profile.business_type || "",
    businessAddress:
      profile.businessAddress || profile.business_address || "",
    phone: profile.phone || "",
    logoUrl: profile.logoUrl || profile.logo_url || "",
    logoDataUrl: profile.logoDataUrl || profile.logo_data_url || "",
    logoPlacement: profile.logoPlacement || profile.logo_placement || "top-left",
    businessCity: getCompanyCityLine(profile),
    documentLanguage:
      profile.documentLanguage || profile.document_language || "en",
  };
}

export function isCompanyProfileEstablished(profile) {
  const name = getCompanyDisplayName(profile);
  if (!name) return false;

  const hasLogo = Boolean(resolveCompanyLogoUrl(profile));
  const hasPhone = Boolean(String(profile?.phone || "").trim());
  const hasAddress = Boolean(String(profile?.businessAddress || "").trim());
  const hasBusinessType = Boolean(String(profile?.businessType || "").trim());

  return hasLogo || hasPhone || hasAddress || hasBusinessType;
}

/** Single-tenant workspaces always edit one company — lock industry switching once profile exists. */
export function shouldLockWebsiteIndustry(profile) {
  return isCompanyProfileEstablished(profile);
}
