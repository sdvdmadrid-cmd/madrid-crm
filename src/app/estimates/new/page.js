"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ClientSearchAutocomplete from "@/components/clients/ClientSearchAutocomplete";
import ClientForm, { EMPTY_CLIENT_FORM } from "@/components/clients/ClientForm";
import ClientFormModal from "@/components/clients/ClientFormModal";
import SimpleEstimateTable from "@/components/estimates/SimpleEstimateTable";
import DocumentPdfActions from "@/components/workspace/DocumentPdfActions";
import PlacesAutocomplete from "@/components/PlacesAutocomplete";
import {
  createInvoiceLineItem,
  normalizeInvoiceLineItemsForForm,
  normalizeInvoiceLineItemsForSave,
  sumInvoiceLineItemsTotals,
} from "@/lib/invoice-line-items";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { formatClientPickerLabel } from "@/lib/client-search";
import styles from "./estimates-new.module.css";
import { deriveServiceTitleFromScope } from "@/lib/estimate-pdf-content";
import { getUsStateTaxRate } from "@/lib/estimate-pricing";
import {
  customerDocumentServices,
  foldOverheadAndProfitLines,
} from "@/lib/trade-estimate-pricing";
import { listTradeEstimateTemplates } from "@/lib/trade-estimate-templates-core";
import {
  catalogItemKind,
  companyPricingFromProfile,
  computeSimpleEstimateMarkup,
  estimateLineUnitLabels,
  isLaborLine,
  mergeEstimateCatalog,
  tableHasLabor,
} from "@/lib/simple-estimate-table";
import { useTranslation } from "react-i18next";

function splitEstimateDocumentText(noteText) {
  const text = String(noteText || "").trim();
  if (!text) {
    return { workDescription: "", scopeOfWork: "", additionalNotes: "" };
  }

  const scopeMarker = "\n\nScope of work:\n";
  const notesMarker = "\n\nNotes:\n";
  const scopeIdx = text.indexOf(scopeMarker);
  const notesIdx = text.indexOf(notesMarker);

  if (scopeIdx === -1 && notesIdx === -1) {
    return { workDescription: text, scopeOfWork: "", additionalNotes: "" };
  }

  const workDescription = (
    scopeIdx >= 0 ? text.slice(0, scopeIdx) : notesIdx >= 0 ? text.slice(0, notesIdx) : text
  ).trim();

  let scopeOfWork = "";
  if (scopeIdx >= 0) {
    const scopeEnd = notesIdx > scopeIdx ? notesIdx : text.length;
    scopeOfWork = text.slice(scopeIdx + scopeMarker.length, scopeEnd).trim();
  }

  let additionalNotes = "";
  if (notesIdx >= 0) {
    additionalNotes = text.slice(notesIdx + notesMarker.length).trim();
  }

  return { workDescription, scopeOfWork, additionalNotes };
}

function joinEstimateDocumentText(workDescription, scopeOfWork, additionalNotes) {
  const parts = [];
  const work = String(workDescription || "").trim();
  const scope = String(scopeOfWork || "").trim();
  const notes = String(additionalNotes || "").trim();
  if (work) parts.push(work);
  if (scope) parts.push(`Scope of work:\n${scope}`);
  if (notes) parts.push(`Notes:\n${notes}`);
  return parts.join("\n\n");
}

function servicesToLineItems(services = [], fallbackSubtotal = 0) {
  const rows = foldOverheadAndProfitLines(Array.isArray(services) ? services : []);
  const billable = rows.filter(
    (item) => String(item?.id || "").toLowerCase() !== "discount",
  );

  if (billable.length === 0) {
    const amount = Math.max(0, toNumber(fallbackSubtotal, 0));
    if (amount <= 0) return [createInvoiceLineItem("line-1")];
    return normalizeInvoiceLineItemsForForm([
      {
        id: "line-1",
        description: "Services",
        quantity: 1,
        unitPrice: amount,
        price: amount,
      },
    ]);
  }

  const mapped = billable.map((item, index) => ({
    id: item.id || `line-${index + 1}`,
    description: item.name || item.label || item.description || "",
    details:
      item.details ||
      (item.name && item.description && item.description !== item.name
        ? item.description
        : ""),
    quantity: item.qty ?? item.quantity ?? 1,
    unitPrice: item.unitPrice ?? item.price ?? 0,
    price: item.price,
    amount: item.amount ?? item.price,
    source: item.source,
    sourceTrade: item.sourceTrade,
  }));
  return normalizeInvoiceLineItemsForForm(mapped).map((row, index) => ({
    ...row,
    source: mapped[index]?.source,
    sourceTrade: mapped[index]?.sourceTrade,
  }));
}

function buildServicesFromLineItems(lineItems, discountAmount, discountType, discountNumber) {
  const normalized = normalizeInvoiceLineItemsForSave(lineItems);
  const services = normalized.map((item, index) => {
    const qty = toNumber(item.quantity ?? item.qty, 1);
    const unitPrice = toNumber(item.unitPrice, 0);
    const storedPrice = toNumber(item.price ?? item.amount, NaN);
    const price = Number.isFinite(storedPrice)
      ? Number(storedPrice.toFixed(2))
      : Number((qty * unitPrice).toFixed(2));
    return {
      id: item.id || `line-${index + 1}`,
      name: String(item.description || item.label || "Service").trim() || "Service",
      description: String(item.details || "").trim(),
      qty,
      unitPrice,
      price,
    };
  });

  if (discountAmount > 0) {
    services.push({
      id: "discount",
      name: "Discount",
      qty: 1,
      unitPrice: -discountAmount,
      price: -discountAmount,
      discountType,
      discountValue: discountNumber,
    });
  }

  return services;
}

function formatEstimateStatus(status, t) {
  const key = String(status || "draft").trim().toLowerCase();
  const labels = {
    draft: t("estimateEditor.statusDraft"),
    sent: t("estimateEditor.statusSent"),
    approved: t("estimateEditor.statusApproved"),
    declined: t("estimateEditor.statusDeclined"),
    changes_requested: t("estimateEditor.statusChangesRequested"),
  };
  return labels[key] || key.replace(/_/g, " ");
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value) {
  return EMAIL_REGEX.test(String(value || "").trim());
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount || 0);
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function inferBaseAndDiscount(services = [], fallbackSubtotal = 0) {
  if (!Array.isArray(services) || services.length === 0) {
    return {
      basePrice: Math.max(0, toNumber(fallbackSubtotal, 0)),
      discountType: "amount",
      discount: 0,
    };
  }

  const discountItem = services.find((item) => String(item?.id || "").toLowerCase() === "discount");
  if (discountItem) {
    const parsedType = String(discountItem.discountType || "").toLowerCase();
    const discountType = parsedType === "percent" ? "percent" : "amount";
    const rawDiscountValue = toNumber(discountItem.discountValue, NaN);

    if (Number.isFinite(rawDiscountValue)) {
      const positive = services
        .filter((item) => String(item?.id || "").toLowerCase() !== "discount")
        .reduce((sum, item) => {
          const qty = toNumber(item?.qty, 1);
          const unitPrice = toNumber(item?.unitPrice, 0);
          const linePrice = toNumber(item?.price, qty * unitPrice);
          return sum + Math.max(0, linePrice);
        }, 0);
      return {
        basePrice: Number(Math.max(0, positive).toFixed(2)),
        discountType,
        discount: Number(Math.max(0, rawDiscountValue).toFixed(2)),
      };
    }
  }

  let positive = 0;
  let negative = 0;
  for (const item of services) {
    const qty = toNumber(item?.qty, 1);
    const unitPrice = toNumber(item?.unitPrice, 0);
    const linePrice = toNumber(item?.price, qty * unitPrice);
    if (linePrice >= 0) positive += linePrice;
    else negative += Math.abs(linePrice);
  }

  if (positive === 0 && negative === 0) {
    return {
      basePrice: Math.max(0, toNumber(fallbackSubtotal, 0)),
      discountType: "amount",
      discount: 0,
    };
  }

  return {
    basePrice: Number(positive.toFixed(2)),
    discountType: "amount",
    discount: Number(negative.toFixed(2)),
  };
}

