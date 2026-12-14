"use client";

import { patternSpec, roofMaterial, sidingType } from "@/lib/cad-house-materials";
import { buildingElevation } from "@/lib/cad-house-elevation";
import { wallSiding } from "@/lib/cad-building";

const DARK = "rgba(0,0,0,0.30)";
const LIGHT = "rgba(255,255,255,0.22)";

/** Stable DOM id for a pattern + color pair. */
export function patternDomId(scope, patternId, color) {
  return `hp-${scope}-${patternId}-${String(color || "").replace(/[^0-9a-z]/gi, "")}`;
}

/**
 * <pattern> in plan/elevation inches built from the same recipes the 3D view uses.
 * `fade` lowers texture strength (used on the plan roof fill).
 */
export function PatternDef({ id, patternId, color, fade = 1 }) {
  const spec = patternSpec(patternId);
  if (!spec) return null;
  const { tileW, tileH, ops } = spec;
  const unit = Math.max(0.2, tileH / 18);
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={tileW} height={tileH}>
      <rect x={0} y={0} width={tileW} height={tileH} fill={color} />
      <g opacity={fade}>
        {ops.map((op, index) => {
          const stroke = op.tone === "light" ? LIGHT : DARK;
          if (op.t === "l") {
            return (
              <line
                key={index}
                x1={op.x1 * tileW}
                y1={op.y1 * tileH}
                x2={op.x2 * tileW}
                y2={op.y2 * tileH}
                stroke={stroke}
                strokeWidth={(op.w || 1) * 0.22 * unit}
              />
            );
          }
          return <rect key={index} x={op.x * tileW} y={op.y * tileH} width={op.w * tileW} height={op.h * tileH} fill={stroke} />;
        })}
      </g>
    </pattern>
  );
}

/** Pattern defs for every siding/roof finish a building uses. Returns ids by wall and for the roof. */
export function buildingPatternDefs(building, scope) {
  const ids = { walls: {}, roof: "" };
  const defs = [];
  const seen = new Set();
  const walls = building.points?.length || 0;
  for (let i = 0; i < walls; i += 1) {
    const finish = wallSiding(building, i);
    const spec = sidingType(finish.type);
    const id = patternDomId(scope, spec.pattern, finish.color);
    ids.walls[i] = id;
    if (!seen.has(id)) {
      seen.add(id);
      defs.push(<PatternDef key={id} id={id} patternId={spec.pattern} color={finish.color} />);
    }
  }
  const roof = roofMaterial(building.roofMaterial);
  const roofId = patternDomId(scope, roof.pattern, building.roofColor);
  ids.roof = roofId;
  if (!seen.has(roofId)) defs.push(<PatternDef key={roofId} id={roofId} patternId={roof.pattern} color={building.roofColor} />);
  return { ids, defs };
}

const darken = (hex, amount = 0.25) => {
  const h = String(hex || "#888888").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0;
  const r = Math.max(0, Math.round(((n >> 16) & 255) * (1 - amount)));
  const g = Math.max(0, Math.round(((n >> 8) & 255) * (1 - amount)));
  const b = Math.max(0, Math.round((n & 255) * (1 - amount)));
  return `rgb(${r},${g},${b})`;
};

function GlassGrid({ x0, y0, w, h, grid, frame, sw }) {
  const lines = [];
  const add = (x1, y1, x2, y2) => lines.push(<line key={lines.length} x1={x1} y1={y1} x2={x2} y2={y2} stroke={frame} strokeWidth={sw * 0.5} />);
  if (grid === "colonial") {
    for (const f of [1 / 3, 2 / 3]) add(x0 + w * f, y0, x0 + w * f, y0 + h);
    add(x0, y0 + h / 2, x0 + w, y0 + h / 2);
  } else if (grid === "prairie") {
    const m = Math.min(w, h) * 0.22;
    add(x0 + m, y0, x0 + m, y0 + h);
    add(x0 + w - m, y0, x0 + w - m, y0 + h);
    add(x0, y0 + m, x0 + w, y0 + m);
    add(x0, y0 + h - m, x0 + w, y0 + h - m);
  } else if (grid === "top") {
    const cut = y0 + h * 0.34;
    add(x0, cut, x0 + w, cut);
    for (const f of [1 / 3, 2 / 3]) add(x0 + w * f, y0, x0 + w * f, cut);
  }
  return <g>{lines}</g>;
}

