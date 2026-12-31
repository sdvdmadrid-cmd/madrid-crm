import { isCronAuthorized, unauthorizedCronResponse } from "@/lib/cron-auth";
import { notifyShiftsInReview } from "@/lib/payroll-shift-review.js";

export const dynamic = "force-dynamic";

async function run(request) {
  if (!isCronAuthorized(request, ["PAYROLL_CRON_SECRET"])) return unauthorizedCronResponse();
  try {
    return Response.json({ success: true, data: await notifyShiftsInReview() });
  } catch (error) {
    console.error("[api/payroll/shift-review/process]", error);
    return Response.json({ success: false, error: "Shift review job failed." }, { status: 500 });
  }
}

export async function GET(request) {
  return run(request);
}

export async function POST(request) {
  return run(request);
}
