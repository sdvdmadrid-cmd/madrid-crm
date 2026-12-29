import { serve } from "inngest/next";
import { buildContractorLeadNotificationHtml } from "@/lib/html-text";
import { inngest } from "@/lib/inngest";
import { processStripeWebhookEvent } from "@/lib/stripe-webhook-processing";

// ── Stripe Webhook Handler (async, no timeout risk) ─────────────────────────
const handleStripeWebhookAsync = inngest.createFunction(
  {
    id: "stripe-webhook-handler",
    name: "Process Stripe Webhook",
    retries: 5,
    idempotency: "event.data.stripeEventId",
    triggers: [{ event: "stripe/webhook.received" }],
  },
  async ({ event, step }) => {
    const stripeEvent = event.data?.event;
    const holderKey = String(event.data?.holderKey || "").trim();
    await step.run("process-stripe-webhook", async () => {
      const response = await processStripeWebhookEvent(stripeEvent, { holderKey });
      if (response && response.status >= 500) {
        const body = await response
          .clone()
          .json()
          .catch(() => ({}));
        throw new Error(body?.error || `Stripe webhook processing failed (${response.status})`);
      }
    });
    return {
      processed: true,
      stripeEventId: event.data?.stripeEventId || stripeEvent?.id || "",
      eventType: stripeEvent?.type || "unknown",
    };
  }
);

// ── Website Lead Handler ─────────────────────────────────────────────────────
const handleWebsiteLeadAsync = inngest.createFunction(
  {
    id: "website-lead-handler",
    name: "Process Website Lead",
    retries: 3,
    triggers: [{ event: "website/lead.received" }],
  },
  async ({ event, step }) => {
    const { contractorEmail, leadData } = event.data;

    await step.run("send-lead-notification", async () => {
      const { sendEmail } = await import("@/lib/email");
      const appUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
      await sendEmail({
        to: contractorEmail,
        subject: `New lead: ${leadData.name}`,
        html: buildContractorLeadNotificationHtml({
          leadName: leadData.name,
          leadEmail: leadData.email,
          leadPhone: leadData.phone,
          description: leadData.message,
          leadInboxUrl: appUrl ? `${appUrl}/lead-inbox` : "",
        }),
      });
    });

    return { processed: true, leadId: event.data.leadId };
  }
);

// ── Bill Autopay Recurring Handler ─────────────────────────────────────────
const handleRecurringBill = inngest.createFunction(
  {
    id: "recurring-bill-handler",
    name: "Create Next Recurring Bill",
    retries: 3,
    triggers: [{ event: "bill/recurring.due" }],
  },
  async ({ event, step }) => {
    const { billId, tenantId } = event.data;

    await step.run("create-next-bill", async () => {
      const { maybeCreateNextRecurringBill } = await import("@/lib/bill-payments");
      await maybeCreateNextRecurringBill(billId, tenantId);
    });

    return { processed: true, billId };
  }
);

// ── Email Notification Handler ──────────────────────────────────────────────
const handleEmailNotification = inngest.createFunction(
  {
    id: "email-notification-handler",
    name: "Send Email Notification",
    retries: 3,
    throttle: {
      key: "event.data.tenantId",
      count: 50,
      period: "1m",
    },
    triggers: [{ event: "email/notification.needed" }],
  },
  async ({ event, step }) => {
    const { to, subject, html } = event.data;

    await step.run("send-email", async () => {
      const { sendEmail } = await import("@/lib/email");
      await sendEmail({ to, subject, html });
    });

    return { processed: true, tenantId: event.data.tenantId };
  }
);

// ── Inngest Next.js Route Handler ───────────────────────────────────────────
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    handleStripeWebhookAsync,
    handleWebsiteLeadAsync,
    handleRecurringBill,
    handleEmailNotification,
  ],
});
