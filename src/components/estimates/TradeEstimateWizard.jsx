"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { sanitizeTradeEstimateInputs } from "@/lib/trade-estimate-templates-core.js";
import {
  isAllowedNumericDraft,
  refreshSuggestedInputs,
  wizardFieldDisplayValue,
  wizardInputsForCalculate,
} from "@/lib/trade-estimate-wizard-inputs.js";
import { customerFacingServices } from "@/lib/trade-estimate-pricing";
import { isFieldShown } from "@/lib/trade-estimate-simple-ui.js";
import { useTranslation } from "react-i18next";
import ProfessionMenuPicker from "@/components/estimates/ProfessionMenuPicker.jsx";
import { tradeUiLabel, tradeUiLineDetail } from "@/lib/trade-ui-i18n";
import styles from "@/app/estimates/new/estimates-new.module.css";

function money(value) {
  return Number(value || 0).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

export default function TradeEstimateWizard({
  initialTradeKey = "",
  onApply,
  onTradeChange,
  disabled = false,
}) {
  const { t, i18n } = useTranslation();
  const uiLang = i18n.language;
  const labelFor = (text) => tradeUiLabel(text, uiLang);
  const [templates, setTemplates] = useState([]);
  const [tradeKey, setTradeKey] = useState(initialTradeKey || "concrete");
  const [inputs, setInputs] = useState({});
  const [expandedModules, setExpandedModules] = useState({});
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState("");
  const [starterEstimateId, setStarterEstimateId] = useState("");
  const userPickedTradeRef = useRef(false);
  const typedKeysRef = useRef(new Set());

  const activeTemplate = useMemo(
    () => templates.find((tpl) => tpl.key === tradeKey) || null,
    [templates, tradeKey],
  );

  const scopeModules = activeTemplate?.scopeModules || [];

  const loadMeta = useCallback(async () => {
    try {
      const res = await apiFetch("/api/trade-estimate-templates");
      const payload = await getJsonOrThrow(res, "Unable to load trade templates");
      const list = payload?.data?.templates || [];
      setTemplates(list);
      const profession = payload?.data?.tradeProfession || "";
      if (!userPickedTradeRef.current) {
        if (profession && list.some((tpl) => tpl.key === profession)) {
          setTradeKey(profession);
        } else if (initialTradeKey && list.some((tpl) => tpl.key === initialTradeKey)) {
          setTradeKey(initialTradeKey);
        }
      }
      setStarterEstimateId(payload?.data?.starterEstimateId || "");
    } catch (err) {
      setError(err.message || "Could not load templates");
    }
  }, [initialTradeKey]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (!activeTemplate?.defaultInputs) return;
    typedKeysRef.current = new Set();
    setInputs({ ...activeTemplate.defaultInputs });
    setResult(null);
    const nextExpanded = {};
    for (const mod of activeTemplate.scopeModules || []) {
      nextExpanded[mod.id] = !mod.optional && !mod.collapsed;
    }
    setExpandedModules(nextExpanded);
    onTradeChange?.(activeTemplate.key);
  }, [activeTemplate?.key]);

  const calculateInputs = () =>
    sanitizeTradeEstimateInputs(
      wizardInputsForCalculate(tradeKey, inputs, activeTemplate?.defaultInputs || {}),
    );

  const setNumberField = (key, raw) => {
    if (!isAllowedNumericDraft(raw)) return;
    typedKeysRef.current.add(key);
    setInputs((prev) =>
      refreshSuggestedInputs(
        tradeKey,
        { ...prev, [key]: raw },
        activeTemplate?.defaultInputs || {},
        typedKeysRef.current,
      ),
    );
  };

  const placeholders = useMemo(
    () => {
      const blankFilled = Object.fromEntries(
        Object.entries(inputs).filter(([, value]) => value !== ""),
      );
      return wizardInputsForCalculate(tradeKey, blankFilled, activeTemplate?.defaultInputs || {});
    },
    [tradeKey, inputs, activeTemplate],
  );

  const moduleIncluded = (mod) => {
    if (!mod.optional) return true;
    if (!mod.enableKey) return true;
    return Boolean(inputs[mod.enableKey]);
  };

  const toggleModule = (modId) => {
    setExpandedModules((prev) => ({
      ...prev,
      [modId]: !prev[modId],
    }));
  };

  const toggleModuleInclude = (mod, checked) => {
    if (!mod.enableKey) return;
    setInputs((prev) => ({ ...prev, [mod.enableKey]: checked }));
    setExpandedModules((prev) => ({ ...prev, [mod.id]: checked }));
  };

  const renderField = (field) => {
    if (field.type === "select") {
      const options = Array.isArray(field.options) ? field.options : [];
      return (
        <label key={field.key} className={`${styles.field} ${styles.fieldTight}`}>
          {labelFor(field.label)}
          <select
            className={styles.select}
            style={{ width: "100%" }}
            value={inputs[field.key] ?? activeTemplate?.defaultInputs?.[field.key] ?? ""}
            onChange={(e) =>
              setInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
            }
            disabled={disabled}
            aria-label={labelFor(field.label)}
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {labelFor(opt.label)}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (field.type === "boolean") {
      return (
        <label key={field.key} className={`${styles.field} ${styles.fieldTight}`}>
          {labelFor(field.label)}
          <input
            type="checkbox"
            checked={Boolean(inputs[field.key])}
            onChange={(e) =>
              setInputs((prev) => ({ ...prev, [field.key]: e.target.checked }))
            }
            disabled={disabled}
          />
        </label>
      );
    }

    return (
      <label key={field.key} className={`${styles.field} ${styles.fieldTight}`}>
        {labelFor(field.label)}
        <input
          type="text"
          inputMode="decimal"
          className={styles.input}
          value={wizardFieldDisplayValue(inputs, field.key)}
          onChange={(e) => setNumberField(field.key, e.target.value)}
          placeholder={
            placeholders[field.key] == null ? "" : String(placeholders[field.key])
          }
          disabled={disabled}
          aria-label={labelFor(field.label)}
        />
      </label>
    );
  };

  const runCalculate = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch("/api/trade-estimate-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "calculate",
          tradeKey,
          inputs: calculateInputs(),
        }),
      });
      const payload = await getJsonOrThrow(res, "Calculation failed");
      setResult(payload.data);
      applyCalculatedResult(payload.data);
    } catch (err) {
      setError(err.message || "Calculation failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.__fieldbaseEstimateWizardSnapshot = () => {
      const fields = (activeTemplate?.inputFields || []).map((field) => ({
        key: field.key,
        label: labelFor(field.label || field.key),
        value: inputs?.[field.key],
      }));
      const services = Array.isArray(result?.costServices)
        ? result.costServices
        : Array.isArray(result?.services)
          ? result.services
          : [];
      return {
        tradeKey,
        tradeLabel: activeTemplate?.label || tradeKey,
        inputs,
        fields,
        laborHours: result?.laborHours ?? null,
        laborRows: services
          .filter((row) => /labor/i.test(String(row?.name || row?.id || "")))
          .map((row) => ({ name: row.name, qty: row.qty, unitPrice: row.unitPrice })),
        services: services.map((row) => ({
          name: row.name,
          qty: row.qty,
          unitPrice: row.unitPrice,
        })),
        scopeNotes: result?.scopeNotes || "",
      };
    };
    return () => {
      if (window.__fieldbaseEstimateWizardSnapshot) {
        delete window.__fieldbaseEstimateWizardSnapshot;
      }
    };
  }, [activeTemplate, inputs, result, tradeKey, uiLang]);

  const runAiSuggest = async () => {
    setAiLoading(true);
    setError("");
    try {
      const res = await apiFetch("/api/trade-estimate-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ai_suggest",
          tradeKey,
          inputs: calculateInputs(),
          prompt:
            "Refine unit prices for my market and add one assumption bullet for the client-facing scope.",
        }),
      });
      const payload = await getJsonOrThrow(res, "AI assist failed");
      const calc = payload?.data?.calculation || null;
      const ai = payload?.data?.ai || null;
      if (calc) setResult(calc);
      if (ai?.scopeNotes) {
        setResult((prev) => ({
          ...(prev || calc),
          scopeNotes: [prev?.scopeNotes, ai.scopeNotes].filter(Boolean).join("\n\n"),
        }));
      }
    } catch (err) {
      setError(err.message || "AI assist failed");
    } finally {
      setAiLoading(false);
    }
  };

  const applyCalculatedResult = (calc) => {
    if (!calc?.services?.length) return;
    onApply?.({
      services: customerFacingServices(calc),
      scopeNotes: calc.scopeNotes || "",
      laborHours: calc.laborHours,
      grandTotal: calc.grandTotal || calc.subtotal,
    });
  };

  const applyToEstimate = () => {
    applyCalculatedResult(result);
  };

  if (!templates.length) {
    return (
      <section className={`${styles.card} ${styles.cardCompact}`} data-testid="trade-estimate-wizard">
        <h2 className={styles.cardTitle}>{t("tradeEstimateWizard.title")}</h2>
        <p className={styles.helperNote}>{t("tradeEstimateWizard.loadingTemplates")}</p>
      </section>
    );
  }

  return (
    <section
      className={`${styles.card} ${styles.cardCompact} ${styles.tradeWizardCard}`}
      data-testid="trade-estimate-wizard"
    >
      <h2 className={styles.cardTitle}>{t("tradeEstimateWizard.title")}</h2>
      <p className={styles.helperNote}>{t("tradeEstimateWizard.intro")}</p>

      <div className={styles.field}>
        {t("tradeEstimateWizard.tradeLabel")}
        <ProfessionMenuPicker
          items={templates.map((tpl) => ({
            value: tpl.key,
            label: labelFor(tpl.label),
            hint:
              tpl.key === "semi_hauling"
                ? t("tradeEstimateWizard.semiHaulingHint")
                : tpl.key === "junk_removal"
                  ? t("tradeEstimateWizard.junkRemovalHint")
                  : "",
          }))}
          value={tradeKey}
          onChange={(next) => {
            userPickedTradeRef.current = true;
            setTradeKey(next);
          }}
          disabled={disabled}
          searchPlaceholder={t("tradeEstimateWizard.searchTemplates")}
          emptyLabel={t("tradeEstimateWizard.noTemplateMatch")}
          selectedLabel={t("tradeEstimateWizard.selectedTemplate")}
          groupLabels={{
            build: t("professionMenu.build"),
            outdoor: t("professionMenu.outdoor"),
            hauling: t("professionMenu.hauling"),
            systems: t("professionMenu.systems"),
            cleaning: t("professionMenu.cleaning"),
            services: t("professionMenu.services"),
            more: t("professionMenu.more"),
          }}
        />
      </div>

      <p className={styles.helperNote}>{t("tradeEstimateWizard.scopeHint")}</p>

      <div className={styles.tradeScopeList}>
        {scopeModules.map((mod) => {
          const expanded = Boolean(expandedModules[mod.id]);
          const included = moduleIncluded(mod);
          const shownFields = mod.fields.filter((field) => isFieldShown(field.showWhen, inputs));
          return (
            <div
              key={mod.id}
              className={styles.tradeScopeModule}
              data-expanded={expanded ? "true" : "false"}
            >
              <div className={styles.tradeScopeHeader}>
                {mod.optional && mod.enableKey ? (
                  <label className={styles.tradeScopeInclude}>
                    <input
                      type="checkbox"
                      checked={included}
                      onChange={(e) => toggleModuleInclude(mod, e.target.checked)}
                      disabled={disabled}
                    />
                    <span>{t("tradeEstimateWizard.includeScope")}</span>
                  </label>
                ) : null}
                <button
                  type="button"
                  className={styles.tradeScopeToggle}
                  onClick={() => toggleModule(mod.id)}
                  aria-expanded={expanded}
                  disabled={mod.optional && mod.enableKey && !included}
                >
                  <span>{labelFor(mod.label)}</span>
                  <span className={styles.tradeScopeChevron}>
                    {expanded ? "▾" : "▸"}
                  </span>
                </button>
              </div>
              {expanded && (included || !mod.optional) ? (
                <div className={styles.tradeScopeBody}>
                  {shownFields.length ? (
                    <div className={styles.pricingGrid}>
                      {shownFields.map((field) => renderField(field))}
                    </div>
                  ) : mod.enableKey ? (
                    <p className={styles.helperNote}>
                      {t("tradeEstimateWizard.toggleOnlyModule")}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className={styles.pricingGrid} style={{ marginTop: 12 }}>
        <label className={`${styles.field} ${styles.fieldTight}`}>
          {t("tradeEstimateWizard.overhead")}
          <input
            type="text"
            inputMode="decimal"
            className={styles.input}
            value={wizardFieldDisplayValue(inputs, "overheadPct")}
            onChange={(e) => setNumberField("overheadPct", e.target.value)}
            disabled={disabled}
            aria-label={t("tradeEstimateWizard.overhead")}
            placeholder={
              activeTemplate?.defaultInputs?.overheadPct == null
                ? ""
                : String(activeTemplate.defaultInputs.overheadPct)
            }
          />
        </label>
        <label className={`${styles.field} ${styles.fieldTight}`}>
          {t("tradeEstimateWizard.profit")}
          <input
            type="text"
            inputMode="decimal"
            className={styles.input}
            value={wizardFieldDisplayValue(inputs, "profitPct")}
            onChange={(e) => setNumberField("profitPct", e.target.value)}
            disabled={disabled}
            aria-label={t("tradeEstimateWizard.profit")}
            placeholder={
              activeTemplate?.defaultInputs?.profitPct == null
                ? ""
                : String(activeTemplate.defaultInputs.profitPct)
            }
          />
        </label>
      </div>

      <p className={styles.helperNote}>{t("tradeEstimateWizard.blankUsesDefault")}</p>

      <div className={styles.tradeWizardActions}>
        <button
          type="button"
          className={styles.btnPrimary}
          disabled={disabled || loading}
          onClick={runCalculate}
        >
          {loading ? t("tradeEstimateWizard.calculating") : t("tradeEstimateWizard.calculate")}
        </button>
        <button
          type="button"
          className={styles.btnGhost}
          disabled={disabled || aiLoading}
          onClick={runAiSuggest}
        >
          {aiLoading ? t("tradeEstimateWizard.aiLoading") : t("tradeEstimateWizard.aiRefine")}
        </button>
        <button
          type="button"
          className={styles.btnGhost}
          disabled={disabled || !result?.services?.length}
          onClick={applyToEstimate}
        >
          {t("tradeEstimateWizard.apply")}
        </button>
      </div>

      {starterEstimateId ? (
        <p className={styles.helperNote}>
          {t("tradeEstimateWizard.starterPrefix")}{" "}
          <a href={`/estimates/new?edit=${starterEstimateId}`}>
            {t("tradeEstimateWizard.starterLink")}
          </a>
        </p>
      ) : null}

      {error ? (
        <div role="alert" className={`${styles.alert} ${styles.alertWarn}`}>
          {error}
        </div>
      ) : null}

      {result && !result.services?.length ? (
        <p className={styles.helperNote} role="status" data-testid="trade-estimate-empty">
          {t("tradeEstimateWizard.nothingToPrice")}
        </p>
      ) : null}

      {result?.services?.length ? (
        <>
          <div className={styles.tradeTotals} data-testid="trade-estimate-totals">
            <div>
              <span>{t("tradeEstimateWizard.materials")}</span>
              <strong data-testid="trade-estimate-materials">{money(result.materialsTotal)}</strong>
            </div>
            <div>
              <span>{t("tradeEstimateWizard.services")}</span>
              <strong data-testid="trade-estimate-services">{money(result.servicesTotal)}</strong>
            </div>
            <div>
              <span>{t("tradeEstimateWizard.labor")}</span>
              <strong data-testid="trade-estimate-labor">{money(result.laborTotal)}</strong>
            </div>
            <div>
              <span>{t("tradeEstimateWizard.overheadAmount")}</span>
              <strong>{money(result.overheadAmount)}</strong>
            </div>
            <div>
              <span>{t("tradeEstimateWizard.profitAmount")}</span>
              <strong>{money(result.profitAmount)}</strong>
            </div>
            <div className={styles.tradeGrandTotal}>
              <span>{t("tradeEstimateWizard.grandTotal")}</span>
              <strong>{money(result.grandTotal || result.subtotal)}</strong>
            </div>
          </div>
          <table className={styles.tradeResultTable}>
            <thead>
              <tr>
                <th>{t("tradeEstimateWizard.item")}</th>
                <th>{t("tradeEstimateWizard.qty")}</th>
                <th>{t("tradeEstimateWizard.unitPrice")}</th>
                <th>{t("tradeEstimateWizard.total")}</th>
              </tr>
            </thead>
            <tbody>
              {(result.costServices || result.services).map((row) => {
                const detail = tradeUiLineDetail(row.description, uiLang);
                return (
                  <tr key={row.id}>
                    <td>
                      <strong>{labelFor(row.name)}</strong>
                      {detail ? <div className={styles.helperNote}>{detail}</div> : null}
                    </td>
                    <td>{row.qty}</td>
                    <td>{Number(row.unitPrice || 0).toFixed(2)}</td>
                    <td>{Number(row.price || 0).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      ) : null}
    </section>
  );
}
