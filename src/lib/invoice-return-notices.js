import "server-only";
import { normalizeRecipients, sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html-text";
import { disputeOutcome, isDisputeInquiry } from "@/lib/invoice-payment-returns";
import { getPlatformOperatorEmails } from "@/lib/platform-operator";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** The sender address may be a no-reply mailbox, so the text names a real one. */
const SUPPORT_EMAIL = "support@fieldbaseapp.net";

/** Stripe reason codes, in words a contractor can act on. */
const REASONS = {
  credit_not_processed: "The client says a refund they expected never arrived.",
  duplicate: "The client says they were charged twice.",
  fraudulent: "The cardholder says they did not make this payment.",
  product_not_received: "The client says the work was not done.",
  product_unacceptable: "The client says the work was not as agreed.",
  subscription_canceled: "The client says they had cancelled.",
  unrecognized: "The cardholder does not recognize this payment.",
};

const money = (amountCents) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    amountCents / 100,
  );

const deadline = (iso) =>
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(iso));

async function ownerEmails(tenantId) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, role")
    .eq("tenant_id", tenantId)
    .in("role", ["owner", "admin"])
    .limit(10);
  if (error) throw new Error(error.message);
  const users = await Promise.all(
    (data || []).map(async ({ id }) => {
      const result = await supabaseAdmin.auth.admin.getUserById(id);
      if (result.error) throw new Error(result.error.message);
      return result.data?.user?.email || "";
    }),
  );
  return normalizeRecipients(users);
}

function describeOpened(dispute, invoiceLabel) {
  const inquiry = isDisputeInquiry(dispute);
  return {
    subject: `Action needed: card payment disputed on ${invoiceLabel}`,
    lines: [
      inquiry
        ? `The client's bank is asking about a ${money(dispute.amountCents)} card payment on ${invoiceLabel}. No money has been taken back.`
        : `The client's bank disputed a ${money(dispute.amountCents)} card payment on ${invoiceLabel}. The bank holds this amount until it decides.`,
      REASONS[dispute.reason] || "",
      dispute.dueBy
        ? `Stripe must receive the response by ${deadline(dispute.dueBy)} UTC. Please send your evidence at least two days earlier.`
        : "Please send your evidence as soon as you can.",
      "What helps: the signed estimate or contract, photos of the finished work, messages with the client, and proof of the dates you were on site.",
      `FieldBase sends the response to Stripe. Email your evidence to ${SUPPORT_EMAIL} and include the invoice number.`,
      "Please do not refund this payment while the dispute is open.",
      "Nothing is taken from your Stripe balance while the dispute is open. If it is lost, the disputed amount is taken back from you.",
    ],
  };
}

/** What a lost dispute did to the contractor's Stripe balance. */
function describeRecovery(recovery) {
  const amount = money(recovery?.amountCents || 0);
  if (recovery?.status === "taken") {
    return [
      `${amount} was taken back from your Stripe balance, because you are responsible for the disputed amount when a dispute is lost.`,
      "The card fee on this payment is not returned.",
    ];
  }
  if (recovery?.status === "owed") {
    return [
      `You owe FieldBase ${amount}, because you are responsible for the disputed amount when a dispute is lost.`,
      recovery.reason === "low_balance"
        ? "Your Stripe balance does not have enough available money, so nothing was taken yet."
        : "Stripe could not take it from your balance, so nothing was taken yet.",
      "FieldBase tries again once a day for 14 days and always takes the full amount at once.",
      `To settle it another way, write to ${SUPPORT_EMAIL} and include the invoice number.`,
    ];
  }
  if (recovery?.status === "review") {
    return [
      `Nothing was taken from your Stripe balance automatically. FieldBase is checking the ${amount} and will contact you.`,
    ];
  }
  return [];
}

function describeClosed(dispute, recovery, invoiceLabel) {
  if (disputeOutcome(dispute.status) === "lost") {
    return {
      subject: `Dispute lost on ${invoiceLabel}`,
      lines: [
        `The bank decided the dispute on ${invoiceLabel} for the client and returned ${money(dispute.amountCents)} to them.`,
        ...describeRecovery(recovery),
        "The invoice no longer counts this amount as paid, and the client is not asked to pay it again.",
      ],
    };
  }
  if (recovery?.status === "taken") {
    return {
      subject: `Dispute closed on ${invoiceLabel}`,
      lines: [
        `The dispute on ${invoiceLabel} for ${money(dispute.amountCents)} is closed in your favor.`,
        `${money(recovery.amountCents)} had already been taken from your Stripe balance. FieldBase has been told and will contact you about it.`,
      ],
    };
  }
  return {
    subject: `Dispute closed on ${invoiceLabel}`,
    lines: [
      `The dispute on ${invoiceLabel} for ${money(dispute.amountCents)} is closed in your favor.`,
      "The invoice is back to normal and you do not need to do anything.",
    ],
  };
}

