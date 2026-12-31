import {
  bufferFromPdfDocument,
  createLetterPdfDocument,
  formatDateUtc,
  formatMoney,
  renderBrandedPdfHeader,
} from "./document-pdf-core.js";
import {
  FIELDBASE_WEBSITE_URL,
  getFieldBasePoweredByLabel,
} from "./fieldbase-document-branding.js";
import {
  computeInvoiceLineItemTotal,
  getInvoiceLineItemDescription,
  hasDisplayableInvoiceLineItems,
  normalizeInvoiceLineItemsForSave,
} from "./invoice-line-items.js";
import { customerDocumentServices } from "./trade-estimate-pricing.js";
import { customerDocumentPretaxTotal } from "./estimate-stored-totals.js";
import { customerFacingEstimateNotes } from "./estimate-pdf-content.js";
import { renderInvoicePartySection } from "./invoice-party.js";
import { buildInvoicePaymentInstructions } from "./invoice-client-payment-instructions.js";

const FOOTER_RESERVE = 48;

function contentBottom(doc) {
  return doc.page.height - doc.page.margins.bottom - FOOTER_RESERVE;
}

function resetPdfCursor(doc) {
  doc.x = doc.page.margins.left;
}

function ensureInvoicePdfSpace(doc, height) {
  if (doc.y + height > contentBottom(doc)) {
    doc.addPage();
    resetPdfCursor(doc);
    doc.y = doc.page.margins.top;
  }
}

function writeFlowText(doc, text, pageWidth, options = {}) {
  resetPdfCursor(doc);
  const value = String(text ?? "");
  const height = doc.heightOfString(value, { width: pageWidth, ...options });
  ensureInvoicePdfSpace(doc, height + 2);
  resetPdfCursor(doc);
  doc.text(value, doc.page.margins.left, doc.y, {
    width: pageWidth,
    ...options,
  });
}

function renderInvoicePdfFooter(doc, companyName = "") {
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const footerY = doc.page.height - doc.page.margins.bottom - 38;
  const generated = `Generated on ${formatDateUtc(new Date().toISOString())}`;
  const contractor = String(companyName || "").trim();

  doc.font("Helvetica").fontSize(8).fillColor("#94a3b8");
  doc.text(
    contractor ? `${generated}  ·  ${contractor}` : generated,
    doc.page.margins.left,
    footerY,
    { width: pageWidth, align: "center" },
  );

  doc.font("Helvetica-Bold").fontSize(8).fillColor("#64748b");
  doc.text(getFieldBasePoweredByLabel(), doc.page.margins.left, footerY + 13, {
    width: pageWidth,
    align: "center",
    link: FIELDBASE_WEBSITE_URL,
  });
}

function renderInvoiceLineItemsTable(doc, invoice, pageWidth) {
  const items = normalizeInvoiceLineItemsForSave(
    customerDocumentServices(
      invoice.lineItems,
      customerDocumentPretaxTotal(invoice.subtotal, invoice.tax, invoice.amount ?? invoice.total),
    ),
  );
  if (!hasDisplayableInvoiceLineItems(items)) return;

  const tableLeft = doc.page.margins.left;
  const colDescW = pageWidth - 52 - 72 - 72;
  const colQtyW = 52;
  const colUnitW = 72;
  const colTotalW = 72;
  const headerH = 22;

  resetPdfCursor(doc);
  doc.moveDown(0.8);
  ensureInvoicePdfSpace(doc, headerH + 36);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a");
  writeFlowText(doc, "Line Items", pageWidth);
  doc.moveDown(0.25);

  const headerY = doc.y;
  doc.rect(tableLeft, headerY - 2, pageWidth, headerH).fill("#f1f5f9");
  doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(8);
  doc.text("DESCRIPTION", tableLeft + 8, headerY + 4, { width: colDescW - 8 });
  doc.text("QTY", tableLeft + colDescW, headerY + 4, { width: colQtyW, align: "right" });
  doc.text("RATE", tableLeft + colDescW + colQtyW, headerY + 4, {
    width: colUnitW,
    align: "right",
  });
  doc.text("AMOUNT", tableLeft + colDescW + colQtyW + colUnitW, headerY + 4, {
    width: colTotalW,
    align: "right",
  });
  doc.y = headerY + headerH + 4;
  resetPdfCursor(doc);

  doc.font("Helvetica").fontSize(10).fillColor("#0f172a");
  for (const item of items) {
    const qty = Number(item.quantity ?? item.qty ?? 1) || 1;
    const unit = Number(item.unitPrice || 0);
    const lineTotal = computeInvoiceLineItemTotal(item);
    const label = getInvoiceLineItemDescription(item);
    const descHeight = doc.heightOfString(label, { width: colDescW - 8 });
    const rowH = Math.max(16, descHeight + 6);

    if (doc.y + rowH > contentBottom(doc)) {
      doc.addPage();
      resetPdfCursor(doc);
      doc.y = doc.page.margins.top;
      doc.font("Helvetica").fontSize(10).fillColor("#0f172a");
    }

    const rowY = doc.y;
    doc.text(label, tableLeft + 8, rowY, { width: colDescW - 8 });
    doc.text(String(qty), tableLeft + colDescW, rowY, { width: colQtyW, align: "right" });
    doc.text(formatMoney(unit), tableLeft + colDescW + colQtyW, rowY, {
      width: colUnitW,
      align: "right",
    });
    doc.text(formatMoney(lineTotal), tableLeft + colDescW + colQtyW + colUnitW, rowY, {
      width: colTotalW,
      align: "right",
    });
    doc.y = rowY + rowH;
    resetPdfCursor(doc);
  }
}

