"use client";

import { Icon } from "./icons";
import { TOOL_GROUPS } from "./tools";
import styles from "./studio.module.css";

export default function ToolPalette({ tool, onTool }) {
  return (
    <nav className={styles.tools} aria-label="Herramientas de diseño" data-testid="cad-tool-palette">
      {TOOL_GROUPS.map((group, index) => (
        <div key={group.id} style={{ display: "contents" }}>
          {index > 0 ? <div className={styles.toolDivider} /> : null}
          {group.tools.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.tool}
              data-active={tool === item.id}
              data-testid={`cad-tool-${item.id}`}
              data-tip={`${item.label} (${item.key})`}
              aria-label={`${item.label} (${item.key})`}
              aria-pressed={tool === item.id}
              onClick={() => onTool(item.id)}
            >
              <Icon name={item.icon} />
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
