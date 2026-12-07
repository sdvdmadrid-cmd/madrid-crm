/**
 * The live FieldBase database.
 * Prefer SUPABASE_PROJECT_REF. Otherwise use the host already configured
 * for the app in NEXT_PUBLIC_SUPABASE_URL.
 */
export function fieldbaseProjectRef() {
  const fromEnv = String(process.env.SUPABASE_PROJECT_REF || "").trim();
  if (fromEnv) return fromEnv;

  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const match = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i);
  if (!match) {
    throw new Error(
      "Set SUPABASE_PROJECT_REF or NEXT_PUBLIC_SUPABASE_URL to the live FieldBase project.",
    );
  }
  return match[1];
}

export function fieldbaseDbHost() {
  return `db.${fieldbaseProjectRef()}.supabase.co`;
}
