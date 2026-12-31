import {
  listRefundablePayments,
  refundErrorResponse,
  refundInvoicePayment,
} from "@/lib/invoice-refunds";
import { enforceSameOriginForMutation } from "@/lib/request-security";
import { requireInvoicePaymentAccess } from "@/lib/stripe-payments";

export const runtime = "nodejs";

function failure(error, message) {
  const known = refundErrorResponse(error);
  if (known) return known;
  console.error("[api/invoices/:id/refunds] error", error);
  return Response.json({ success: false, error: message }, { status: 500 });
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const access = await requireInvoicePaymentAccess(request, id);
    if (access.response) return access.response;
    const payments = await listRefundablePayments(access.invoice);
    return Response.json(
      { success: true, data: { payments } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error, "Unable to load the payment");
  }
}

export async function POST(request, { params }) {
  try {
    const csrfResponse = enforceSameOriginForMutation(request);
    if (csrfResponse) return csrfResponse;

    const { id } = await params;
    const access = await requireInvoicePaymentAccess(request, id);
    if (access.response) return access.response;
    const body = await request.json().catch(() => ({}));
    const data = await refundInvoicePayment({ access, body: body || {} });
    return Response.json({ success: true, data });
  } catch (error) {
    return failure(error, "Unable to refund the payment");
  }
}
