import { INVOICE_PAY_STATE } from "@/lib/invoice-pay-state";
import { resolveInvoicePayLink } from "@/lib/invoice-public-payment";
import { CONNECT_PAYOUT_REQUIRED_CODE } from "@/lib/stripe-connect";
import { requireInvoicePaymentAccess } from "@/lib/stripe-payments";

export const runtime = "nodejs";

const NOT_PAYABLE_MESSAGES = {
  [INVOICE_PAY_STATE.UNAVAILABLE]:
    "Connect your Stripe payout account before accepting card payments online.",
  [INVOICE_PAY_STATE.CANCELLED]: "This invoice is cancelled.",
  [INVOICE_PAY_STATE.TOO_SMALL]:
    "The balance is below the $0.50 minimum for card payments.",
};

/** Durable client payment link for texts and sharing. Creates nothing in Stripe. */
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const access = await requireInvoicePaymentAccess(request, id);
    if (access.response) return access.response;

    const { state, url } = await resolveInvoicePayLink({
      request,
      invoice: access.invoice,
    });
    if (!url) {
      return Response.json(
        {
          success: false,
          error:
            NOT_PAYABLE_MESSAGES[state] || "This invoice has no outstanding balance",
          code:
            state === INVOICE_PAY_STATE.UNAVAILABLE
              ? CONNECT_PAYOUT_REQUIRED_CODE
              : state,
        },
        { status: 409 },
      );
    }

    return Response.json(
      { success: true, data: { url } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[api/invoices/:id/pay-link] error", error);
    return Response.json(
      { success: false, error: "Unable to create the payment link" },
      { status: 500 },
    );
  }
}