export default function NewEstimatePage() {
  const { t } = useTranslation();
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50">
          <div className="text-sm text-slate-500">{t("estimateEditor.loadingPage")}</div>
        </div>
      }
    >
      <NewEstimatePageInner />
    </Suspense>
  );
}

function NewEstimatePageInner() {
  const { t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit") || "";
  const aiDraftParam = searchParams.get("aiDraft") || "";
  const clientIdParam = searchParams.get("clientId") || "";
  const tradeParam = searchParams.get("trade") || "";
  const [calculatorTrade, setCalculatorTrade] = useState(tradeParam || "");
  const calculatorTradeRef = useRef(tradeParam || "");
  const companyProfileRef = useRef(null);
  const [calculatorMarkup, setCalculatorMarkup] = useState(0);

  const [clientPrefix, setClientPrefix] = useState("");
  const [clientFirstName, setClientFirstName] = useState("");
  const [clientLastName, setClientLastName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");

  const [streetName, setStreetName] = useState("");
  const [city, setCity] = useState("");
  const [stateField, setStateField] = useState("");
  const [zipCode, setZipCode] = useState("");

  const [billingStreetName, setBillingStreetName] = useState("");
  const [billingCity, setBillingCity] = useState("");
  const [billingState, setBillingState] = useState("");
  const [billingZip, setBillingZip] = useState("");
  const [sameAsBilling, setSameAsBilling] = useState(true);

  const [workDescription, setWorkDescription] = useState("");
  const [optimizingKey, setOptimizingKey] = useState("");
  const [visualProposal, setVisualProposal] = useState(null);
  const [scopeOfWork, setScopeOfWork] = useState("");
  const [additionalNotes, setAdditionalNotes] = useState("");
  const [lineItems, setLineItems] = useState([
    { ...createInvoiceLineItem("line-1"), unitPrice: "", price: "", amount: "" },
  ]);
  const tradeTemplates = useMemo(() => listTradeEstimateTemplates(), []);
  const [catalogItems, setCatalogItems] = useState([]);
  const [showAllTemplates, setShowAllTemplates] = useState(false);
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [clientForm, setClientForm] = useState(EMPTY_CLIENT_FORM);
  const [clientSaving, setClientSaving] = useState(false);
  const [companyPricing, setCompanyPricing] = useState({
    overheadApplies: false,
    profitApplies: false,
    overheadOn: false,
    profitOn: false,
    overheadPct: 0,
    profitPct: 0,
  });
  const [overheadPctInput, setOverheadPctInput] = useState("");
  const [profitPctInput, setProfitPctInput] = useState("");
  const markupSeedRef = useRef("");
  const [estimateCreatedAt, setEstimateCreatedAt] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [discountType, setDiscountType] = useState("amount");
  const [discount, setDiscount] = useState("");
  const [taxRate, setTaxRate] = useState("");
  const [sendViaEmail, setSendViaEmail] = useState(true);
  const [sendViaText, setSendViaText] = useState(false);

  const [statusMessage, setStatusMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingStatus, setEditingStatus] = useState("");
  const [deliveryNotice, setDeliveryNotice] = useState("");

  // Per-field validation. Empty string = no error.
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Track unsaved changes for the beforeunload guard. The initial mount
  // and the editId backfill set this back to false so users only see the
  // warning after they actually edit something.
  const [isDirty, setIsDirty] = useState(false);
  const hydratingRef = useRef(false);
  const editHydrationTokenRef = useRef(0);

  // The user typed a tax rate manually — stop auto-filling from state.
  const taxRateManualRef = useRef(false);

  const [selectedClientId, setSelectedClientId] = useState("");
  const [clientSearchLabel, setClientSearchLabel] = useState("");

  // Preview-before-send: pause the "Save & Send" flow on a modal that
  // mirrors the customer-facing email. The contractor confirms before the
  // email actually leaves. Setting this to true never bypasses validation.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [clientPrefillLoading, setClientPrefillLoading] = useState(
    Boolean(clientIdParam && !editId),
  );
  const [editHydrating, setEditHydrating] = useState(Boolean(editId));

  const lineItemsTotal = useMemo(
    () => sumInvoiceLineItemsTotals(lineItems),
    [lineItems],
  );

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.__fieldbaseEstimateEditorSnapshot = () => ({
      workDescription,
      scopeOfWork,
      lineItems: (Array.isArray(lineItems) ? lineItems : []).map((row) => ({
        description: row.description || row.label || "",
        qty: row.quantity ?? row.qty,
        unitPrice: row.unitPrice ?? row.rate,
      })),
    });
    return () => {
      if (window.__fieldbaseEstimateEditorSnapshot) {
        delete window.__fieldbaseEstimateEditorSnapshot;
      }
    };
  }, [lineItems, scopeOfWork, workDescription]);

  const handleLineItemsChange = (nextItems) => {
    setLineItems(nextItems);
    const total = sumInvoiceLineItemsTotals(nextItems);
    setBasePrice(total > 0 ? String(total) : "");
  };
  const basePriceNumber = useMemo(
    () => Math.max(0, toNumber(basePrice, 0) || lineItemsTotal),
    [basePrice, lineItemsTotal],
  );
  const discountNumber = useMemo(() => Math.max(0, toNumber(discount, 0)), [discount]);
  const discountAmount = useMemo(() => {
    if (discountType === "percent") {
      const percent = Math.min(100, Math.max(0, discountNumber));
      return Number(((basePriceNumber * percent) / 100).toFixed(2));
    }
    return Number(Math.min(basePriceNumber, discountNumber).toFixed(2));
  }, [basePriceNumber, discountNumber, discountType]);
  const subtotal = useMemo(
    () => Math.max(0, Number((basePriceNumber - discountAmount).toFixed(2))),
    [basePriceNumber, discountAmount],
  );
  const markedPretax = useMemo(
    () => Number((subtotal + Math.max(0, Number(calculatorMarkup) || 0)).toFixed(2)),
    [subtotal, calculatorMarkup],
  );
  const taxAmount = useMemo(() => {
    const rate = Math.max(0, toNumber(taxRate, 0));
    return Number(((markedPretax * rate) / 100).toFixed(2));
  }, [markedPretax, taxRate]);
  const estimateTotal = useMemo(
    () => Number((markedPretax + taxAmount).toFixed(2)),
    [markedPretax, taxAmount],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/api/trade-estimate-templates");
        const payload = await getJsonOrThrow(res, t("estimateEditor.unableLoadTemplates"));
        const profession = payload?.data?.tradeProfession || "";
        if (!cancelled && profession) {
          setCalculatorTrade((prev) => prev || profession);
          calculatorTradeRef.current = profession;
        }
      } catch (err) {
        if (!cancelled) {
          setStatusMessage(err.message || t("estimateEditor.unableLoadTemplates"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [catalogRes, profileRes] = await Promise.all([
          apiFetch("/api/services-catalog"),
          apiFetch("/api/company-profile"),
        ]);
        const catalogPayload = await getJsonOrThrow(
          catalogRes,
          t("estimateEditor.unableLoadCatalog"),
        );
        const profilePayload = await getJsonOrThrow(
          profileRes,
          t("estimateEditor.unableLoadCompany"),
        );
        if (cancelled) return;
        setCatalogItems(Array.isArray(catalogPayload?.data) ? catalogPayload.data : []);
        companyProfileRef.current = profilePayload?.data || {};
        const template = tradeTemplates.find(
          (row) => row.key === (calculatorTradeRef.current || tradeParam),
        );
        setCompanyPricing(
          companyPricingFromProfile(
            companyProfileRef.current,
            template?.defaultInputs || {},
            calculatorTradeRef.current || tradeParam,
          ),
        );
      } catch (err) {
        if (!cancelled) {
          setStatusMessage(err.message || t("estimateEditor.unableLoadCatalog"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t, tradeParam, tradeTemplates]);

  useEffect(() => {
    if (!companyProfileRef.current) return;
    const template = tradeTemplates.find(
      (row) => row.key === (calculatorTrade || tradeParam),
    );
    setCompanyPricing(
      companyPricingFromProfile(
        companyProfileRef.current,
        template?.defaultInputs || {},
        calculatorTrade || tradeParam,
      ),
    );
  }, [calculatorTrade, tradeParam, tradeTemplates]);

  useEffect(() => {
    const seed = [
      calculatorTrade || tradeParam,
      companyPricing.overheadApplies ? "1" : "0",
      companyPricing.profitApplies ? "1" : "0",
      companyPricing.overheadPct,
      companyPricing.profitPct,
    ].join("|");
    if (markupSeedRef.current === seed) return;
    markupSeedRef.current = seed;
    setOverheadPctInput(
      companyPricing.overheadApplies ? String(companyPricing.overheadPct) : "",
    );
    setProfitPctInput(
      companyPricing.profitApplies ? String(companyPricing.profitPct) : "",
    );
  }, [calculatorTrade, companyPricing, tradeParam]);

  const effectivePricing = useMemo(() => {
    const overheadApplies = Boolean(
      companyPricing.overheadApplies ?? companyPricing.overheadOn,
    );
    const profitApplies = Boolean(
      companyPricing.profitApplies ?? companyPricing.profitOn,
    );
    const overheadPct = overheadApplies
      ? Math.min(100, Math.max(0, Number(overheadPctInput) || 0))
      : 0;
    const profitPct = profitApplies
      ? Math.min(100, Math.max(0, Number(profitPctInput) || 0))
      : 0;
    return {
      overheadApplies,
      profitApplies,
      overheadOn: overheadApplies,
      profitOn: profitApplies,
      overheadPct,
      profitPct,
    };
  }, [companyPricing, overheadPctInput, profitPctInput]);

  useEffect(() => {
    if (editId || hydratingRef.current) return;
    const markup = computeSimpleEstimateMarkup(lineItemsTotal, effectivePricing);
    setCalculatorMarkup(markup.totalMarkup);
  }, [editId, effectivePricing, lineItemsTotal]);

  const simpleMarkup = useMemo(
    () => computeSimpleEstimateMarkup(lineItemsTotal, effectivePricing),
    [effectivePricing, lineItemsTotal],
  );
  const clientServices = useMemo(() => {
    const costServices = buildServicesFromLineItems(
      lineItems,
      discountAmount,
      discountType,
      discountNumber,
    );
    return customerDocumentServices(costServices, simpleMarkup.markedPretax);
  }, [
    discountAmount,
    discountNumber,
    discountType,
    lineItems,
    simpleMarkup.markedPretax,
  ]);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const previous = window.__fieldbaseEstimateEditorSnapshot;
    window.__fieldbaseEstimateEditorSnapshot = () => ({
      ...(typeof previous === "function" ? previous() : {}),
      overheadPct: overheadPctInput,
      profitPct: profitPctInput,
      overheadApplies: Boolean(companyPricing.overheadApplies ?? companyPricing.overheadOn),
      profitApplies: Boolean(companyPricing.profitApplies ?? companyPricing.profitOn),
      jobCost: lineItemsTotal,
      overheadAmount: simpleMarkup.overheadAmount,
      profitAmount: simpleMarkup.profitAmount,
      markedPretax: simpleMarkup.markedPretax,
      clientServices: (Array.isArray(clientServices) ? clientServices : []).map((row) => ({
        name: row.name,
        price: row.price,
      })),
    });
    return () => {
      window.__fieldbaseEstimateEditorSnapshot = previous;
    };
  }, [
    clientServices,
    companyPricing,
    lineItemsTotal,
    overheadPctInput,
    profitPctInput,
    simpleMarkup,
  ]);

  const tradeCatalogItems = useMemo(
    () =>
      mergeEstimateCatalog(calculatorTrade || tradeParam, catalogItems, tradeTemplates, {
        allTemplates: showAllTemplates,
      }),
    [calculatorTrade, catalogItems, showAllTemplates, tradeParam, tradeTemplates],
  );

  const serviceAddress = useMemo(
    () =>
      [
        streetName.trim(),
        city.trim(),
        [stateField.trim(), zipCode.trim()].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join(", "),
    [streetName, city, stateField, zipCode],
  );

  const combinedDocumentText = useMemo(
    () =>
      joinEstimateDocumentText(workDescription, scopeOfWork, additionalNotes).trim(),
    [workDescription, scopeOfWork, additionalNotes],
  );

  const displayEstimateDate =
    estimateCreatedAt || new Date().toISOString().slice(0, 10);

  function applyClient(client) {
    if (!client) return;
    if (!hydratingRef.current) setIsDirty(true);
    setSelectedClientId(String(client.id || client._id || "").trim());
    const nameParts = String(client.name || "").trim().split(/\s+/);
    setClientFirstName(nameParts[0] || "");
    setClientLastName(nameParts.slice(1).join(" "));
    setClientEmail(String(client.email || "").trim());
    setClientPhone(String(client.phone || "").trim());

    setStreetName(String(client.address || "").trim());
    setCity(String(client.city || "").trim());
    setStateField(String(client.state || "").trim().toUpperCase().slice(0, 2));
    setZipCode(String(client.zip || client.zipCode || "").trim());

    const billingSame =
      client.billing_same_as_service === undefined
        ? true
        : Boolean(client.billing_same_as_service);
    setSameAsBilling(billingSame);
    if (!billingSame) {
      setBillingStreetName(String(client.billing_address || "").trim());
      setBillingCity(String(client.billing_city || "").trim());
      setBillingState(
        String(client.billing_state || "").trim().toUpperCase().slice(0, 2),
      );
      setBillingZip(String(client.billing_zip || "").trim());
    }

    setClientSearchLabel(formatClientPickerLabel(client));
  }

  useEffect(() => {
    if (!clientIdParam || editId) {
      setClientPrefillLoading(false);
      return;
    }
    let cancelled = false;
    setClientPrefillLoading(true);
    apiFetch(`/api/clients/${encodeURIComponent(clientIdParam)}`)
      .then((res) => getJsonOrThrow(res, t("estimateEditor.unableLoadClient")))
      .then((json) => {
        if (cancelled) return;
        const row = json?.data || json;
        if (row?.id) applyClient(row);
      })
      .catch(() => {
        if (!cancelled) {
          setStatusMessage(t("estimateEditor.unableLoadClientManual"));
        }
      })
      .finally(() => {
        if (!cancelled) setClientPrefillLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientIdParam, editId]);

  useEffect(() => {
    if (!editId) {
      setEditHydrating(false);
      return;
    }

    const loadToken = editHydrationTokenRef.current + 1;
    editHydrationTokenRef.current = loadToken;
    let cancelled = false;

    setEditHydrating(true);
    hydratingRef.current = true;
    apiFetch(`/api/estimates/${editId}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled || loadToken !== editHydrationTokenRef.current) return;
        if (!json.success) return;

        const e = json.data;
        setEditingStatus(e.status || "");

        const nameParts = (e.clientName || "").trim().split(/\s+/);
        setClientFirstName(nameParts[0] || "");
        setClientLastName(nameParts.slice(1).join(" ") || "");
        setClientEmail(e.clientEmail || "");
        setClientPhone(e.clientPhone || "");

        setStreetName(e.address || "");
        const parsedNotes = splitEstimateDocumentText(e.notes || "");
        setWorkDescription(parsedNotes.workDescription);
        setScopeOfWork(parsedNotes.scopeOfWork);
        setAdditionalNotes(parsedNotes.additionalNotes);
        if (e.visualProposal) setVisualProposal(e.visualProposal);
        const loadedLines = servicesToLineItems(e.services, e.subtotal);
        setLineItems(loadedLines);
        setEstimateCreatedAt(
          e.createdAt ? String(e.createdAt).slice(0, 10) : "",
        );

        const inferred = inferBaseAndDiscount(e.services, e.subtotal);
        setBasePrice(String(inferred.basePrice || ""));
        setDiscountType(inferred.discountType || "amount");
        setDiscount(String(inferred.discount || ""));
        const loadedLineSum = sumInvoiceLineItemsTotals(loadedLines);
        const safeTax = Math.max(0, toNumber(e.tax, 0));
        const storedPretax = Math.max(0, Number((toNumber(e.total, 0) - safeTax).toFixed(2)));
        setCalculatorMarkup(Math.max(0, Number((storedPretax - loadedLineSum).toFixed(2))));

        const taxBase = storedPretax > 0 ? storedPretax : Math.max(0, toNumber(e.subtotal, 0));
        const inferredTaxRate = taxBase > 0 ? Number(((safeTax / taxBase) * 100).toFixed(2)) : 0;
        setTaxRate(String(inferredTaxRate || ""));
        if (inferredTaxRate > 0) {
          // The persisted rate counts as "manually set" so we don't clobber it
          // when the state field is reapplied on autofill.
          taxRateManualRef.current = true;
        }
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled || loadToken !== editHydrationTokenRef.current) return;
        // Reset dirty flag on the next tick once all state writes have flushed.
        setTimeout(() => {
          if (cancelled || loadToken !== editHydrationTokenRef.current) return;
          hydratingRef.current = false;
          setIsDirty(false);
          setEditHydrating(false);
        }, 0);
      });

    return () => {
      cancelled = true;
    };
  }, [editId]);

  // Hydrate the form from an AI-drafted estimate when the bubble hands one
  // off via ?aiDraft=<base64>. Skipped when ?edit=<id> is also present so
  // the editor flow keeps its precedence over the assistant. Best-effort —
  // a malformed payload simply leaves the form empty.
  useEffect(() => {
    if (editId) return;
    if (!aiDraftParam) return;

    let draft;
    try {
      if (typeof window !== "undefined") {
        const binary = window.atob(aiDraftParam);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        // `escape() + decodeURIComponent` is deprecated and silently
        // mangles non-Latin characters (Polish, accented Spanish, emoji).
        // TextDecoder('utf-8') round-trips the same UTF-8 payload that
        // the AI bubble produces via btoa(encodeURIComponent(...)).
        const decoded = new TextDecoder("utf-8").decode(bytes);
        draft = decoded ? JSON.parse(decoded) : null;
      } else {
        draft = null;
      }
    } catch {
      draft = null;
    }
    if (!draft || typeof draft !== "object") return;

    hydratingRef.current = true;
    try {
      const nameParts = String(draft.clientName || "").trim().split(/\s+/);
      if (nameParts[0]) setClientFirstName(nameParts[0]);
      if (nameParts.length > 1) setClientLastName(nameParts.slice(1).join(" "));
      if (draft.address) setStreetName(String(draft.address));

      const scopeLines = [
        String(draft.scopeNotes || "").trim(),
        Array.isArray(draft.assumptions) && draft.assumptions.length
          ? `Assumptions:\n- ${draft.assumptions.join("\n- ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (scopeLines) setWorkDescription(scopeLines);

      const subtotal = Number(draft.subtotal) || 0;
      if (subtotal > 0) setBasePrice(String(subtotal.toFixed(2)));
    } finally {
      setTimeout(() => {
        hydratingRef.current = false;
        // Mark dirty so the unload guard fires if the contractor closes
        // the tab without saving an AI-drafted estimate.
        setIsDirty(true);
      }, 0);
    }
  }, [editId, aiDraftParam]);

  // Auto-fill US state sales tax when the user picks a state and hasn't
  // overridden the rate manually. Reuses the existing rate table from
  // estimate-pricing instead of asking the contractor to memorize rates.
  useEffect(() => {
    if (taxRateManualRef.current) return;
    if (!stateField) return;
    const rate = getUsStateTaxRate(stateField);
    if (rate > 0) {
      setTaxRate(String(rate));
    }
  }, [stateField]);

  // Warn before unload when there are unsaved edits.
  useEffect(() => {
    if (!isDirty) return undefined;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Mark form dirty whenever any user-editable field changes (skip during the
  // initial editId backfill).
  useEffect(() => {
    if (hydratingRef.current) return;
    setIsDirty(true);
  }, [
    clientPrefix,
    clientFirstName,
    clientLastName,
    clientEmail,
    clientPhone,
    streetName,
    city,
    stateField,
    zipCode,
    billingStreetName,
    billingCity,
    billingState,
    billingZip,
    sameAsBilling,
    workDescription,
    scopeOfWork,
    additionalNotes,
    lineItems,
    basePrice,
    discountType,
    discount,
    taxRate,
    calculatorMarkup,
    sendViaEmail,
    sendViaText,
    visualProposal,
  ]);

  // Compute live field errors. Surfaced visually only after the first submit
  // attempt or when the field has been touched.
  const liveErrors = useMemo(() => {
    const errors = {};
    if (!clientFirstName.trim()) errors.clientFirstName = t("estimateEditor.firstNameRequired");
    if (clientEmail.trim() && !isValidEmail(clientEmail)) {
      errors.clientEmail = t("estimateEditor.invalidEmail");
    }
    if (!streetName.trim()) errors.streetName = t("estimateEditor.serviceAddressRequired");
    if (basePriceNumber <= 0 && lineItemsTotal <= 0) {
      errors.basePrice = t("estimateEditor.lineItemRequired");
    }
    if (discountType === "percent" && discountNumber > 100) {
      errors.discount = t("estimateEditor.discountPercentMax");
    }
    if (discountType === "amount" && discountNumber > basePriceNumber) {
      errors.discount = t("estimateEditor.discountExceeds");
    }
    return errors;
  }, [
    clientFirstName,
    clientEmail,
    streetName,
    basePriceNumber,
    lineItemsTotal,
    discountType,
    discountNumber,
    t,
  ]);

  const showError = (key) =>
    (submitAttempted || fieldErrors[key] === "touched") && liveErrors[key]
      ? liveErrors[key]
      : "";

  const touchField = (key) =>
    setFieldErrors((prev) => ({ ...prev, [key]: "touched" }));

  /**
   * Validate the form for the requested next status. Combines the granular
   * liveErrors (from Package A's quick-wins audit) with the send-channel
   * checks that only apply when the contractor is actually sending. Returns
   * true when the form is ready to be persisted.
   */
  function validateForSave(nextStatus) {
    setSubmitAttempted(true);
    const blocking = Object.entries(liveErrors).filter(([, message]) => message);
    if (blocking.length > 0) {
      setStatusMessage(
        blocking.length === 1
          ? blocking[0][1]
          : t("estimateEditor.fixHighlighted"),
      );
      return false;
    }
    if (clientPrefillLoading || editHydrating) {
      setStatusMessage(t("estimateEditor.stillLoading"));
      return false;
    }
    if (nextStatus === "sent" && !sendViaEmail && !sendViaText) {
      setStatusMessage(t("estimateEditor.selectChannel"));
      return false;
    }
    if (nextStatus === "sent" && sendViaEmail && !clientEmail.trim()) {
      setStatusMessage(t("estimateEditor.emailRequired"));
      return false;
    }
    if (nextStatus === "sent" && sendViaText && !clientPhone.trim()) {
      setStatusMessage(t("estimateEditor.phoneRequired"));
      return false;
    }
    return true;
  }

  /**
   * Entry point bound to UI buttons. For drafts we save immediately; for
   * "sent" we first show the preview modal so the contractor sees what the
   * customer will actually receive before the email leaves.
   */
  function handleSaveClick(nextStatus) {
    setStatusMessage("");
    setDeliveryNotice("");
    if (!validateForSave(nextStatus)) return;
    if (nextStatus === "sent") {
      setPreviewOpen(true);
      return;
    }
    save("draft");
  }

  async function save(nextStatus) {
    // Defense-in-depth: the modal already validated, but if save() is
    // called directly we keep guarding here.
    if (!validateForSave(nextStatus)) return;
    setDeliveryNotice("");

    const fullClientName = [clientPrefix, clientFirstName.trim(), clientLastName.trim()]
      .filter(Boolean)
      .join(" ");

    const fullAddress = [
      streetName.trim(),
      city.trim(),
      [stateField.trim(), zipCode.trim()].filter(Boolean).join(" "),
    ]
      .filter(Boolean)
      .join(", ");

    const billingAddress = sameAsBilling
      ? fullAddress
      : [
          billingStreetName.trim(),
          billingCity.trim(),
          [billingState.trim(), billingZip.trim()].filter(Boolean).join(" "),
        ]
          .filter(Boolean)
          .join(", ");

    const firstLineName = String(
      lineItems.find((row) => String(row.description || row.label || "").trim())
        ?.description ||
        lineItems.find((row) => String(row.description || row.label || "").trim())
          ?.label ||
        "",
    ).trim();
    const combinedNotes = joinEstimateDocumentText(
      workDescription.trim() || firstLineName,
      scopeOfWork,
      additionalNotes,
    ).trim();

    const services = buildServicesFromLineItems(
      lineItems,
      discountAmount,
      discountType,
      discountNumber,
    );

    const payload = {
      clientName: fullClientName,
      clientEmail: clientEmail.trim().toLowerCase(),
      clientPhone: clientPhone.trim(),
      address: fullAddress,
      billingAddress,
      services,
      subtotal: markedPretax,
      tax: taxAmount,
      total: estimateTotal,
      sendChannels: {
        email: sendViaEmail,
        text: sendViaText,
      },
      status: nextStatus,
      notes: combinedNotes,
      serviceTitle: deriveServiceTitleFromScope(combinedNotes),
      clientUuid: selectedClientId || clientIdParam || "",
      ...(visualProposal ? { visualProposal } : {}),
    };

    setSaving(true);
    try {
      const res = editId
        ? await apiFetch(`/api/estimates/${editId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await apiFetch("/api/estimates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const json = await getJsonOrThrow(
        res,
        editId ? t("estimateEditor.unableUpdate") : t("estimateEditor.unableCreate"),
      );

      // If the server tried to deliver the estimate but the email or SMS
      // failed, surface a soft warning so the contractor can resend instead
      // of silently believing the customer received it.
      const delivery = json?.data?.delivery;
      if (nextStatus === "sent" && delivery) {
        const failures = [];
        if (sendViaEmail && delivery.email && delivery.email.attempted && !delivery.email.sent) {
          failures.push(`email${delivery.email.error ? `: ${delivery.email.error}` : ""}`);
        }
        if (sendViaText && delivery.sms && delivery.sms.attempted && !delivery.sms.sent) {
          failures.push(`text${delivery.sms.error ? `: ${delivery.sms.error}` : ""}`);
        }
        if (failures.length > 0) {
          setDeliveryNotice(
            t("estimateEditor.deliveryFailed", { channels: failures.join(", ") }),
          );
          setIsDirty(false);
          const failedSaveId = String(json?.data?.id || editId || "").trim();
          if (!editId && failedSaveId) {
            router.push(
              `/estimates/new?edit=${encodeURIComponent(failedSaveId)}`,
            );
          }
          setSaving(false);
          return;
        }
      }

      setIsDirty(false);
      const savedId = String(json?.data?.id || editId || "").trim();
      const serialized = json?.data || {};

      if (!editId && savedId) {
        router.push(`/estimates/new?edit=${encodeURIComponent(savedId)}`);
        setStatusMessage(t("estimateEditor.savedKeepEditing"));
        return;
      }

      if (editId && savedId) {
        // Invalidate any in-flight edit hydration so a slow GET cannot
        // overwrite fields we just persisted.
        editHydrationTokenRef.current += 1;
        const savedNotes = String(serialized.notes || payload.notes || "").trim();
        const parsedSaved = splitEstimateDocumentText(savedNotes);
        setWorkDescription(parsedSaved.workDescription);
        setScopeOfWork(parsedSaved.scopeOfWork);
        setAdditionalNotes(parsedSaved.additionalNotes);
        setEditingStatus(serialized.status || editingStatus);
        setStatusMessage(t("estimateEditor.saved"));
        return;
      }

      router.push("/estimates");
    } catch (err) {
      setStatusMessage(err.message || t("estimateEditor.unableSave"));
    } finally {
      setSaving(false);
    }
  }

  async function optimizeEstimateText(input, { cleanOnly }) {
    const text = String(input || "").trim();
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 2) {
      setStatusMessage(t("estimateEditor.aiNeedWords"));
      return "";
    }
    const res = await apiFetch("/api/ai/description", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: text,
        cleanOnly: Boolean(cleanOnly),
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      throw new Error(payload?.error || t("estimateEditor.aiUnavailable"));
    }
    return String(payload?.data?.description || "").trim();
  }

  async function optimizeServiceLine(index) {
    const row = lineItems[index];
    if (!row || optimizingKey) return;
    setOptimizingKey(`service-${index}`);
    setStatusMessage("");
    try {
      const nextName = await optimizeEstimateText(row.label || row.description || "", {
        cleanOnly: true,
      });
      if (nextName) {
        updateLineItem(index, { description: nextName, label: nextName });
      }
    } catch (err) {
      setStatusMessage(err?.message || t("estimateEditor.aiUnavailable"));
    } finally {
      setOptimizingKey("");
    }
  }

  async function optimizeDescription() {
    if (optimizingKey) return;
    setOptimizingKey("description");
    setStatusMessage("");
    try {
      const nextDescription = await optimizeEstimateText(workDescription, {
        cleanOnly: false,
      });
      if (nextDescription) setWorkDescription(nextDescription);
    } catch (err) {
      setStatusMessage(err?.message || t("estimateEditor.aiUnavailable"));
    } finally {
      setOptimizingKey("");
    }
  }

  function updateLineItem(index, patch) {
    const next = lineItems.map((item, rowIndex) => {
      if (rowIndex !== index) return item;
      const merged = { ...item, ...patch };
      if ("unitPrice" in patch || "quantity" in patch || "qty" in patch) {
        const qty = Number(merged.quantity ?? merged.qty ?? 1);
        const unitRaw = merged.unitPrice;
        const unit = unitRaw === "" || unitRaw == null ? NaN : Number(unitRaw);
        if (Number.isFinite(qty) && Number.isFinite(unit)) {
          const amount = Number((qty * unit).toFixed(2));
          merged.price = amount;
          merged.amount = amount ? String(amount) : "";
        } else {
          merged.price = "";
          merged.amount = "";
        }
      }
      return merged;
    });
    handleLineItemsChange(next);
  }

  function removeLineItem(index) {
    const next = lineItems.filter((_, rowIndex) => rowIndex !== index);
    handleLineItemsChange(next.length > 0 ? next : [createInvoiceLineItem()]);
  }

  function addCatalogItem(item, requestedKind) {
    const kind = catalogItemKind(item);
    if ((kind === "labor" || isLaborLine({ description: item.name })) && tableHasLabor(lineItems)) {
      setStatusMessage(t("estimateEditor.laborAlreadyAdded"));
      return;
    }
    const name = String(item.name || "").trim();
    const lastIndex = lineItems.length - 1;
    const last = lineItems[lastIndex] || createInvoiceLineItem();
    const fillingCurrentLine = !last.catalogId;
    const nextLine = {
      ...last,
      description: name,
      label: name,
      details: String(item.description || name).trim() || name,
      quantity: last.quantity ?? last.qty ?? 1,
      qty: last.qty ?? last.quantity ?? 1,
      unitPrice: "",
      price: "",
      amount: "",
      source: last.source || "catalog",
      kind: requestedKind || kind,
      catalogId: item.id || item._id || `custom-${name || "material"}`,
      tradeKey: calculatorTrade || tradeParam || "",
      unit: estimateLineUnitLabels(
        {
          name,
          description: item.description || name,
          details: item.description || name,
          kind: requestedKind || kind,
          tradeKey: calculatorTrade || tradeParam,
        },
        calculatorTrade || tradeParam,
      ).unit,
    };
    if (fillingCurrentLine) {
      handleLineItemsChange(
        lineItems.length ? lineItems.map((line, index) => (index === lastIndex ? nextLine : line)) : [nextLine],
      );
    } else {
      handleLineItemsChange([
        ...lineItems,
        {
          ...createInvoiceLineItem(),
          description: name,
          label: name,
          details: String(item.description || name).trim() || name,
          quantity: 1,
          qty: 1,
          unitPrice: "",
          price: "",
          amount: "",
          source: "catalog",
          kind: requestedKind || kind,
          catalogId: item.id || item._id || `custom-${name || "material"}`,
          tradeKey: calculatorTrade || tradeParam || "",
          unit: estimateLineUnitLabels(
            {
              name,
              description: item.description || name,
              details: item.description || name,
              kind: requestedKind || kind,
              tradeKey: calculatorTrade || tradeParam,
            },
            calculatorTrade || tradeParam,
          ).unit,
        },
      ]);
    }
    setIsDirty(true);
  }

  return (
    <div className={`fb-estimate-form ${styles.shell}`}>
      <header className={styles.header}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push("/estimates")}
            aria-label={t("estimateEditor.backAria")}
            className={styles.btnSecondary}
          >
            {t("estimateEditor.back")}
          </button>
          <div>
            <h1 className={styles.headerTitle}>
              {editId ? t("estimateEditor.editTitle") : t("estimateEditor.newTitle")}
            </h1>
            {editId && editingStatus === "changes_requested" ? (
              <span className={styles.cardHint}>{t("estimateEditor.changesRequested")}</span>
            ) : null}
          </div>
        </div>
        <div className={styles.headerActions}>
          {editId ? (
            <DocumentPdfActions
              pdfUrl={`/api/estimates/${editId}/pdf`}
              printLabel={t("estimateEditor.printEstimate")}
              downloadLabel={t("estimateEditor.downloadPdf")}
            />
          ) : null}
          <button
            type="button"
            onClick={() => handleSaveClick("draft")}
            disabled={saving || clientPrefillLoading || editHydrating}
            aria-label={t("estimateEditor.saveDraftAria")}
            className={styles.btnSecondary}
          >
            {clientPrefillLoading || editHydrating
              ? t("estimateEditor.loading")
              : saving
                ? t("estimateEditor.saving")
                : t("estimateEditor.saveDraft")}
          </button>
          <button
            type="button"
            onClick={() => handleSaveClick("sent")}
            disabled={saving || clientPrefillLoading || editHydrating}
            aria-label={editId && editingStatus === "changes_requested" ? t("estimateEditor.saveResendAria") : t("estimateEditor.saveSendAria")}
            className={styles.btnPrimary}
          >
            {saving ? t("estimateEditor.savingShort") : editId && editingStatus === "changes_requested" ? t("estimateEditor.saveResend") : t("estimateEditor.saveSend")}
          </button>
        </div>
      </header>

      <form
        className={styles.main}
        autoComplete="off"
        onSubmit={(event) => event.preventDefault()}
        data-form-type="other"
        aria-busy={editHydrating || clientPrefillLoading}
      >
        {deliveryNotice ? (
          <div role="alert" className={`${styles.alert} ${styles.alertWarn}`}>
            {deliveryNotice}
          </div>
        ) : null}
        {editHydrating ? (
          <div role="status" className={`${styles.alert} ${styles.alertInfo}`}>
            {t("estimateEditor.loadingEstimate")}
          </div>
        ) : null}
        {statusMessage ? (
          <div role="alert" className={`${styles.alert} ${styles.alertInfo}`}>
            {statusMessage}
          </div>
        ) : null}

        <div className={styles.simpleEstimate}>
          <section
            className={`${styles.card} ${styles.cardCompact} ${styles.clientCard}`}
            data-testid="estimate-client-card"
          >
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>{t("estimateEditor.clientInformation")}</h2>
            </div>
            <p className={styles.cardHint}>{t("estimateEditor.createOrSearchClient")}</p>
            <div className={styles.searchWrap}>
              <ClientSearchAutocomplete
                limit={25}
                clearOnSelect={false}
                showHint={false}
                value={clientSearchLabel}
                onValueChange={setClientSearchLabel}
                onClear={() => {
                  setSelectedClientId("");
                  setClientSearchLabel("");
                }}
                onSelect={applyClient}
                placeholder={t("estimateEditor.searchClients")}
                allowCreate
                onCreateClient={() => {
                  setClientForm({
                    ...EMPTY_CLIENT_FORM,
                    name: clientSearchLabel.trim(),
                  });
                  setCreateClientOpen(true);
                }}
              />
            </div>
            <button
              type="button"
              className={styles.btnSecondary}
              data-testid="estimate-create-client"
              onClick={() => {
                setClientForm({
                  ...EMPTY_CLIENT_FORM,
                  name: clientSearchLabel.trim(),
                });
                setCreateClientOpen(true);
              }}
            >
              {t("estimateEditor.createClient")}
            </button>
            {selectedClientId || clientFirstName ? (
              <p className={styles.cardHint} data-testid="estimate-selected-client">
                {[clientFirstName, clientLastName].filter(Boolean).join(" ")}
                {clientEmail ? ` · ${clientEmail}` : ""}
                {serviceAddress ? ` · ${serviceAddress}` : ""}
              </p>
            ) : null}
            {showError("clientFirstName") ? (
              <p className={styles.errorText}>{showError("clientFirstName")}</p>
            ) : null}
            {!streetName.trim() ? (
              <label className={`${styles.field} ${styles.fieldTight}`}>
                {t("estimateEditor.propertyAddress")}
                <PlacesAutocomplete
                  id="service-address"
                  value={streetName}
                  onChange={setStreetName}
                  onSelect={(place) => {
                    setStreetName(place.street || "");
                    if (place.city) setCity(place.city);
                    if (place.state) setStateField(place.state);
                    if (place.zip) setZipCode(place.zip);
                  }}
                  placeholder={t("estimateEditor.streetAddress")}
                  inputClass={styles.input}
                />
              </label>
            ) : null}
            {showError("streetName") ? (
              <p className={styles.errorText}>{showError("streetName")}</p>
            ) : null}
          </section>

          <SimpleEstimateTable
            t={t}
            lineItems={lineItems}
            catalogItems={tradeCatalogItems}
            tradeKey={calculatorTrade || tradeParam}
            templates={tradeTemplates}
            showAllTemplates={showAllTemplates}
            onTradeChange={(nextTrade) => {
              calculatorTradeRef.current = nextTrade;
              setCalculatorTrade(nextTrade);
              const kept = lineItems.filter((row) => row.tradeKey === nextTrade);
              handleLineItemsChange(
                kept.length
                  ? kept
                  : [{ ...createInvoiceLineItem("line-1"), unitPrice: "", price: "", amount: "" }],
              );
            }}
            onShowAllTemplates={setShowAllTemplates}
            disabled={clientPrefillLoading || saving || editHydrating}
            onChangeLine={updateLineItem}
            onRemoveLine={removeLineItem}
            onAddCatalogItem={addCatalogItem}
            onAddExtraMaterial={(name) =>
              addCatalogItem(
                { name, id: `extra-${Date.now()}`, unit: "" },
                "material",
              )
            }
            description={workDescription}
            onDescriptionChange={setWorkDescription}
            onOptimizeService={optimizeServiceLine}
            onOptimizeDescription={optimizeDescription}
            optimizingKey={optimizingKey}
          />

          <section className={`${styles.card} ${styles.cardCompact}`} data-testid="estimate-totals-card">
            {showError("basePrice") ? (
              <p className={styles.errorText}>{showError("basePrice")}</p>
            ) : null}
            <div className={styles.totalsGrid}>
              <div className={styles.totalBox} data-testid="estimate-subtotal">
                <div className={styles.totalLabel}>{t("estimateEditor.subtotal")}</div>
                <div className={styles.totalValue}>{formatMoney(simpleMarkup.jobCost)}</div>
              </div>
              {effectivePricing.overheadApplies ? (
                <div className={styles.totalBox} data-testid="estimate-overhead">
                  <div className={styles.totalLabel}>{t("estimateEditor.overheadPct")}</div>
                  <input
                    className={styles.markupPctInput}
                    data-testid="estimate-overhead-pct"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={overheadPctInput}
                    onChange={(event) => setOverheadPctInput(event.target.value)}
                    aria-label={t("estimateEditor.overheadPct")}
                  />
                  <div className={styles.totalValue}>{formatMoney(simpleMarkup.overheadAmount)}</div>
                </div>
              ) : null}
              {effectivePricing.profitApplies ? (
                <div className={styles.totalBox} data-testid="estimate-profit">
                  <div className={styles.totalLabel}>{t("estimateEditor.profitPct")}</div>
                  <input
                    className={styles.markupPctInput}
                    data-testid="estimate-profit-pct"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={profitPctInput}
                    onChange={(event) => setProfitPctInput(event.target.value)}
                    aria-label={t("estimateEditor.profitPct")}
                  />
                  <div className={styles.totalValue}>{formatMoney(simpleMarkup.profitAmount)}</div>
                </div>
              ) : null}
              <div className={styles.totalBox} data-testid="estimate-total">
                <div className={styles.totalLabel}>{t("estimateEditor.estimateTotal")}</div>
                <div className={`${styles.totalValue} ${styles.totalValueAccent}`}>
                  {formatMoney(Number((simpleMarkup.markedPretax + taxAmount).toFixed(2)))}
                </div>
              </div>
            </div>
            <div data-testid="estimate-client-document" hidden>
              {clientServices.map((row) => (
                <div
                  key={row.id || row.name}
                  data-testid="estimate-client-line"
                  data-client-line-name={row.name}
                  data-client-line-price={row.price}
                >
                  {row.name} {formatMoney(row.price)}
                </div>
              ))}
            </div>
            <div className={styles.headerActions} style={{ marginTop: 14 }}>
              <button
                type="button"
                onClick={() => handleSaveClick("sent")}
                disabled={saving || clientPrefillLoading || editHydrating}
                aria-label={editId && editingStatus === "changes_requested" ? t("estimateEditor.saveResendAria") : t("estimateEditor.saveSendAria")}
                className={styles.btnPrimary}
                data-testid="estimate-send"
              >
                {saving ? t("estimateEditor.savingShort") : editId && editingStatus === "changes_requested" ? t("estimateEditor.saveResend") : t("estimateEditor.saveSend")}
              </button>
            </div>
          </section>
        </div>
      </form>

      <ClientFormModal
        open={createClientOpen}
        title={t("clients.formTitleNew")}
        onClose={() => setCreateClientOpen(false)}
      >
        <ClientForm
          t={t}
          form={clientForm}
          isEditing={false}
          saving={clientSaving}
          onChange={setClientForm}
          onCancel={() => setCreateClientOpen(false)}
          onSubmit={async () => {
            if (!String(clientForm.name || "").trim()) return;
            setClientSaving(true);
            try {
              const res = await apiFetch("/api/clients", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  name: clientForm.name,
                  company: clientForm.company,
                  phone: clientForm.phone,
                  email: clientForm.email,
                  address: clientForm.address,
                  city: clientForm.city,
                  state: clientForm.state,
                  zip: clientForm.zip,
                  notes: clientForm.notes,
                }),
              });
              const json = await getJsonOrThrow(res, t("clients.errors.save"));
              applyClient(json.data);
              setCreateClientOpen(false);
            } catch (err) {
              setStatusMessage(err.message || t("clients.errors.save"));
            } finally {
              setClientSaving(false);
            }
          }}
        />
      </ClientFormModal>

      {previewOpen ? (
        <EstimatePreviewModal
          clientName={[clientPrefix, clientFirstName.trim(), clientLastName.trim()].filter(Boolean).join(" ") || t("estimateEditor.customerFallback")}
          clientEmail={clientEmail.trim()}
          clientPhone={clientPhone.trim()}
          sendViaEmail={sendViaEmail}
          sendViaText={sendViaText}
          total={estimateTotal}
          subtotal={markedPretax}
          taxAmount={taxAmount}
          discountAmount={discountAmount}
          basePrice={Number((basePriceNumber + Math.max(0, Number(calculatorMarkup) || 0)).toFixed(2))}
          jobDescription={combinedDocumentText}
          clientServices={clientServices}
          serviceAddress={[streetName.trim(), city.trim(), [stateField.trim(), zipCode.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
          saving={saving}
          onCancel={() => setPreviewOpen(false)}
          onConfirm={() => {
            setPreviewOpen(false);
            save("sent");
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Visual preview of the customer-facing email shown before the contractor
 * presses Send. The styling intentionally tracks the server template in
 * src/lib/estimate-notifications.js. Updating one without the other will
 * cause drift the contractor will notice immediately, which is the point.
 */
function EstimatePreviewModal({
  clientName,
  clientEmail,
  clientPhone,
  sendViaEmail,
  sendViaText,
  total,
  subtotal,
  taxAmount,
  discountAmount,
  basePrice,
  jobDescription,
  clientServices,
  serviceAddress,
  saving,
  onCancel,
  onConfirm,
}) {
  const { t } = useTranslation();
  const formattedTotal = formatMoney(total);
  const channelsLine = [
    sendViaEmail && clientEmail ? t("estimateEditor.emailChannel", { value: clientEmail }) : null,
    sendViaText && clientPhone ? t("estimateEditor.textChannel", { value: clientPhone }) : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 px-4 py-6 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t("estimateEditor.previewAria")}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{t("estimateEditor.previewTitle")}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {t("estimateEditor.previewBody", { name: clientName })}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label={t("estimateEditor.closePreview")}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto bg-slate-50 px-5 py-5">
          {channelsLine ? (
            <div className="mb-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-700">{t("estimateEditor.sendingVia")}</span> {channelsLine}
            </div>
          ) : null}

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="text-xs uppercase tracking-wide text-slate-400">{t("estimateEditor.subject")}</div>
            <div className="mt-1 text-sm font-semibold text-slate-800">
              {t("estimateEditor.emailSubject")}
            </div>

            <hr className="my-4 border-slate-200" />

            <p className="text-sm text-slate-600">{t("estimateEditor.emailHi", { name: clientName || t("estimateEditor.friendFallback") })}</p>
            <p className="mt-2 text-sm text-slate-600">
              {t("estimateEditor.emailBody")}
            </p>

            <div className="my-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">{t("estimateEditor.total")}</div>
              <div className="text-2xl font-bold text-slate-900">{formattedTotal}</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3" data-testid="estimate-client-preview">
              <div className="text-xs font-semibold text-slate-500">{t("estimateEditor.breakdown")}</div>
              <div className="mt-2 space-y-1 text-sm text-slate-700">
                {(Array.isArray(clientServices) ? clientServices : []).map((row) => (
                  <div
                    key={row.id || row.name}
                    className="flex justify-between"
                    data-testid="estimate-client-line"
                    data-client-line-name={row.name}
                    data-client-line-price={row.price}
                  >
                    <span>{row.name}</span>
                    <span>{formatMoney(row.price)}</span>
                  </div>
                ))}
                <div className="flex justify-between">
                  <span>{t("estimateEditor.basePrice")}</span>
                  <span>{formatMoney(basePrice)}</span>
                </div>
                {discountAmount > 0 ? (
                  <div className="flex justify-between text-rose-600">
                    <span>{t("estimateEditor.discount")}</span>
                    <span>-{formatMoney(discountAmount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-slate-200 pt-1 font-medium">
                  <span>{t("estimateEditor.subtotal")}</span>
                  <span>{formatMoney(subtotal)}</span>
                </div>
                {taxAmount > 0 ? (
                  <div className="flex justify-between">
                    <span>{t("estimateEditor.tax")}</span>
                    <span>{formatMoney(taxAmount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-semibold text-slate-900">
                  <span>{t("estimateEditor.total")}</span>
                  <span>{formattedTotal}</span>
                </div>
              </div>
            </div>

            {serviceAddress ? (
              <div className="mt-4 text-xs text-slate-500">
                <span className="font-semibold text-slate-600">{t("estimateEditor.serviceAddressLabel")}</span> {serviceAddress}
              </div>
            ) : null}

            {jobDescription ? (
              <div className="mt-3 whitespace-pre-wrap text-xs text-slate-500">
                <span className="font-semibold text-slate-600">{t("estimateEditor.descriptionLabel")}</span>{" "}
                {jobDescription.length > 240 ? `${jobDescription.slice(0, 240)}…` : jobDescription}
              </div>
            ) : null}

            <div className="mt-5">
              <div className="inline-block rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white">
                {t("estimateEditor.viewRespond")}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {t("estimateEditor.editEstimate")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {saving ? t("estimateEditor.sending") : t("estimateEditor.sendToCustomer")}
          </button>
        </div>
      </div>
    </div>
  );
}