function ElevationOpening({ opening, top }) {
  const frame = opening.color || "#f4f3ee";
  const edge = darken(frame, 0.45);
  const w = opening.x1 - opening.x0;
  const h = opening.y1 - opening.y0;
  const y = top - opening.y1;
  const x = opening.x0;
  const sw = Math.max(1.2, Math.min(3.5, w / 14));
  const isWindow = opening.kind === "window";
  const glass = "#a9cde4";
  const glassOpacity = 0.85;

  if (isWindow) {
    const inset = sw * 1.4;
    const gx = x + inset;
    const gy = y + inset;
    const gw = w - inset * 2;
    const gh = h - inset * 2;
    const archR = opening.arched ? gw / 2 : 0;
    const outer = opening.arched
      ? `M ${x} ${y + h} L ${x} ${y + w / 2} A ${w / 2} ${w / 2} 0 0 1 ${x + w} ${y + w / 2} L ${x + w} ${y + h} Z`
      : null;
    const inner = opening.arched
      ? `M ${gx} ${gy + gh} L ${gx} ${gy + archR} A ${archR} ${archR} 0 0 1 ${gx + gw} ${gy + archR} L ${gx + gw} ${gy + gh} Z`
      : null;
    return (
      <g data-testid={`cad-elev-window-${opening.id}`} data-style={opening.style}>
        {opening.bay ? (
          <path d={`M ${x - w * 0.06} ${y + h} L ${x + w * 0.1} ${y - 3} L ${x + w * 0.9} ${y - 3} L ${x + w * 1.06} ${y + h} Z`} fill={darken(frame, 0.18)} stroke={edge} strokeWidth={0.8} />
        ) : null}
        {outer ? <path d={outer} fill={frame} stroke={edge} strokeWidth={0.8} /> : <rect x={x} y={y} width={w} height={h} fill={frame} stroke={edge} strokeWidth={0.8} />}
        {inner ? <path d={inner} fill={glass} opacity={glassOpacity} /> : <rect x={gx} y={gy} width={gw} height={gh} fill={glass} opacity={glassOpacity} />}
        {opening.style === "double-hung" || opening.style === "single-hung" ? <line x1={gx} y1={gy + gh / 2} x2={gx + gw} y2={gy + gh / 2} stroke={frame} strokeWidth={sw * 1.2} /> : null}
        {opening.style === "window-slider" ? <line x1={gx + gw / 2} y1={gy} x2={gx + gw / 2} y2={gy + gh} stroke={frame} strokeWidth={sw * 1.2} /> : null}
        {opening.style === "casement" ? <path d={`M ${gx + gw} ${gy} L ${gx} ${gy + gh / 2} L ${gx + gw} ${gy + gh}`} fill="none" stroke={edge} strokeWidth={0.7} strokeDasharray="3 2" /> : null}
        {opening.bay ? (
          <>
            <line x1={gx + gw / 3} y1={gy} x2={gx + gw / 3} y2={gy + gh} stroke={frame} strokeWidth={sw} />
            <line x1={gx + (gw * 2) / 3} y1={gy} x2={gx + (gw * 2) / 3} y2={gy + gh} stroke={frame} strokeWidth={sw} />
          </>
        ) : null}
        {opening.grid && opening.grid !== "none" ? <GlassGrid x0={gx} y0={gy} w={gw} h={gh} grid={opening.grid} frame={frame} sw={sw} /> : null}
        <rect x={x - 3} y={y + h} width={w + 6} height={3} fill={darken(frame, 0.1)} stroke={edge} strokeWidth={0.5} />
      </g>
    );
  }

  // doors / sliders / garage
  const isGarage = opening.kind === "garage";
  return (
    <g data-testid={`cad-elev-door-${opening.id}`} data-style={opening.style}>
      <rect x={x - 2} y={y - 2} width={w + 4} height={h + 2} fill={darken(frame, 0.15)} stroke={edge} strokeWidth={0.7} />
      <rect x={x} y={y} width={w} height={h} fill={frame} stroke={edge} strokeWidth={0.8} />
      {isGarage ? (
        <>
          {[1, 2, 3, 4].map((i) => (
            <line key={i} x1={x} y1={y + (h * i) / 5} x2={x + w} y2={y + (h * i) / 5} stroke={edge} strokeWidth={0.7} />
          ))}
          {Array.from({ length: Math.max(3, Math.round(w / 24)) }, (_, i, arr) => (
            <rect key={i} x={x + ((i + 0.15) * w) / arr.length} y={y + h * 0.1} width={(w / arr.length) * 0.7} height={h * 0.1} fill={glass} opacity={0.7} stroke={edge} strokeWidth={0.4} />
          ))}
        </>
      ) : opening.glass === "full" ? (
        <>
          {Array.from({ length: opening.leaves }, (_, i) => {
            const lw = w / opening.leaves;
            return (
              <g key={i}>
                <rect x={x + i * lw + sw} y={y + sw} width={lw - sw * 2} height={h - sw * 2} fill={glass} opacity={glassOpacity} stroke={edge} strokeWidth={0.5} />
                {opening.style === "french" ? (
                  <>
                    <line x1={x + i * lw + lw / 2} y1={y + sw} x2={x + i * lw + lw / 2} y2={y + h - sw} stroke={frame} strokeWidth={sw * 0.5} />
                    {[0.25, 0.5, 0.75].map((f) => (
                      <line key={f} x1={x + i * lw + sw} y1={y + h * f} x2={x + (i + 1) * lw - sw} y2={y + h * f} stroke={frame} strokeWidth={sw * 0.5} />
                    ))}
                  </>
                ) : null}
              </g>
            );
          })}
          {opening.leaves > 1 ? <line x1={x + w / 2} y1={y} x2={x + w / 2} y2={y + h} stroke={edge} strokeWidth={1} /> : null}
        </>
      ) : (
        <>
          {opening.leaves > 1 ? <line x1={x + w / 2} y1={y} x2={x + w / 2} y2={y + h} stroke={edge} strokeWidth={1} /> : null}
          {Array.from({ length: opening.leaves }, (_, i) => {
            const lw = w / opening.leaves;
            const px = x + i * lw + lw * 0.16;
            const pw = lw * 0.68;
            return (
              <g key={i}>
                {opening.glass === "lite" ? (
                  <rect x={px} y={y + h * 0.1} width={pw} height={h * 0.3} fill={glass} opacity={glassOpacity} stroke={edge} strokeWidth={0.5} />
                ) : (
                  <rect x={px} y={y + h * 0.08} width={pw} height={h * 0.2} fill="none" stroke={edge} strokeWidth={0.6} />
                )}
                <rect x={px} y={y + h * (opening.glass === "lite" ? 0.48 : 0.34)} width={pw} height={h * (opening.glass === "lite" ? 0.42 : 0.24)} fill="none" stroke={edge} strokeWidth={0.6} />
                {opening.glass !== "lite" ? <rect x={px} y={y + h * 0.64} width={pw} height={h * 0.26} fill="none" stroke={edge} strokeWidth={0.6} /> : null}
                <circle cx={x + i * lw + (opening.leaves > 1 ? (i === 0 ? lw - 4 : 4) : lw - 4)} cy={y + h * 0.5} r={1.6} fill="#d4af37" />
              </g>
            );
          })}
        </>
      )}
    </g>
  );
}

