import { startPublicInvoicePayment } from "@/lib/invoice-public-payment";
import {
  handlePublicInvoiceRequest,
  publicInvoiceJson,
} from "@/lib/invoice-public-route";
import { enforceSameOriginForMutation } from "@/lib/request-security";

export const runtime = "nodejs";

/** Takes no body: the amount always comes from the invoice, never the browser. */
export async function POST(request, { params }) {
  if (enforceSameOriginForMutation(request)) {
    return publicInvoiceJson({ success: false, code: "UNAVAILABLE" }, 403);
  }
  const token = String((await params).token || "").trim();
  return handlePublicInvoiceRequest({
    request,
    token,
    action: "invoice-pay",
    run: () => startPublicInvoicePayment({ request, token }),
  });
}
