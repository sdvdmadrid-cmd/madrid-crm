/** Pick an installed local model name. Exact tag wins, then the same family. */
export function pickLocalModel(modelNames, wanted) {
  const names = (Array.isArray(modelNames) ? modelNames : [])
    .map((name) => String(name || "").trim())
    .filter(Boolean);
  const target = String(wanted || "").trim();
  if (!target || !names.length) return null;
  if (names.includes(target)) return target;
  const family = target.split(":")[0];
  return (
    names.find((name) => name === family || name.startsWith(`${family}:`)) || null
  );
}
