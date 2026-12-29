import { billPayDisabledResponse } from "@/lib/bill-pay-disabled";
import { enforceSameOriginForMutation } from "@/lib/request-security";

export const dynamic = "force-dynamic";

/**
 * Legacy bill-pay platform-fee retry is retired with the national bill-pay network.
 * Keep the route for compatibility but never charge cards.
 */
export async function POST(request) {
  const csrfResponse = enforceSameOriginForMutation(request);
  if (csrfResponse) return csrfResponse;
  return billPayDisabledResponse();
}
