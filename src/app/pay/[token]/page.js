import InvoicePayClient from "@/components/invoices/InvoicePayClient";

const title = "Pay invoice";
const description = "View your invoice balance and pay securely by card.";

export const metadata = {
  title,
  description,
  // The URL is the credential: keep it out of search results and referrers.
  robots: { index: false, follow: false },
  referrer: "same-origin",
  alternates: { canonical: null },
  openGraph: { title, description },
  twitter: { card: "summary", title, description },
};

export default async function InvoicePayPage({ params, searchParams }) {
  const { token } = await params;
  const { returned } = await searchParams;
  return <InvoicePayClient token={token} returnedFromCheckout={returned === "1"} />;
}
