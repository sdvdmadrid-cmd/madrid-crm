"use client";

import { useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import styles from "./cad.module.css";

export default function CadStudioBar({ hasHouse, canWalk = false, onPatio, onFire, onWalk, onTrees, onAssist }) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const ask = async (event) => {
    event.preventDefault();
    if (prompt.trim().length < 2) return;
    setBusy(true);
    setNote("");
    try {
      const snapshot =
        typeof window !== "undefined" && typeof window.__fieldbaseCadSnapshot === "function"
          ? window.__fieldbaseCadSnapshot()
          : { hasHouse };
      const payload = await getJsonOrThrow(
        await apiFetch("/api/cad/assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: prompt.trim(),
            snapshot,
          }),
        }),
        "La IA no respondió",
      );
      const data = payload.data || {};
      onAssist?.(data.actions || []);
      setNote(data.reply || "Listo");
      setPrompt("");
    } catch (err) {
      setNote(err.message || "No se pudo ayudar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.studio} data-testid="cad-studio">
      <button className={styles.primary} type="button" data-testid="cad-patio-back" onClick={onPatio} disabled={!hasHouse}>
        Patio atrás
      </button>
      <button className={styles.ghost} type="button" data-testid="cad-walk" onClick={onWalk} disabled={!canWalk}>
        Camino
      </button>
      <button className={styles.ghost} type="button" onClick={onFire} disabled={!hasHouse}>
        Fire pit
      </button>
      <button className={styles.ghost} type="button" onClick={onTrees} disabled={!hasHouse}>
        Árboles
      </button>
      <form className={styles.studioAsk} onSubmit={ask}>
        <input
          className={styles.search}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="IA: dibuja la casa y un patio 20x20"
          data-testid="cad-ai-input"
        />
        <button className={styles.primary} type="submit" disabled={busy}>
          {busy ? "…" : "IA"}
        </button>
      </form>
      {note ? <p className={styles.hint}>{note}</p> : null}
    </div>
  );
}