function renderInvoicePaymentSection(doc, invoice, companyProfile, checkoutUrl, pageWidth) {
  const { textLines } = buildInvoicePaymentInstructions({
    companyProfile: companyProfile || {},
    invoice,
    checkoutUrl,
  });
  if (!textLines.length) return;

  resetPdfCursor(doc);
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a");
  writeFlowText(doc, "How to pay", pageWidth);
  doc.moveDown(0.25);
  doc.font("Helvetica").fontSize(10).fillColor("#475569");
  for (const line of textLines) {
    const isPayLink = Boolean(checkoutUrl) && String(line).includes(checkoutUrl);
    writeFlowText(
      doc,
      String(line),
      pageWidth,
      isPayLink ? { link: checkoutUrl } : {},
    );
  }
}

export async function buildInvoicePdfBuffer({
  invoice,
  branding = {},
  companyProfile = null,
  checkoutUrl = "",
}) {
  if (!invoice?.id && !invoice?._id) {
    throw new Error("Invoice payload is required");
  }

  const doc = createLetterPdfDocument({
    Title: `Invoice ${invoice.invoiceNumber || invoice.id}`,
    Author: branding.companyName || "FieldBase",
    Subject: "Invoice",
  });

  const bufferPromise = bufferFromPdfDocument(doc);

  const meta = [
    invoice.invoiceNumber ? `# ${invoice.invoiceNumber}` : null,
    invoice.dueDate ? `Due: ${formatDateUtc(invoice.dueDate)}` : null,
    invoice.status ? `Status: ${invoice.status}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");

  const { pageWidth, companyName } = await renderBrandedPdfHeader(doc, {
    title: "Invoice",
    subtitle: invoice.invoiceTitle || "",
    meta,
    branding,
  });

  renderInvoicePartySection(doc, invoice, pageWidth);
  resetPdfCursor(doc);

  doc.moveDown(0.5);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a");
  writeFlowText(doc, "Amount Due", pageWidth);
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#0f172a");
  writeFlowText(doc, formatMoney(invoice.balanceDue ?? invoice.amount), pageWidth);
  doc.font("Helvetica").fontSize(10).fillColor("#475569");
  writeFlowText(doc, `Paid: ${formatMoney(invoice.paidAmount || 0)}`, pageWidth);
  if (invoice.refundedAmount > 0) {
    writeFlowText(doc, `Refunded: ${formatMoney(invoice.refundedAmount)}`, pageWidth);
  }
  if (invoice.disputeLostAmount > 0) {
    writeFlowText(
      doc,
      `Returned by the card company: ${formatMoney(invoice.disputeLostAmount)}`,
      pageWidth,
    );
  }
  writeFlowText(doc, `Invoice total: ${formatMoney(invoice.amount || 0)}`, pageWidth);

  renderInvoiceLineItemsTable(doc, invoice, pageWidth);

  renderInvoicePaymentSection(
    doc,
    invoice,
    companyProfile,
    checkoutUrl,
    pageWidth,
  );

  if (invoice.notes) {
    resetPdfCursor(doc);
    doc.moveDown(0.8);
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a");
    writeFlowText(doc, "Work Performed", pageWidth);
    doc.font("Helvetica").fontSize(10).fillColor("#475569");
    writeFlowText(doc, customerFacingEstimateNotes(invoice.notes), pageWidth);
  }

  renderInvoicePdfFooter(doc, companyName);
  doc.end();
  return bufferPromise;
}

export function pdfFilenameForInvoice(invoice) {
  const id = invoice?.invoiceNumber || invoice?.id || invoice?._id || "invoice";
  return String(id).replace(/[^a-z0-9_-]+/gi, "_").slice(0, 80) + ".pdf";
}