function describeFailedRefund(refund, invoiceLabel) {
  return {
    subject: `Refund failed on ${invoiceLabel}`,
    lines: [
      `The client's bank did not accept the ${money(refund.amountCents)} refund on ${invoiceLabel}, so the client did not receive it.`,
      "The invoice shows this amount as paid again.",
      `Contact the client to return the money another way, and write to ${SUPPORT_EMAIL} about the amount taken from your Stripe balance.`,
    ],
  };
}

function describeRecovered(recovery, invoiceLabel) {
  return {
    subject: `Dispute amount settled on ${invoiceLabel}`,
    lines: [
      `${money(recovery.amountCents)} was taken back from your Stripe balance for the lost dispute on ${invoiceLabel}. You no longer owe this amount.`,
    ],
  };
}

function describe(notice, invoiceLabel) {
  switch (notice.kind) {
    case "refund_failed":
      return describeFailedRefund(notice.refund, invoiceLabel);
    case "opened":
      return describeOpened(notice.dispute, invoiceLabel);
    case "recovered":
      return describeRecovered(notice.recovery, invoiceLabel);
    default:
      return describeClosed(notice.dispute, notice.recovery, invoiceLabel);
  }
}

/** Alerts for the people who run FieldBase, not for the contractor. */
const PLATFORM_ALERTS = {
  owed: (amount) => [
    `Lost dispute not recovered: ${amount} owed`,
    `Stripe could not take ${amount} back from the contractor. Nothing was taken. FieldBase tries again once a day for 14 days, always the full amount.`,
  ],
  owed_final: (amount) => [
    `Lost dispute still not recovered: ${amount} owed`,
    `FieldBase tried to take ${amount} back once a day for 14 days. All tries failed and there will be no more. Contact the contractor. When the money is in their Stripe balance, reverse the transfer in the Stripe Dashboard.`,
  ],
  review: (amount) => [
    `Lost dispute needs a check: ${amount}`,
    `The transfer of this payment was already reversed in part, by hand or by a refund, so ${amount} was not taken automatically. Compare the transfer and the dispute in the Stripe Dashboard and reverse the rest if it is right.`,
  ],
  taken_by_mistake: (amount) => [
    `Money taken for a dispute that was not lost: ${amount}`,
    `${amount} was taken from the contractor, but the dispute was not lost. Nothing is sent back automatically. Check the transfer in the Stripe Dashboard and return the money if it is owed.`,
  ],
};

async function sendPlatformAlert({ invoice, notice }) {
  const [subject, explanation] = PLATFORM_ALERTS[notice.kind](
    money(notice.recovery.amountCents),
  );
  const operators = [...getPlatformOperatorEmails()];
  const { data: company, error } = await supabaseAdmin
    .from("company_profiles")
    .select("company_name")
    .eq("tenant_id", invoice.tenant_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  await deliver({
    to: operators.length > 0 ? operators : [SUPPORT_EMAIL],
    subject: `[FieldBase] ${subject}`,
    lines: [
      explanation,
      `Company: ${company?.company_name || "unknown"} (${invoice.tenant_id})`,
      `Invoice: ${invoice.invoice_number || invoice.id}`,
      `Dispute: https://dashboard.stripe.com/disputes/${notice.dispute.id}`,
    ],
    invoice,
  });
}

async function deliver({ to, subject, lines, invoice }) {
  const result = await sendEmail({
    to,
    subject,
    text: lines.join("\n\n"),
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n"),
    metadata: { tenantId: invoice.tenant_id, invoiceId: invoice.id },
  });
  if (!result.success) throw new Error(result.error || "Email was not accepted");
}

/**
 * Emails the owners and admins of the company, or FieldBase for its own alerts.
 * Throws when it should be retried.
 */
export async function sendInvoiceReturnNotice({ invoice, notice }) {
  if (PLATFORM_ALERTS[notice.kind]) {
    await sendPlatformAlert({ invoice, notice });
    return;
  }
  const to = await ownerEmails(invoice.tenant_id);
  if (to.length === 0) {
    console.error("[invoice-returns] no owner email for notice", {
      invoiceId: invoice.id,
      notice: notice.key,
    });
    return;
  }

  const invoiceLabel = `invoice ${invoice.invoice_number || ""}`.trim();
  const { subject, lines } = describe(notice, invoiceLabel);
  const appUrl = String(
    process.env.APP_BASE_URL || process.env.APP_URL || "",
  ).replace(/\/$/, "");
  const content = [
    invoice.client_name ? `Client: ${invoice.client_name}` : "",
    ...lines,
    appUrl ? `See your invoices: ${appUrl}/invoices` : "",
  ].filter(Boolean);

  await deliver({ to, subject, lines: content, invoice });
}
