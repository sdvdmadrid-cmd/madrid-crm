"use client";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import SignaturePad from "@/components/SignaturePad";
import { customerDocumentServices } from "@/lib/trade-estimate-pricing";
import { customerDocumentPretaxTotal } from "@/lib/estimate-stored-totals";
import {
  customerFacingEstimateNotes,
  lineItemShortDescription,
} from "@/lib/estimate-pdf-content";
import { resolvePublicSiteLocale } from "@/lib/public-site-copy";

const ESTIMATE_COPY = {
  en: {
    notFound: "Estimate not found",
    tryAgain: "Try again",
    invalidLink: "This estimate link is invalid or incomplete.",
    loadFailed: "Failed to load estimate.",
    missing: "Estimate not found.",
    phone: "Phone",
    visualization: "Project visualization",
    proposed: "Proposed project",
    services: "Services",
    item: "Item",
    qty: "Qty",
    unit: "Unit",
    total: "Total",
    subtotal: "Subtotal",
    tax: "Tax",
    description: "Description",
    signed: "Signed",
    drawnSignature: "Drawn signature",
    yourResponse: "Your response",
    keepRemove: "Keep / Remove Items",
    addItems: "Add Items / Requests",
    add: "Add",
    additionalNote: "Additional note (optional)",
    sendChange: "Send Change Request",
    sending: "Sending...",
    back: "Back",
    signToApprove: "Sign to approve",
    typeName: "Please type your full legal name to confirm.",
    fullName: "Full name",
    typeFullName: "Type your full name",
    agree: "I agree to the scope of work and total shown above, and my typed name acts as my electronic signature for this approval.",
    signing: "Signing...",
    signApprove: "Sign & Approve",
    processing: "Processing...",
    approveSign: "Approve & Sign",
    approve: "Approve Estimate",
    requestChanges: "Request Changes / Modify Items",
    decline: "Decline Estimate",
    approved: "Estimate Approved!",
    declined: "Estimate Declined",
    changesRequested: "Changes Requested",
    approvedSub: "We'll be in touch soon to schedule the work.",
    declinedSub: "We've received your response. Thank you for letting us know.",
    changesSub: "We'll review your notes and send an updated estimate.",
    draft: "Draft",
    pending: "Pending Review",
    approvedStatus: "Approved",
    declinedStatus: "Declined",
    changesStatus: "Changes Requested",
  },
  es: {
    notFound: "Estimado no encontrado",
    tryAgain: "Intentar de nuevo",
    invalidLink: "Este enlace de estimado no es válido o está incompleto.",
    loadFailed: "No se pudo cargar el estimado.",
    missing: "Estimado no encontrado.",
    phone: "Teléfono",
    visualization: "Visualización del proyecto",
    proposed: "Proyecto propuesto",
    services: "Servicios",
    item: "Partida",
    qty: "Cant.",
    unit: "Unidad",
    total: "Total",
    subtotal: "Subtotal",
    tax: "Impuesto",
    description: "Descripción",
    signed: "Firmado",
    drawnSignature: "Firma dibujada",
    yourResponse: "Tu respuesta",
    keepRemove: "Conservar / quitar partidas",
    addItems: "Agregar partidas / solicitudes",
    add: "Agregar",
    additionalNote: "Nota adicional (opcional)",
    sendChange: "Enviar solicitud de cambio",
    sending: "Enviando...",
    back: "Atrás",
    signToApprove: "Firma para aprobar",
    typeName: "Escribe tu nombre legal completo para confirmar.",
    fullName: "Nombre completo",
    typeFullName: "Escribe tu nombre completo",
    agree: "Acepto el alcance del trabajo y el total mostrado, y mi nombre escrito actúa como firma electrónica para esta aprobación.",
    signing: "Firmando...",
    signApprove: "Firmar y aprobar",
    processing: "Procesando...",
    approveSign: "Aprobar y firmar",
    approve: "Aprobar estimado",
    requestChanges: "Pedir cambios / modificar partidas",
    decline: "Rechazar estimado",
    approved: "¡Estimado aprobado!",
    declined: "Estimado rechazado",
    changesRequested: "Cambios solicitados",
    approvedSub: "Te contactaremos pronto para programar el trabajo.",
    declinedSub: "Recibimos tu respuesta. Gracias por avisarnos.",
    changesSub: "Revisaremos tus notas y enviaremos un estimado actualizado.",
    draft: "Borrador",
    pending: "Pendiente de revisión",
    approvedStatus: "Aprobado",
    declinedStatus: "Rechazado",
    changesStatus: "Cambios solicitados",
  },
};

