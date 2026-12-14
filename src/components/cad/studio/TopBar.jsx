"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import styles from "./studio.module.css";

function useOutsideClose(open, onClose) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event) => {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    };
    window.addEventListener("pointerdown", handler);
    return () => window.removeEventListener("pointerdown", handler);
  }, [open, onClose]);
  return ref;
}

export default function TopBar({
  title,
  onTitle,
  onTitleCommit,
  dirty,
  saving,
  hasId,
  clientLabel,
  drawings,
  activeId,
  canUndo,
  canRedo,
  viewMode,
  canShow3d,
  exporting,
  applyingEstimate,
  canApplyEstimate,
  panelOpen,
  siteOpen,
  streetOpen,
  canStreetView,
  onExit,
  onNew,
  onOpen,
  onSave,
  onUndo,
  onRedo,
  onView,
  onExportPdf,
  onExportDxf,
  onApplyEstimate,
  onTogglePanel,
  onToggleSite,
  onToggleStreet,
  onProjectTab,
}) {
  const [menu, setMenu] = useState(false);
  const wrapRef = useOutsideClose(menu, () => setMenu(false));

  return (
    <header className={styles.top} data-testid="cad-topbar">
      <button
        type="button"
        className={styles.btn}
        data-variant="ghost"
        data-size="icon"
        title="Salir del estudio"
        aria-label="Salir del estudio"
        data-testid="cad-exit"
        onClick={onExit}
      >
        <Icon name="back" />
      </button>
      <div className={styles.brand}>
        <span className={styles.brandMark}>FB</span>
        <span>
          Design Studio <span className={styles.brandSub}>· Paisaje y hardscape</span>
        </span>
      </div>

      <input
        className={styles.projectName}
        value={title}
        aria-label="Nombre del proyecto"
        data-testid="cad-title"
        placeholder="Nombre del proyecto"
        onChange={(event) => onTitle(event.target.value)}
        onBlur={onTitleCommit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <button
        type="button"
        className={styles.pill}
        onClick={onProjectTab}
        title="Cliente y propiedad del proyecto"
        style={{ border: 0, cursor: "pointer" }}
      >
        {clientLabel || "Sin cliente"}
      </button>
      <span className={styles.pill} data-tone={dirty ? "dirty" : "ok"} data-testid="cad-save-state">
        {saving ? "Guardando…" : dirty ? "● Sin guardar" : hasId ? "✓ Guardado" : "Nuevo"}
      </span>

      <div className={styles.menuWrap} ref={wrapRef}>
        <button
          type="button"
          className={styles.btn}
          data-variant="ghost"
          data-testid="cad-open-menu"
          onClick={() => setMenu((value) => !value)}
        >
          <Icon name="folder" />
          <span className={styles.btnLabel}>Planos</span>
        </button>
        {menu ? (
          <div className={styles.menu} data-testid="cad-open-list">
            <button
              type="button"
              className={styles.menuItem}
              data-testid="cad-new"
              onClick={() => {
                setMenu(false);
                onNew();
              }}
            >
              <strong>+ Nuevo diseño</strong>
            </button>
            {drawings.length === 0 ? <div className={styles.menuEmpty}>Aún no hay planos guardados.</div> : null}
            {drawings.map((drawing) => (
              <button
                key={drawing.id}
                type="button"
                className={styles.menuItem}
                data-active={drawing.id === activeId}
                data-testid={`cad-open-${drawing.id}`}
                onClick={() => {
                  setMenu(false);
                  onOpen(drawing.id);
                }}
              >
                <span>{drawing.title}</span>
                <em>{drawing.updatedAt ? new Date(drawing.updatedAt).toLocaleDateString("es") : ""}</em>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className={styles.spacer} />

      <button type="button" className={styles.btn} data-size="icon" title="Deshacer (Ctrl+Z)" aria-label="Deshacer" data-testid="cad-undo" onClick={onUndo} disabled={!canUndo}>
        <Icon name="undo" />
      </button>
      <button type="button" className={styles.btn} data-size="icon" title="Rehacer (Ctrl+Shift+Z)" aria-label="Rehacer" data-testid="cad-redo" onClick={onRedo} disabled={!canRedo}>
        <Icon name="redo" />
      </button>
      <button type="button" className={styles.btn} data-testid="cad-save" title="Guardar (Ctrl+S)" onClick={onSave} disabled={saving}>
        <Icon name="save" />
        <span className={styles.btnLabel}>{saving ? "Guardando" : "Guardar"}</span>
      </button>

      <span className={styles.sep} />

      <div className={styles.segment} role="group" aria-label="Vista">
        <button type="button" data-active={viewMode !== "iso"} data-testid="cad-view-plan" onClick={() => onView("plan")}>
          2D
        </button>
        <button
          type="button"
          data-active={viewMode === "iso"}
          data-testid="cad-view-iso"
          onClick={() => onView("iso")}
          disabled={!canShow3d}
          title={canShow3d ? "Vista 3D (casa real de Google + landscape)" : "Importa un sitio o dibuja algo para ver el 3D"}
        >
          3D
        </button>
      </div>

      <span className={styles.sep} />

      <button type="button" className={styles.btn} data-active={siteOpen} data-testid="cad-site-toggle" title="Google Earth: importar sitio (dirección, foto aérea, casa y Street View)" aria-label="Importar sitio (Google Earth)" onClick={onToggleSite}>
        <Icon name="globe" />
        <span>Google Earth</span>
      </button>
      <button
        type="button"
        className={styles.btn}
        data-active={streetOpen}
        data-testid="cad-streetview-toggle"
        title={canStreetView ? "Street View de la fachada (colores y referencia)" : "Importa un sitio con dirección para abrir Street View"}
        aria-label="Street View"
        disabled={!canStreetView}
        onClick={onToggleStreet}
      >
        <Icon name="eye" />
        <span>Street View</span>
      </button>
      <button type="button" className={styles.btn} data-testid="cad-export-pdf" title="Exportar PDF" onClick={onExportPdf} disabled={exporting}>
        <Icon name="pdf" />
        <span className={styles.btnLabel}>{exporting ? "PDF…" : "PDF"}</span>
      </button>
      <button type="button" className={styles.btn} data-testid="cad-export-dxf" title="Exportar DXF (líneas y polilíneas)" onClick={onExportDxf}>
        <Icon name="dxf" />
        <span className={styles.btnLabel}>DXF</span>
      </button>
      <button
        type="button"
        className={styles.btn}
        data-variant="primary"
        data-testid="cad-apply-estimate"
        title="Envía solo cantidades (nunca geometría) a un estimado"
        onClick={onApplyEstimate}
        disabled={!canApplyEstimate || applyingEstimate}
      >
        <Icon name="estimate" />
        <span>{applyingEstimate ? "Aplicando…" : "Aplicar al estimado"}</span>
      </button>
      <button type="button" className={styles.btn} data-variant="ghost" data-size="icon" data-active={panelOpen} title="Mostrar / ocultar panel" aria-label="Panel derecho" onClick={onTogglePanel}>
        <Icon name="panel" />
      </button>
    </header>
  );
}
