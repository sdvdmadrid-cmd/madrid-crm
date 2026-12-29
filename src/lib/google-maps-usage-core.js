/** Daily Directions optimizations per tenant (platform cost guard). */
export const ROUTE_OPTIMIZE_DAILY_PER_TENANT_DEFAULT = 20;

export function resolveRouteOptimizeDailyLimit() {
  const raw = Number(process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.min(Math.floor(raw), 500);
  }
  return ROUTE_OPTIMIZE_DAILY_PER_TENANT_DEFAULT;
}

export function utcDateYmd(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function routeOptimizeQuotaKey(tenantId, dayYmd = utcDateYmd()) {
  return `maps:route-optimize:${String(tenantId || "").trim()}:${dayYmd}`;
}