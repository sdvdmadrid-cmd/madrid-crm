"use client";

import { useEffect, useRef, useState } from "react";
import {
  catalogItemKind,
  estimateLineUnitLabels,
  isLaborLine,
  tableHasLabor,
} from "@/lib/simple-estimate-table";
import styles from "@/app/estimates/new/estimates-new.module.css";

function formatLineMoney(row = {}) {
  const qty = Number(row.quantity ?? row.qty ?? 1);
  const unit = Number(row.unitPrice);
  const amount = Number.isFinite(qty) && Number.isFinite(unit) ? qty * unit : 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount || 0);
}

export default function SimpleEstimateTable({
  t,
  lineItems,
  catalogItems,
  tradeKey,
  templates,
  showAllTemplates,
  onTradeChange,
  onShowAllTemplates,
  disabled,
  onChangeLine,
  onRemoveLine,
  onAddCatalogItem,
  onAddExtraMaterial,
  description,
  onDescriptionChange,
  onOptimizeService,
  onOptimizeDescription,
  optimizingKey = "",
}) {
  const [extraMaterialName, setExtraMaterialName] = useState("");
  const serviceNameRefs = useRef({});

  useEffect(() => {
    for (const node of Object.values(serviceNameRefs.current)) {
      if (!node) continue;
      node.style.height = "auto";
      node.style.height = `${Math.max(42, node.scrollHeight)}px`;
    }
  }, [lineItems]);
  const tradeCatalog = Array.isArray(catalogItems) ? catalogItems : [];
  const services = tradeCatalog.filter((item) => catalogItemKind(item) !== "material");
  const materials = tradeCatalog.filter((item) => catalogItemKind(item) === "material");
  const laborAlreadyOnTable = tableHasLabor(lineItems);
  const optionLabel = (item) =>
    showAllTemplates && item.category ? `${item.category}: ${item.name}` : item.name;

  return (
    <section className={styles.lineItemsSection} data-testid="estimate-line-items-section">
      <div className={styles.cardHead}>
        <h2 className={styles.contentLabel}>{t("estimateEditor.lineItems")}</h2>
        <p className={styles.cardHint} style={{ margin: 0 }}>
          {t("estimateEditor.simpleTableHint")}
        </p>
      </div>

      <div className={styles.catalogToolbar}>
        <label className={styles.field}>
          {t("estimateEditor.profession")}
          <select
            className={styles.select}
            value={tradeKey || ""}
            disabled={disabled}
            data-testid="estimate-profession"
            onChange={(event) => onTradeChange?.(event.target.value)}
          >
            {!tradeKey ? <option value="">{t("estimateEditor.loading")}</option> : null}
            {(Array.isArray(templates) ? templates : []).map((tpl) => (
              <option key={tpl.key} value={tpl.key}>
                {tpl.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={Boolean(showAllTemplates)}
            disabled={disabled}
            data-testid="estimate-all-templates"
            onChange={(event) => onShowAllTemplates?.(event.target.checked)}
          />
          {t("estimateEditor.allTemplates")}
        </label>
      </div>

      <div className={styles.catalogPickers}>
        <label className={styles.field}>
          {t("estimateEditor.addService")}
          <select
            className={styles.select}
            defaultValue=""
            disabled={disabled}
            data-testid="estimate-add-service"
            onChange={(event) => {
              const id = event.target.value;
              event.target.value = "";
              const item = services.find((row) => String(row.id || row._id) === id);
              if (item) onAddCatalogItem(item, "service");
            }}
          >
            <option value="">{t("estimateEditor.chooseService")}</option>
            {services.map((item) => {
              const labor = catalogItemKind(item) === "labor";
              return (
                <option
                  key={item.id || item._id}
                  value={item.id || item._id}
                  disabled={labor && laborAlreadyOnTable}
                >
                  {optionLabel(item)}
                </option>
              );
            })}
          </select>
        </label>
        <label className={styles.field}>
          {t("estimateEditor.addMaterial")}
          <select
            className={styles.select}
            defaultValue=""
            disabled={disabled}
            data-testid="estimate-add-material"
            onChange={(event) => {
              const id = event.target.value;
              event.target.value = "";
              const item = materials.find((row) => String(row.id || row._id) === id);
              if (item) onAddCatalogItem(item, "material");
            }}
          >
            <option value="">{t("estimateEditor.chooseMaterial")}</option>
            {materials.map((item) => (
              <option key={item.id || item._id} value={item.id || item._id}>
                {optionLabel(item)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.extraMaterialBox}>
        <label className={styles.field}>
          {t("estimateEditor.extraMaterial")}
          <div className={styles.extraMaterialRow}>
            <input
              className={styles.input}
              value={extraMaterialName}
              disabled={disabled}
              data-testid="estimate-extra-material"
              placeholder={t("estimateEditor.extraMaterialPlaceholder")}
              onChange={(event) => setExtraMaterialName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const name = extraMaterialName.trim();
                if (!name) return;
                onAddExtraMaterial?.(name);
                setExtraMaterialName("");
              }}
            />
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={disabled || !extraMaterialName.trim()}
              data-testid="estimate-add-extra-material"
              onClick={() => {
                const name = extraMaterialName.trim();
                if (!name) return;
                onAddExtraMaterial?.(name);
                setExtraMaterialName("");
              }}
            >
              {t("estimateEditor.addExtraMaterial")}
            </button>
          </div>
        </label>
      </div>

      <div className={styles.lineItemList}>
        {lineItems.map((row, index) => {
          const kind = row.kind || (isLaborLine(row) ? "labor" : catalogItemKind({
            name: row.description || row.label || "",
            description: row.details || "",
          }));
          const lineName = String(row.label || row.description || "");
          const unitLabels = estimateLineUnitLabels({ ...row, kind }, tradeKey || row.tradeKey);
          return (
            <div key={row.id || `row-${index}`} className={styles.lineItemBlock} data-testid="estimate-line-item-row">
              <div className={styles.lineItemMeta}>
                <div className={styles.lineKindCell}>{t(`estimateEditor.kind_${kind}`)}</div>
                {kind === "service" ? (
                  <div className={styles.lineNameShell}>
                    <textarea
                      ref={(node) => {
                        serviceNameRefs.current[row.id || index] = node;
                      }}
                      className={`${styles.input} ${styles.lineNameCell} ${styles.lineNameArea}`}
                      data-testid="estimate-line-name"
                      value={lineName}
                      disabled={disabled}
                      rows={2}
                      aria-label={t("estimateEditor.namePlaceholder")}
                      onChange={(event) => {
                        const nextName = event.target.value;
                        event.target.style.height = "auto";
                        event.target.style.height = `${Math.max(42, event.target.scrollHeight)}px`;
                        onChangeLine(index, {
                          description: nextName,
                          label: nextName,
                        });
                      }}
                    />
                    <button
                      type="button"
                      className={styles.btnAi}
                      disabled={disabled || optimizingKey === `service-${index}`}
                      data-testid="estimate-service-optimize-ai"
                      onClick={() => onOptimizeService?.(index)}
                    >
                      {optimizingKey === `service-${index}`
                        ? t("estimateEditor.polishing")
                        : t("estimateEditor.optimizeAi")}
                    </button>
                  </div>
                ) : (
                  <input
                    className={`${styles.input} ${styles.lineNameCell}`}
                    data-testid="estimate-line-name"
                    value={lineName}
                    disabled={disabled}
                    aria-label={t("estimateEditor.namePlaceholder")}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      onChangeLine(index, {
                        description: nextName,
                        label: nextName,
                      });
                    }}
                  />
                )}
                <button
                  type="button"
                  className={styles.lineItemRemoveBtn}
                  disabled={lineItems.length <= 1}
                  aria-label={t("estimateEditor.removeLine")}
                  onClick={() => onRemoveLine(index)}
                >
                  ×
                </button>
              </div>
              <div className={styles.lineItemFields}>
                <label className={`${styles.field} ${styles.lineMetaField}`}>
                  {t(`estimateEditor.${unitLabels.qtyKey}`)}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={styles.lineItemFieldQty}
                    data-testid="estimate-line-qty"
                    value={row.quantity ?? row.qty ?? 1}
                    onChange={(event) => {
                      const quantity = event.target.value;
                      onChangeLine(index, {
                        quantity,
                        qty: quantity,
                      });
                    }}
                  />
                </label>
                <label className={`${styles.field} ${styles.lineMetaField}`}>
                  {t(`estimateEditor.${unitLabels.priceKey}`)}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={styles.lineItemFieldMoney}
                    data-testid="estimate-line-unit-price"
                    value={row.unitPrice ?? ""}
                    onChange={(event) => {
                      onChangeLine(index, { unitPrice: event.target.value });
                    }}
                  />
                </label>
                <div className={styles.lineItemTotalCell} data-testid="estimate-line-total">
                  {t("estimateEditor.lineTotal")}{" "}
                  {formatLineMoney(row)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className={styles.lineDescBox}>
        <label className={styles.field}>
          {t("estimateEditor.description")}
          <div className={styles.lineDescShell}>
            <textarea
              className={styles.lineDescArea}
              value={description || ""}
              data-testid="estimate-description"
              rows={4}
              onChange={(event) => onDescriptionChange?.(event.target.value)}
            />
            <div className={styles.lineDescActions}>
              <button
                type="button"
                className={styles.btnAi}
                disabled={disabled || optimizingKey === "description"}
                data-testid="estimate-description-optimize-ai"
                onClick={() => onOptimizeDescription?.()}
              >
                {optimizingKey === "description"
                  ? t("estimateEditor.polishing")
                  : t("estimateEditor.optimizeAi")}
              </button>
            </div>
          </div>
        </label>
      </div>
    </section>
  );
}
