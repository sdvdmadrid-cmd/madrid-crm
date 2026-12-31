import { getPublicInvoiceView } from "@/lib/invoice-public-payment";
import { handlePublicInvoiceRequest } from "@/lib/invoice-public-route";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  const token = String((await params).token || "").trim();
  return handlePublicInvoiceRequest({
    request,
    token,
    action: "invoice-view",
    run: () =>
      getPublicInvoiceView({
        token,
        returnedFromCheckout:
          new URL(request.url).searchParams.get("returned") === "1",
      }),
  });
}
