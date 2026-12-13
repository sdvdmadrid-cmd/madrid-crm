"use client";

import { useMemo, useState } from "react";
import { listProductBrands } from "@/lib/cad-product-brands";
import styles from "./cad.module.css";

const LIST_CAP = 28;

export default function CadProductPalette({
  products,
  categories,
  query,
  category,
  activeProductId,
  onQuery,
  onCategory,
  onPick,
}) {
  const [brand, setBrand] = useState("all");

  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((item) => {
        if (category !== "all" && item.category !== category) return false;
        if (brand !== "all" && item.brand !== brand) return false;
        if (!q) return true;
        return `${item.name} ${item.brand} ${item.series} ${item.colorName}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(Boolean(b.brand)) - Number(Boolean(a.brand)));
  }, [products, category, query, brand]);

  const brands = useMemo(() => listProductBrands(products.filter((item) => category === "all" || item.category === category)), [products, category]);
  const visible = scoped.slice(0, LIST_CAP);

  return (
    <div className={styles.palette} data-testid="cad-product-palette">
      <div className={styles.kicker}>Library</div>
      <input
        className={styles.search}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder="Search any brand…"
        data-testid="cad-product-search"
      />
      <select className={styles.search} value={category} onChange={(event) => onCategory(event.target.value)} aria-label="Category">
        <option value="all">All types</option>
        {categories.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
      <select className={styles.search} value={brand} onChange={(event) => setBrand(event.target.value)} aria-label="Brand">
        <option value="all">All brands</option>
        {brands.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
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
            <span>
              {item.series || item.name}
              <em>{[item.brand, item.colorName || item.kind].filter(Boolean).join(" · ")}</em>
            </span>
          </button>
        ))}
      </div>
      <p className={styles.hint}>
        {visible.length}
        {scoped.length > LIST_CAP ? ` of ${scoped.length}` : ""} items
      </p>
    </div>
  );
}
