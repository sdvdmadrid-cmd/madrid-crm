"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { sanitizeTradeEstimateInputs } from "@/lib/trade-estimate-templates-core.js";
import { useTranslation } from "react-i18next";
import styles from "@/app/estimates/new/estimates-new.module.css";

function formatFieldDisplayValue(value) {
  if (value === "" || value === null || value === undefined) return "";
  return String(value);
}

function isAllowedNumericDraft(raw) {
  return raw === "" || /^-?\d*\.?\d*$/.test(raw);
}

export default function TradeEstimateWizard({
  initialTradeKey = "",
  onApply,
  disabled = false,
}) {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState([]);
  const [tradeKey, setTradeKey] = useState(initialTradeKey || "concrete");
  const [inputs, setInputs] = useState({});
  const [expandedModules, setExpandedModules] = useState({});
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState("");
  const [starterEstimateId, setStarterEstimateId] = useState("");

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
      if (profession && list.some((tpl) => tpl.key === profession)) {
        setTradeKey(profession);
      } else if (initialTradeKey && list.some((tpl) => tpl.key === initialTradeKey)) {
        setTradeKey(initialTradeKey);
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
    setInputs({ ...activeTemplate.defaultInputs });
    setResult(null);
    const nextExpanded = {};
    for (const mod of activeTemplate.scopeModules || []) {
      nextExpanded[mod.id] = true;
    }
    setExpandedModules(nextExpanded);
  }, [activeTemplate?.key]);

  const payloadInputs = useMemo(
    () => sanitizeTradeEstimateInputs(inputs),
    [inputs],
  );

  const setNumberField = (key, raw) => {
    if (!isAllowedNumericDraft(raw)) return;
    setInputs((prev) => ({ ...prev, [key]: raw }));
  };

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
    if (checked) {
      setExpandedModules((prev) => ({ ...prev, [mod.id]: true }));
    }
  };

  const renderField = (field) => {
    if (field.type === "boolean") {
      return (
        <label key={field.key} className={`${styles.field} ${styles.fieldTight}`}>
          {field.label}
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
        {field.label}
        <input
          type="text"
          inputMode="decimal"
          className={styles.input}
          value={formatFieldDisplayValue(inputs[field.key])}
          onChange={(e) => setNumberField(field.key, e.target.value)}
          disabled={disabled}
          aria-label={field.label}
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
          inputs: payloadInputs,
        }),
      });
      const payload = await getJsonOrThrow(res, "Calculation failed");
      setResult(payload.data);
    } catch (err) {
      setError(err.message || "Calculation failed");
    } finally {
      setLoading(false);
    }
  };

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
          inputs: payloadInputs,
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

  const applyToEstimate = () => {
    if (!result?.services?.length) return;
    onApply?.({
      services: result.services,
      scopeNotes: result.scopeNotes || "",
      laborHours: result.laborHours,
    });
  };

  if (!templates.length) return null;

  return (
    <section
      className={`${styles.card} ${styles.cardCompact}`}
      data-testid="trade-estimate-wizard"
    >
      <h2 className={styles.cardTitle}>{t("tradeEstimateWizard.title")}</h2>
      <p className={styles.billingNote}>{t("tradeEstimateWizard.intro")}</p>

      <label className={styles.field}>
        {t("tradeEstimateWizard.tradeLabel")}
        <select
          className={styles.select}
          value={tradeKey}
          onChange={(e) => setTradeKey(e.target.value)}
          disabled={disabled}
        >
          {templates.map((tpl) => (
            <option key={tpl.key} value={tpl.key}>
              {tpl.label}
            </option>
          ))}
        </select>
      </label>

      <p className={styles.billingNote}>{t("tradeEstimateWizard.scopeHint")}</p>

      <div className={styles.tradeScopeList}>
        {scopeModules.map((mod) => {
          const expanded = Boolean(expandedModules[mod.id]);
          const included = moduleIncluded(mod);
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
                  <span>{mod.label}</span>
                  <span className={styles.tradeScopeChevron}>
                    {expanded ? "▾" : "▸"}
                  </span>
                </button>
              </div>
              {expanded && (included || !mod.optional) ? (
                <div className={styles.tradeScopeBody}>
                  {mod.fields.length ? (
                    <div className={styles.pricingGrid}>
                      {mod.fields.map((field) => renderField(field))}
                    </div>
                  ) : mod.enableKey ? (
                    <p className={styles.billingNote}>
                      {t("tradeEstimateWizard.toggleOnlyModule")}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 12, gap: 8, display: "flex", flexWrap: "wrap" }}>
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
        <p className={styles.billingNote}>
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

      {result?.services?.length ? (
        <table style={{ marginTop: 12, width: "100%", fontSize: 14 }}>
          <thead>
            <tr>
              <th>{t("tradeEstimateWizard.item")}</th>
              <th>{t("tradeEstimateWizard.qty")}</th>
              <th>{t("tradeEstimateWizard.unitPrice")}</th>
              <th>{t("tradeEstimateWizard.total")}</th>
            </tr>
          </thead>
          <tbody>
            {result.services.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.name}</strong>
                  {row.description ? (
                    <div className={styles.billingNote}>{row.description}</div>
                  ) : null}
                </td>
                <td>{row.qty}</td>
                <td>{Number(row.unitPrice || 0).toFixed(2)}</td>
                <td>{Number(row.price || 0).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}