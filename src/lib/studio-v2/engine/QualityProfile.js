/**
 * Shared render budgets for FieldBase Studio V2.
 * Interactive stays light on integrated GPUs. Presentation spends the saved
 * budget on materials, contact shadows, and near-camera detail.
 */

export const QUALITY_PROFILES = Object.freeze({
  interactive: Object.freeze({
    id: "interactive",
    pixelRatioCap: 1,
    aoHalfRes: true,
    aoSamples: 6,
    aoDenoise: 4,
    aoRadius: 0.52,
    aoIntensity: 1.15,
    smaa: "low",
    bloom: 0.08,
    vignette: false,
    shadowCascades: 2,
    shadowMapSize: 1024,
    shadowFar: 85,
    grassBudget: 7200,
    grassSpacing: 0.3,
    grassRadius: 16,
    gravelStoneSpacing: 0.12,
    gravelStoneRows: 2,
    plantLodDistance: 14,
    plantLodShadows: false,
  }),
  presentation: Object.freeze({
    id: "presentation",
    pixelRatioCap: 1.25,
    aoHalfRes: true,
    aoSamples: 8,
    aoDenoise: 6,
    aoRadius: 0.58,
    aoIntensity: 1.28,
    smaa: "medium",
    bloom: 0.14,
    vignette: true,
    shadowCascades: 3,
    shadowMapSize: 2048,
    shadowFar: 115,
    grassBudget: 12000,
    grassSpacing: 0.24,
    grassRadius: 22,
    gravelStoneSpacing: 0.09,
    gravelStoneRows: 3,
    plantLodDistance: 28,
    plantLodShadows: true,
  }),
});

export function normalizeQuality(quality) {
  if (quality === "presentation" || quality === "high") return "presentation";
  if (quality === "auto") return "auto";
  return "interactive";
}

export function resolveRenderQuality(quality, autoTier = "interactive") {
  const norm = normalizeQuality(quality);
  if (norm === "auto") return autoTier === "presentation" ? "presentation" : "interactive";
  return norm;
}

export function getQualityProfile(quality, autoTier = "interactive") {
  return QUALITY_PROFILES[resolveRenderQuality(quality, autoTier)];
}
