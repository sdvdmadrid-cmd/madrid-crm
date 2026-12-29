"use client";

import styles from "./studio.module.css";

export default function ProjectTab({
  title,
  onTitle,
  onTitleCommit,
  clients,
  clientId,
  onClient,
  drawings,
  activeId,
  onOpen,
  onNew,
  estimate,
  canApplyEstimate,
  applyingEstimate,
  onApplyEstimate,
  hasId,
  dirty,
}) {
  return (
    <div className={styles.tabBody} data-testid="cad-project">
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Proyecto</div>
        <label className={styles.field}>
          <span>Nombre</span>
          <input
            className={styles.input}
            value={title}
            onChange={(event) => onTitle(event.target.value)}
            onBlur={onTitleCommit}
            data-testid="cad-project-title"
          />
        </label>
        <label className={styles.field}>
          <span>Cliente</span>
          <select className={styles.select} value={clientId || ""} onChange={(event) => onClient(event.target.value)} data-testid="cad-client-select" disabled={!hasId}>
            <option value="">{hasId ? "— Sin cliente —" : "Guarda el plano primero"}</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.label}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.stat}>
          <span>Estado</span>
          <strong>{!hasId ? "Sin guardar" : dirty ? "Cambios sin guardar" : "Guardado"}</strong>
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Estimado</div>
        <p className={styles.hint}>Envía solo cantidades (yd³, sq ft, lf) como líneas del estimado. La geometría nunca se copia al estimado. Los precios quedan en 0 para que los completes.</p>
        <button type="button" className={styles.btn} data-variant="primary" onClick={onApplyEstimate} disabled={!canApplyEstimate || applyingEstimate} data-testid="cad-apply-estimate-panel">
          {applyingEstimate ? "Aplicando…" : "Aplicar cantidades al estimado"}
        </button>
        {estimate ? (
          <div className={styles.notice} data-tone="ok" data-testid="cad-estimate-link">
            Aplicado a{" "}
            <a className={styles.link} href={estimate.id ? `/estimate/${estimate.id}` : "/estimates"} target="_blank" rel="noreferrer">
              {estimate.number || "estimado"}
            </a>
          </div>
        ) : null}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Planos guardados</div>
        <button type="button" className={styles.btn} onClick={onNew}>
          + Nuevo diseño
        </button>
        <div className={styles.productList} data-testid="cad-drawing-list">
          {drawings.map((drawing) => (
            <button key={drawing.id} type="button" className={styles.productBtn} data-active={drawing.id === activeId} onClick={() => onOpen(drawing.id)}>
              <span className={styles.productText}>
                <strong>{drawing.title}</strong>
                <em>{drawing.updatedAt ? new Date(drawing.updatedAt).toLocaleString("es") : ""}</em>
              </span>
            </button>
          ))}
          {!drawings.length ? <p className={styles.hint}>Aún no hay planos guardados.</p> : null}
        </div>
      </div>
    </div>
  );
}
