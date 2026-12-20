"use client";
import { useEffect, useRef } from "react";
import { StudioEngine } from "@/lib/studio-v2/engine/StudioEngine";
import styles from "./studio-v2.module.css";

export default function Viewport3D({ onEngineReady }) {
  const hostRef = useRef(null);
  const engineRef = useRef(null);

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const engine = new StudioEngine(hostRef.current);
    engineRef.current = engine;
    onEngineReady?.(engine);
    return () => {
      onEngineReady?.(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, [onEngineReady]);

  return <div ref={hostRef} className={styles.canvasHost} data-testid="studio-v2-viewport" />;
}
