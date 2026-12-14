"use client";

import { useMemo, useState } from "react";
import { CAD_PRODUCT_CATEGORIES } from "@/lib/cad-product-library";
import { listProductBrands } from "@/lib/cad-product-brands";
import { CATEGORY_LABELS } from "./tools";
import { ExteriorPanel, OpeningLookEditor } from "./HouseMaterialsPanel";
import styles from "./studio.module.css";

const LIST_CAP = 40;

export default function MaterialsTab({ products, category, onCategory, query, onQuery, activeProductId, onPick, selectedLabel, onApplyToSelected, house }) {
  const [brand, setBrand] = useState("all");

  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((item) => {
        if (category !== "all" && item.category !== category) return false;
        if (brand !== "all" && item.brand !== brand) return false;
        if (!q) return true;
        return `${item.name} ${item.brand} ${item.series} ${item.colorName} ${item.material}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(Boolean(b.brand)) - Number(Boolean(a.brand)));
  }, [products, category, query, brand]);

  const brands = useMemo(
    () => listProductBrands(products.filter((item) => category === "all" || item.category === category)),
    [products, category],
  );
  const visible = scoped.slice(0, LIST_CAP);

  return (
    <div className={styles.tabBody} data-testid="cad-product-palette">
      {house ? (
        <div className={styles.section} data-testid="cad-materials-house">
          <div className={styles.sectionTitle}>Casa: siding, techo, puertas y ventanas</div>
          {house.building ? (
            <>
              <p className={styles.hint}>Editando «{house.building.label}». Los cambios se guardan, se deshacen y van a Cantidades.</p>
              {house.opening ? <OpeningLookEditor opening={house.opening} h={house.h} /> : null}
              <ExteriorPanel building={house.building} geometry={house.geometry} h={house.h} unitSystem={house.unitSystem} />
            </>
          ) : house.buildings.length ? (
            <>
              <p className={styles.hint}>Elige la casa para editar sus acabados:</p>
              {house.buildings.map((item) => (
                <button key={item.id} type="button" className={styles.btn} data-testid={`cad-materials-pick-${item.id}`} onClick={() => house.onSelectBuilding(item.id)}>
                  {item.label}
                </button>
              ))}
            </>
          ) : (
            <p className={styles.hint}>Dibuja o importa una casa (herramienta Casa o «Importar sitio → Trazar casa») para elegir siding, techo, puertas y ventanas.</p>
          )}
        </div>
      ) : null}
      <div className={styles.section}>
        <input
          className={styles.input}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Buscar producto, marca o color…"
          aria-label="Buscar producto"
          data-testid="cad-product-search"
        />
        <div className={styles.row}>
          <select className={styles.select} value={category} onChange={(event) => { onCategory(event.target.value); setBrand("all"); }} aria-label="Categoría">
            <option value="all">Todas las categorías</option>
            {CAD_PRODUCT_CATEGORIES.map((item) => (
              <option key={item.id} value={item.id}>
                {CATEGORY_LABELS[item.id] || item.label}
              </option>
            ))}
          </select>
          <select className={styles.select} value={brand} onChange={(event) => setBrand(event.target.value)} aria-label="Marca">
            <option value="all">Todas las marcas</option>
            {brands.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        {selectedLabel ? (
          <button type="button" className={styles.btn} onClick={onApplyToSelected} data-testid="cad-apply-product-sel" disabled={!activeProductId}>
            Aplicar producto activo a «{selectedLabel}»
          </button>
        ) : (
          <p className={styles.hint}>Elige un producto: la herramienta correspondiente se activa y lo dibujas en el plano.</p>
        )}
      </div>
      <div className={styles.productList}>
        {visible.map((item) => (
          <button
            key={item.id}
            type="button"
            className={styles.productBtn}
            data-active={item.id === activeProductId}
            data-testid={`cad-product-${item.id}`}
            onClick={() => onPick(item)}
          >
            <span className={styles.swatch} style={{ background: item.color }} />
            <span className={styles.productText}>
              <strong>{item.series || item.name}</strong>
              <em>{[item.brand, item.colorName || item.kind].filter(Boolean).join(" · ")}</em>
            </span>
          </button>
        ))}
        {!visible.length ? <p className={styles.hint}>Sin resultados para esa búsqueda.</p> : null}
      </div>
      <p className={styles.hint}>
        {visible.length}
        {scoped.length > LIST_CAP ? ` de ${scoped.length}` : ""} productos
      </p>
    </div>
  );
}
