"use client";

import styles from "./studio.module.css";

export const PANEL_TABS = [
  { id: "props", label: "Propiedades" },
  { id: "materials", label: "Materiales" },
  { id: "layers", label: "Capas" },
  { id: "qty", label: "Cantidades" },
  { id: "project", label: "Proyecto" },
];

export default function RightPanel({ tab, onTab, children }) {
  return (
    <aside className={styles.panel} data-testid="cad-right-panel">
      <div className={styles.tabs} role="tablist">
        {PANEL_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={styles.tab}
            data-active={tab === item.id}
            data-testid={`cad-tab-${item.id}`}
            onClick={() => onTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {children}
    </aside>
  );
}