function formatMoney(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(num);
}

function statusConfig(copy) {
  return {
    draft:              { label: copy.draft,            cls: "bg-slate-100 text-slate-700" },
    sent:               { label: copy.pending,          cls: "bg-blue-100 text-blue-700" },
    approved:           { label: copy.approvedStatus,   cls: "bg-emerald-100 text-emerald-700" },
    declined:           { label: copy.declinedStatus,   cls: "bg-rose-100 text-rose-700" },
    changes_requested:  { label: copy.changesStatus,    cls: "bg-amber-100 text-amber-700" },
  };
}

export default function EstimateClientPage() {
  const { id } = useParams();
  const searchParams = useSearchParams();
  const accessToken = String(searchParams.get("token") || "").trim();
  const [estimate, setEstimate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionDone, setActionDone] = useState("");

  // Changes flow
  const [showChangesPanel, setShowChangesPanel] = useState(false);
  const [changesNote, setChangesNote] = useState("");
  // item editing: { id -> { keep: bool, customLabel: string } }
  const [itemEdits, setItemEdits] = useState({});
  const [newItems, setNewItems] = useState([]); // [{label, price}]
  const [newItemLabel, setNewItemLabel] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");

  // Signature flow (paquete I). Driven by `estimate.signatureRequired`.
  // `signatureDraw` is an optional inline image data URL the customer
  // hand-draws into the SignaturePad below the typed name. The typed
  // name is still the canonical identifier; the drawing is supplementary
  // evidence the server records under audit.signature.dataUrl.
  const [showSignaturePanel, setShowSignaturePanel] = useState(false);
  const [signatureName, setSignatureName] = useState("");
  const [signatureAgreement, setSignatureAgreement] = useState(false);
  const [signatureDraw, setSignatureDraw] = useState("");
  const locale = resolvePublicSiteLocale(estimate?.branding?.documentLanguage);
  const copy = ESTIMATE_COPY[locale] || ESTIMATE_COPY.en;

  useEffect(() => {
    if (!id) return;
    if (!accessToken) {
      setError(copy.invalidLink);
      setLoading(false);
      return;
    }

    const query = new URLSearchParams({ token: accessToken });
    fetch(`/api/estimates/${id}/public?${query.toString()}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.success) {
          setEstimate({
            ...json.data,
            services: customerDocumentServices(
              json.data?.services || [],
              customerDocumentPretaxTotal(
                json.data?.subtotal,
                json.data?.tax,
                json.data?.total,
              ),
            ),
          });
          const edits = {};
          for (const s of json.data?.services || []) {
            edits[s.id || s.name] = { keep: true };
          }
          setItemEdits(edits);
        } else {
          setError(json.error || copy.missing);
        }
      })
      .catch(() => setError(copy.loadFailed))
      .finally(() => setLoading(false));
  }, [id, accessToken, copy.invalidLink, copy.missing, copy.loadFailed]);

  function toggleItem(key) {
    setItemEdits((prev) => ({ ...prev, [key]: { keep: !prev[key]?.keep } }));
  }

  function addNewItem() {
    const label = newItemLabel.trim();
    if (!label) return;
    const price = Number(newItemPrice) || 0;
    setNewItems((prev) => [...prev, { id: `new-${Date.now()}`, name: label, qty: 1, unitPrice: price, price }]);
    setNewItemLabel("");
    setNewItemPrice("");
  }

  function removeNewItem(idx) {
    setNewItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function respond(
    action,
    {
      signatureName: sigName,
      signatureAgreement: sigAgreement,
      signatureDrawDataUrl: sigDraw,
    } = {},
  ) {
    setActionLoading(true);
    setError("");
    try {
      let requestedItems = null;
      if (action === "changes_requested") {
        // Build requested items list: kept existing + new items
        const services = estimate?.services || [];
        requestedItems = [
          ...services.filter((s) => itemEdits[s.id || s.name]?.keep !== false),
          ...newItems,
        ];
      }

      const res = await fetch(`/api/estimates/${id}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          token: accessToken,
          note: changesNote.trim(),
          ...(requestedItems !== null ? { requestedItems } : {}),
          ...(sigName ? { signatureName: sigName } : {}),
          ...(sigAgreement === true ? { signatureAgreement: true } : {}),
          ...(sigDraw ? { signatureDrawDataUrl: sigDraw } : {}),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setEstimate((prev) => ({ ...prev, status: json.status }));
        setActionDone(action);
        setShowChangesPanel(false);
        setShowSignaturePanel(false);
      } else {
        // Server told us the customer must sign first — open the panel.
        if (json.signatureRequired) {
          setShowSignaturePanel(true);
        }
        setError(json.error || "Action failed.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setActionLoading(false);
    }
  }

  function handleApproveClick() {
    if (estimate?.signatureRequired) {
      setError("");
      setShowSignaturePanel(true);
      return;
    }
    respond("approved");
  }

  function handleConfirmSignature() {
    const trimmed = signatureName.trim();
    if (trimmed.length < 2 || !signatureAgreement) {
      setError("Type your full name and confirm you agree before signing.");
      return;
    }
    respond("approved", {
      signatureName: trimmed,
      signatureAgreement: true,
      // The drawn signature is optional — the server treats `typed` as
      // the canonical method when this is empty.
      signatureDrawDataUrl: signatureDraw || "",
    });
  }

  const status = estimate ? String(estimate.status || "draft").toLowerCase() : "";
  const canRespond = status === "sent";

  if (loading) {
    // Skeleton mirrors the loaded layout so the page doesn't jump on hydrate.
    return (
      <div className="min-h-screen bg-slate-50 py-10 px-4">
        <div className="mx-auto max-w-2xl animate-pulse">
          <div className="mb-6 flex items-start justify-between">
            <div className="space-y-2">
              <div className="h-3 w-24 rounded bg-slate-200" />
              <div className="h-6 w-40 rounded bg-slate-200" />
            </div>
            <div className="h-6 w-24 rounded-full bg-slate-200" />
          </div>
          <div className="mb-4 h-24 rounded-2xl border border-slate-200 bg-white" />
          <div className="mb-4 h-40 rounded-2xl border border-slate-200 bg-white" />
          <div className="h-32 rounded-2xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error && !estimate) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow text-center">
          <div className="text-lg font-bold text-slate-800">{copy.notFound}</div>
          <div className="mt-2 text-sm text-slate-500">{error}</div>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") window.location.reload();
            }}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-700"
          >
            {copy.tryAgain}
          </button>
        </div>
      </div>
    );
  }

  const STATUS_CONFIG = statusConfig(copy);
  const statusConf = STATUS_CONFIG[status] || STATUS_CONFIG.sent;
  const services = estimate?.services || [];

  const branding = estimate?.branding || {};
  const logoPlacement = branding.logoPlacement || "top_left";
  const logoAlignmentClass =
    logoPlacement === "top_right"
      ? "justify-end"
      : logoPlacement === "top_center"
        ? "justify-center"
        : "justify-start";

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 print:bg-white print:py-0">
      <div className="mx-auto max-w-2xl">
        {branding.logoUrl ? (
          <div className={`mb-4 flex ${logoAlignmentClass}`}>
            {/* Public-page branding header. Plain <img> avoids next/image
                config for arbitrary tenant CDN hosts and keeps the print
                view consistent. */}
            <img
              src={branding.logoUrl}
              alt={branding.companyName ? `${branding.companyName} logo` : "Company logo"}
              className="max-h-16 max-w-[240px] object-contain"
            />
          </div>
        ) : null}

        {/* Header */}
        <div className="mb-6 flex items-start justify-between print:mb-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              {branding.companyName ? branding.companyName : "Estimate"}
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {estimate.estimateNumber || `#${id.slice(-6).toUpperCase()}`}
            </h1>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusConf.cls}`}>
            {statusConf.label}
          </span>
        </div>

        {/* Client + address */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mb-4 print:shadow-none">
          <div className="text-sm font-semibold text-slate-900">{estimate.clientName}</div>
          {estimate.clientPhone ? (
            <div className="mt-1 text-sm text-slate-500">{copy.phone}: {estimate.clientPhone}</div>
          ) : null}
          {estimate.clientEmail ? (
            <div className="mt-1 text-sm text-slate-500">Email: {estimate.clientEmail}</div>
          ) : null}
          {estimate.address ? (
            <div className="mt-1 text-sm text-slate-500">{estimate.address}</div>
          ) : null}
        </div>

        {estimate.visualProposal?.resultImageDataUrl ||
        estimate.visualProposal?.sourceImageDataUrl ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mb-4 print:shadow-none">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {copy.visualization}
            </div>
            <img
              src={
                estimate.visualProposal.resultImageDataUrl ||
                estimate.visualProposal.sourceImageDataUrl
              }
              alt={copy.proposed}
              className="w-full max-h-80 object-contain rounded-lg border border-slate-100"
            />
            {estimate.visualProposal.prompt ? (
              <p className="mt-3 text-sm text-slate-600">{estimate.visualProposal.prompt}</p>
            ) : null}
          </div>
        ) : null}

        {/* Line items */}
        {services.length > 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mb-4 print:shadow-none">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.services}</div>
            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_60px_90px_80px] gap-2 border-b border-slate-100 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <span>{copy.item}</span>
                <span className="text-right">{copy.qty}</span>
                <span className="text-right">{copy.unit}</span>
                <span className="text-right">{copy.total}</span>
              </div>
              {services.map((s, i) => {
                const qty = Number(s.qty || 1);
                const unit = Number(s.unitPrice ?? s.price ?? 0);
                const total = Number(s.price ?? (qty * unit));
                const shortDescription = lineItemShortDescription(s);
                return (
                  <div key={s.id || i} className="grid grid-cols-[1fr_60px_90px_80px] gap-2 text-sm text-slate-800">
                    <span>
                      <span className="font-medium">{s.name || "-"}</span>
                      {shortDescription ? (
                        <span className="mt-0.5 block text-xs font-normal text-slate-500">
                          {shortDescription}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-right text-slate-600">{qty}</span>
                    <span className="text-right text-slate-600">{formatMoney(unit)}</span>
                    <span className="text-right font-semibold">{formatMoney(total)}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 border-t border-slate-100 pt-3 space-y-1 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{copy.subtotal}</span>
                <span>{formatMoney(estimate.subtotal)}</span>
              </div>
              {Number(estimate.tax) > 0 ? (
                <div className="flex justify-between text-slate-600">
                  <span>{copy.tax}</span>
                  <span>{formatMoney(estimate.tax)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-base font-bold text-slate-900">
                <span>{copy.total}</span>
                <span>{formatMoney(estimate.total)}</span>
              </div>
            </div>
          </div>
        ) : null}

        {/* Job description */}
        {customerFacingEstimateNotes(estimate.notes) ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mb-4 print:shadow-none">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.description}</div>
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {customerFacingEstimateNotes(estimate.notes)}
            </p>
          </div>
        ) : null}

        {/* Signed evidence — surfaces the typed name + drawn signature
            back to the customer on already-approved estimates so they
            can confirm what they signed when they revisit the link. */}
        {estimate.signature?.name ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm mb-4 print:shadow-none">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">{copy.signed}</div>
            <div className="text-base font-semibold text-slate-900" style={{ fontFamily: "'Brush Script MT','Comic Sans MS',cursive" }}>
              {estimate.signature.name}
            </div>
            {estimate.signature.signedAt ? (
              <div className="mt-1 text-xs text-slate-600">
                {new Date(estimate.signature.signedAt).toLocaleString()}
              </div>
            ) : null}
            {estimate.signature.dataUrl ? (
              <img
                src={estimate.signature.dataUrl}
                alt={copy.drawnSignature}
                className="mt-3 max-h-32 rounded-lg border border-emerald-200 bg-white p-2"
              />
            ) : null}
          </div>
        ) : null}

        {/* Client actions */}
        {canRespond && !actionDone ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mb-4 print:hidden">
            <div className="mb-3 text-sm font-semibold text-slate-800">{copy.yourResponse}</div>

            {showChangesPanel ? (
              <div>
                {/* Item checklist */}
                {services.length > 0 ? (
                  <div className="mb-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {copy.keepRemove}
                    </div>
                    <div className="space-y-2">
                      {services.map((s) => {
                        const key = s.id || s.name;
                        const kept = itemEdits[key]?.keep !== false;
                        return (
                          <label
                            key={key}
                            className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-4 text-sm transition min-h-[52px] ${kept ? "border-slate-200 bg-white" : "border-rose-200 bg-rose-50 opacity-60"}`}
                          >
                            <input
                              type="checkbox"
                              checked={kept}
                              onChange={() => toggleItem(key)}
                              className="h-5 w-5 rounded accent-emerald-600"
                            />
                            <span className={`flex-1 ${kept ? "text-slate-800" : "text-rose-700 line-through"}`}>
                              <span className="font-medium">{s.name}</span>
                              {lineItemShortDescription(s) ? (
                                <span className="mt-0.5 block text-xs font-normal text-slate-500">
                                  {lineItemShortDescription(s)}
                                </span>
                              ) : null}
                            </span>
                            <span className="text-slate-500">{formatMoney(s.price)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Add new items */}
                <div className="mb-4">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {copy.addItems}
                  </div>
                  {newItems.map((item, idx) => (
                    <div key={item.id} className="mb-2 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm">
                      <span className="flex-1 font-medium text-blue-800">{item.name}</span>
                      {item.price > 0 ? <span className="text-blue-600">{formatMoney(item.price)}</span> : null}
                      <button
                        type="button"
                        onClick={() => removeNewItem(idx)}
                        aria-label="Remove item"
                        className="ml-2 inline-flex h-8 w-8 items-center justify-center rounded-full text-rose-500 hover:bg-rose-100 hover:text-rose-700 font-bold text-base leading-none"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newItemLabel}
                      onChange={(e) => setNewItemLabel(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addNewItem()}
                      placeholder="Item or request (e.g. Paint trim white)"
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
                    />
                    <input
                      type="number"
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder="$ (opt.)"
                      className="w-24 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
                    />
                    <button
                      type="button"
                      onClick={addNewItem}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                    >
                      {copy.add}
                    </button>
                  </div>
                </div>

                {/* Note */}
                <div className="mb-4">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{copy.additionalNote}</div>
                  <textarea
                    value={changesNote}
                    onChange={(e) => setChangesNote(e.target.value)}
                    placeholder="Describe any other changes you'd like..."
                    rows={3}
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-slate-500"
                  />
                </div>

                {error ? <p className="mb-3 text-xs text-rose-600">{error}</p> : null}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => respond("changes_requested")}
                    disabled={actionLoading}
                    className="flex-1 rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-white hover:bg-amber-400 disabled:opacity-60"
                  >
                    {actionLoading ? copy.sending : copy.sendChange}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChangesPanel(false)}
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copy.back}
                  </button>
                </div>
              </div>
            ) : showSignaturePanel ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                  <div className="text-sm font-semibold text-emerald-800">
                    {copy.signToApprove}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700">
                    {Number.isFinite(Number(estimate?.signatureThreshold)) && Number(estimate?.signatureThreshold) > 0
                      ? `This estimate exceeds ${formatMoney(estimate.signatureThreshold)}. Please type your full legal name to confirm.`
                      : copy.typeName}
                  </div>
                </div>
                <label className="block text-xs font-semibold text-slate-600" htmlFor="signature-name">
                  {copy.fullName}
                </label>
                <input
                  id="signature-name"
                  type="text"
                  value={signatureName}
                  onChange={(e) => setSignatureName(e.target.value)}
                  placeholder={copy.typeFullName}
                  autoComplete="name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold tracking-wide text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                  style={{ fontFamily: "'Brush Script MT','Comic Sans MS',cursive" }}
                />
                <div className="mt-1">
                  <SignaturePad
                    value={signatureDraw}
                    onChange={setSignatureDraw}
                    label="Or draw your signature (optional)"
                    clearLabel="Clear"
                  />
                </div>
                <label className="flex min-h-[44px] items-start gap-3 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={signatureAgreement}
                    onChange={(e) => setSignatureAgreement(e.target.checked)}
                    className="mt-0.5 h-5 w-5 flex-shrink-0 cursor-pointer accent-emerald-600"
                    aria-label="I agree to the scope of work and total"
                  />
                  <span>
                    {copy.agree}
                  </span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmSignature}
                    disabled={actionLoading || signatureName.trim().length < 2 || !signatureAgreement}
                    className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {actionLoading ? copy.signing : copy.signApprove}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSignaturePanel(false);
                      setError("");
                    }}
                    disabled={actionLoading}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {copy.back}
                  </button>
                </div>
                {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleApproveClick}
                  disabled={actionLoading}
                  className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {actionLoading
                    ? copy.processing
                    : estimate?.signatureRequired
                      ? copy.approveSign
                      : copy.approve}
                </button>
                <button
                  type="button"
                  onClick={() => setShowChangesPanel(true)}
                  disabled={actionLoading}
                  className="w-full rounded-xl border border-amber-400 py-3 text-sm font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-60"
                >
                  {copy.requestChanges}
                </button>
                <button
                  type="button"
                  onClick={() => respond("declined")}
                  disabled={actionLoading}
                  className="w-full rounded-xl border border-rose-300 py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                >
                  {actionLoading ? copy.processing : copy.decline}
                </button>
                {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
              </div>
            )}
          </div>
        ) : null}

        {/* Post-action confirmation */}
        {actionDone ? (
          <div className={`rounded-2xl border p-5 text-center print:hidden ${
            actionDone === "approved"
              ? "border-emerald-200 bg-emerald-50"
              : actionDone === "declined"
              ? "border-rose-200 bg-rose-50"
              : "border-amber-200 bg-amber-50"
          }`}>
            <div className={`text-lg font-bold ${
              actionDone === "approved" ? "text-emerald-700"
              : actionDone === "declined" ? "text-rose-700"
              : "text-amber-700"
            }`}>
              {actionDone === "approved" ? copy.approved
                : actionDone === "declined" ? copy.declined
                : copy.changesRequested}
            </div>
            <div className="mt-1 text-sm text-slate-600">
              {actionDone === "approved"
                ? copy.approvedSub
                : actionDone === "declined"
                ? copy.declinedSub
                : copy.changesSub}
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-4 print:hidden">
          {accessToken ? (
            <a
              href={`/api/estimates/${id}/public/pdf?token=${encodeURIComponent(accessToken)}`}
              target="_blank"
              rel="noopener"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {locale === "es" ? "Descargar PDF" : "Download PDF"}
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => window.print()}
            className="text-xs text-slate-400 hover:text-slate-600"
          >
            Print / Save as PDF
          </button>
        </div>
      </div>
    </div>
  );
}


