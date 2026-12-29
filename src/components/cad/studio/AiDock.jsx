"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { Icon } from "./icons";
import styles from "./studio.module.css";

export function describeAction(action = {}) {
  switch (action.type) {
    case "patio_free":
      return `Patio ${action.widthFt || 24}×${action.depthFt || 24} ft con borde soldado`;
    case "patio_back":
      return `Patio atrás de la casa${action.widthFt ? ` ${action.widthFt}×${action.depthFt} ft` : ""}`;
    case "walk":
      return `Camino ${action.widthFt || 4}×${action.lengthFt || 18} ft`;
    case "fire_pit":
      return "Fire pit";
    case "tree":
      return `${action.count || 3} árboles`;
    case "draw_house":
      return action.widthFt ? `Casa ${action.widthFt}×${action.depthFt} ft` : "Casa";
    case "trace_house":
      return "Trazar casa con IA sobre la foto";
    case "add_door":
      return `${action.kind === "window" ? "Ventana" : "Puerta"} (${action.side})`;
    case "add_deck":
      return `Deck ${action.widthFt}×${action.depthFt} ft${action.atDoor ? " en la puerta" : ""}`;
    case "add_bed":
      return `Jardín ${action.widthFt}×${action.depthFt} ft`;
    case "walk_door":
      return "Camino de la puerta a la calle";
    case "load_site":
      return `Importar sitio: ${action.query}`;
    case "show_3d":
      return "Vista 3D con la foto del terreno";
    case "front_modern":
      return "Hardscape moderno al frente";
    case "set_surface":
      return `Material ${action.material || "brick"} en ${action.target || "walk"}`;
    case "quote":
      return "Precio, medidas y materiales";
    case "undo":
      return "Deshacer";
    case "fit":
      return "Encuadrar vista";
    case "zoom_in":
      return "Acercar";
    case "zoom_out":
      return "Alejar";
    default:
      return action.type;
  }
}

const SUGGESTIONS = [
  "dibuja una casa de 40x28 y un hardscape enfrente moderno, dame el precio",
  "cambiale el ladrillo al sidewalk y dame medidas y materiales",
  "quiero esta casa de la direccion 1007 S Park Blvd, Streamwood IL",
];

function money(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

export default function AiDock({ onRun, getSnapshot, quote }) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const [log, setLog] = useState([]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [log, open]);

  const ask = async (text) => {
    const message = String(text || "").trim();
    if (message.length < 2 || busy) return;
    setBusy(true);
    setOpen(true);
    setLog((prev) => [...prev, { role: "user", text: message }]);
    setPrompt("");
    try {
      const payload = await getJsonOrThrow(
        await apiFetch("/api/cad/assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          timeoutMs: 30000,
          body: JSON.stringify({ message, snapshot: getSnapshot?.() || {} }),
        }),
        "El asistente no respondió",
      );
      const data = payload.data || {};
      const actions = Array.isArray(data.actions) ? data.actions : [];
      const result = actions.length ? await onRun(actions) : { done: [] };
      const done = Array.isArray(result) ? result : result?.done || [];
      const priced = Array.isArray(result) ? null : result?.quote;
      const priceLine = priced?.lines?.length ? `Total ${money(priced.total)}` : "";
      setLog((prev) => [
        ...prev,
        {
          role: "ai",
          text: [data.reply, priceLine].filter(Boolean).join(" ") || (actions.length ? "Listo." : "No encontré qué dibujar con eso. Prueba: «hardscape enfrente moderno y dame el precio»."),
          done: done.length ? done : actions.map(describeAction),
          source: data.source,
        },
      ]);
    } catch (error) {
      setLog((prev) => [...prev, { role: "ai", text: error.message || "No se pudo completar la orden.", error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.ai} data-testid="cad-studio" aria-label="Asistente de diseño">
      <div className={styles.aiHead}>
        <span className={styles.aiDot} />
        <b>Asistente de diseño</b>
        <span>· ejecuta órdenes en el plano</span>
        <span style={{ flex: 1 }} />
        <button type="button" className={styles.iconBtn} aria-label={open ? "Minimizar" : "Expandir"} onClick={() => setOpen((v) => !v)} data-testid="cad-ai-toggle">
          <Icon name={open ? "minus" : "plus"} />
        </button>
      </div>
      {open && log.length ? (
        <div className={styles.aiLog} data-testid="cad-ai-log">
          {log.slice(-8).map((entry, index) => (
            <div key={index} className={styles.aiMsg} data-role={entry.role} data-testid={`cad-ai-msg-${entry.role}`}>
              {entry.text}
              {entry.done?.length ? (
                <ul data-testid="cad-ai-done">
                  {entry.done.map((item, i) => (
                    <li key={i}>✓ {item}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      ) : null}
      {open && !log.length ? (
        <div className={styles.aiChips}>
          {SUGGESTIONS.map((item) => (
            <button key={item} type="button" className={styles.chip} onClick={() => ask(item)} disabled={busy}>
              {item}
            </button>
          ))}
        </div>
      ) : null}
      {open && quote?.lines?.length ? (
        <div className={styles.quoteCard} data-testid="cad-design-quote">
          <div className={styles.quoteHead}>
            <b>Precio de este diseño</b>
            <strong data-testid="cad-quote-total">{money(quote.total)}</strong>
          </div>
          <ul>
            {quote.lines.map((line) => (
              <li key={line.id} data-testid="cad-quote-line">
                <span>
                  {line.name} · {line.material}
                  <small>{line.measure}</small>
                </span>
                <span>
                  {line.qty} {line.unit} × {money(line.unitPrice)}
                  <b>{money(line.total)}</b>
                </span>
              </li>
            ))}
          </ul>
          <p>{quote.note}</p>
        </div>
      ) : null}
      <form
        className={styles.aiForm}
        onSubmit={(event) => {
          event.preventDefault();
          ask(prompt);
        }}
      >
        <input
          className={styles.input}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Ej.: hardscape enfrente moderno y dame el precio"
          aria-label="Orden para el asistente"
          data-testid="cad-ai-input"
        />
        <button type="submit" className={styles.btn} data-variant="primary" disabled={busy || prompt.trim().length < 2} data-testid="cad-ai-send">
          <Icon name="sparkle" />
          {busy ? "Trabajando…" : "Ejecutar"}
        </button>
      </form>
    </section>
  );
}