/**
 * Front elevation preview of one wall: siding pattern, roof silhouette, doors and windows.
 * Original generic illustration (procedural), not a construction drawing.
 */
export function ElevationSvg({ building, wallIndex, k = 1, scope = "elev", maxHeight = 220 }) {
  const el = buildingElevation(building, wallIndex, k);
  if (!el) return null;
  const { ids, defs } = buildingPatternDefs(building, scope);
  const pad = 24;
  const { minX, maxX, topY } = el.bounds;
  const widthIn = maxX - minX + pad * 2;
  const heightIn = topY + 6 + pad;
  const top = topY + pad * 0.5; // svg y of ground = top
  const Y = (y) => top - y;
  const poly = (points) => points.map((p) => `${p.x} ${Y(p.y)}`).join(" L ");
  const wallId = ids.walls[el.wallIndex];
  const flatRoof = building.roofType === "flat";
  return (
    <svg
      viewBox={`${minX - pad} 0 ${widthIn} ${heightIn}`}
      style={{ width: "100%", maxHeight, display: "block", background: "linear-gradient(#1e2c3f,#223a52)", borderRadius: 8 }}
      role="img"
      aria-label="Vista frontal de la casa"
      data-testid="cad-elevation-svg"
      data-wall={el.wallIndex}
      data-siding-type={el.siding.type}
      data-siding-color={el.siding.color}
      data-roof-material={building.roofMaterial}
      data-roof-color={building.roofColor}
    >
      <defs>{defs}</defs>
      <rect x={minX - pad} y={Y(0)} width={widthIn} height={heightIn - Y(0)} fill="#3b5236" />
      <rect x={0} y={Y(el.heightIn)} width={el.lengthIn} height={el.heightIn} fill={`url(#${wallId})`} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} data-testid="cad-elevation-wall" />
      {el.gable ? <path d={`M ${poly(el.gable)} Z`} fill={`url(#${wallId})`} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} /> : null}
      <path d={`M ${poly(el.roof)} Z`} fill={`url(#${ids.roof})`} stroke="rgba(0,0,0,0.55)" strokeWidth={1.2} data-testid="cad-elevation-roof" opacity={flatRoof ? 1 : 1} />
      {el.gable && building.roofType === "gable" ? (
        <path d={`M ${poly(el.gable)} Z`} fill={`url(#${wallId})`} />
      ) : null}
      {el.openings.map((opening) => (
        <ElevationOpening key={opening.id} opening={opening} top={top} />
      ))}
    </svg>
  );
}
