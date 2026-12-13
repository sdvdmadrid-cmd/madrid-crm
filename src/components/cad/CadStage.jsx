"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CadEarth, { cadEarthAvailable } from "./CadEarth";
import CadView3D from "./CadView3D";
import {
  PX_PER_INCH,
  PX_PER_MM,
  formatLength,
  listShapes,
  scaleBarSpec,
  wallPolygon,
} from "@/lib/cad-geometry";
import {
  computeSetbackPolygon,
  drainageArrowMarks,
  hardscapeOutsideSetback,
  isDrainageShape,
  isPropertyShape,
  listPropertyShapes,
} from "@/lib/cad-site-constraints";
import styles from "./cad.module.css";

function toPx(unitSystem) {
  return unitSystem === "metric" ? PX_PER_MM : PX_PER_INCH;
}

function pointsPath(points, closed = true) {
  if (!points?.length) return "";
  const [first, ...rest] = points;
  return `M ${first.x} ${first.y} ${rest.map((point) => `L ${point.x} ${point.y}`).join(" ")}${closed ? " Z" : ""}`;
}

function shapePath(shape) {
  if (shape.type === "rect") {
    return `M ${shape.x} ${shape.y} h ${shape.width} v ${shape.height} h ${-shape.width} Z`;
  }
  if (shape.type === "circle") {
    const r = Number(shape.r || 0);
    const cx = Number(shape.cx || 0);
    const cy = Number(shape.cy || 0);
    return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`;
  }
  if (shape.type === "poly" && Array.isArray(shape.points)) {
    return pointsPath(shape.points, Boolean(shape.closed));
  }
  if (shape.type === "drainage" && Array.isArray(shape.points)) {
    return pointsPath(shape.points, false);
  }
  if (shape.type === "arc") {
    const r = Number(shape.r || 0);
    const start = Number(shape.startAngle || 0);
    const sweep = Number(shape.sweep || 0);
    const x1 = Number(shape.cx || 0) + Math.cos(start) * r;
    const y1 = Number(shape.cy || 0) + Math.sin(start) * r;
    const x2 = Number(shape.cx || 0) + Math.cos(start + sweep) * r;
    const y2 = Number(shape.cy || 0) + Math.sin(start + sweep) * r;
    const large = Math.abs(sweep) > Math.PI ? 1 : 0;
    const sweepFlag = sweep >= 0 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} ${sweepFlag} ${x2} ${y2}`;
  }
  if (shape.type === "line" || shape.type === "measure" || shape.type === "dimension") {
    return `M ${shape.x1} ${shape.y1} L ${shape.x2} ${shape.y2}`;
  }
  if (shape.type === "wall") {
    return pointsPath(wallPolygon(shape), true);
  }
  return "";
}

function dimParts(shape) {
  const x1 = Number(shape.x1 || 0);
  const y1 = Number(shape.y1 || 0);
  const x2 = Number(shape.x2 || 0);
  const y2 = Number(shape.y2 || 0);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const tick = 8;
  return {
    x1,
    y1,
    x2,
    y2,
    mx: (x1 + x2) / 2 + px * 6,
    my: (y1 + y2) / 2 + py * 6,
    ticks: [
      `M ${x1} ${y1} L ${x1 + px * tick} ${y1 + py * tick}`,
      `M ${x2} ${y2} L ${x2 + px * tick} ${y2 + py * tick}`,
      `M ${x1 + px * 4} ${y1 + py * 4} L ${x2 + px * 4} ${y2 + py * 4}`,
      `M ${x1 + px * 4 - ux * 4} ${y1 + py * 4 - uy * 4} L ${x1 + px * 4 + ux * 2} ${y1 + py * 4 + uy * 2}`,
      `M ${x2 + px * 4 + ux * 4} ${y2 + py * 4 + uy * 4} L ${x2 + px * 4 - ux * 2} ${y2 + py * 4 - uy * 2}`,
    ].join(" "),
    label: formatLength(len, shape.unitSystem),
  };
}

function BlockMark({ shape, selected }) {
  const x = Number(shape.x || 0);
  const y = Number(shape.y || 0);
  const r = Number(shape.r || 12);
  const color = selected ? "#f8fafc" : shape.color || shape.stroke || "#4ade80";
  const symbol = shape.symbol || "plant";
  if (symbol === "tree") {
    return (
      <g>
        <circle cx={x} cy={y} r={r} fill="rgba(22,163,74,0.2)" stroke={color} strokeWidth={0.8} />
        <circle cx={x} cy={y} r={r * 0.38} fill="rgba(21,128,61,0.35)" stroke={color} strokeWidth={0.5} />
      </g>
    );
  }
  if (symbol === "conifer") {
    return (
      <g>
        <polygon
          points={`${x},${y - r} ${x + r * 0.7},${y + r * 0.55} ${x - r * 0.7},${y + r * 0.55}`}
          fill="rgba(22,163,74,0.28)"
          stroke={color}
        />
      </g>
    );
  }
  if (symbol === "light") {
    return (
      <g>
        <circle cx={x} cy={y} r={r} fill="rgba(253,224,71,0.18)" stroke={color} />
        <circle cx={x} cy={y} r={2.2} fill={color} />
      </g>
    );
  }
  if (symbol === "fire") {
    return (
      <g>
        <circle cx={x} cy={y} r={r} fill="none" stroke={color} strokeDasharray="3 2" />
        <circle cx={x} cy={y} r={r * 0.45} fill="rgba(251,113,133,0.35)" stroke="#fb7185" />
      </g>
    );
  }
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="rgba(74,222,128,0.22)" stroke={color} />
      <circle cx={x} cy={y} r={Math.max(2, r * 0.25)} fill={color} />
    </g>
  );
}

function boardOverlay(shape) {
  if (shape.type !== "rect" || shape.pattern !== "deck-boards") return null;
  const spacing = Number(shape.boardWidthIn || 5.5);
  const x = Number(shape.x || 0);
  const y = Number(shape.y || 0);
  const width = Number(shape.width || 0);
  const height = Number(shape.height || 0);
  const parts = [];
  for (let cursor = y + spacing; cursor < y + height - 0.5; cursor += spacing) {
    parts.push(`M ${x} ${cursor} h ${width}`);
  }
  if (!parts.length) return null;
  return (
    <path
      d={parts.join(" ")}
      fill="none"
      stroke={shape.stroke || shape.color || "#c48a54"}
      strokeWidth={0.4}
      opacity={0.55}
    />
  );
}

function paverHatch(shape) {
  if (shape.type !== "rect") return null;
  const pattern = shape.pattern || "";
  if (!pattern || pattern === "deck-boards") return null;
  const x = Number(shape.x || 0);
  const y = Number(shape.y || 0);
  const width = Number(shape.width || 0);
  const height = Number(shape.height || 0);
  const color = shape.stroke || shape.color || "#94a3b8";
  const parts = [];
  if (pattern === "herringbone") {
    for (let i = -height; i < width + height; i += 8) {
      parts.push(`M ${x + i} ${y} L ${x + i + height} ${y + height}`);
      parts.push(`M ${x + i} ${y + height} L ${x + i + height} ${y}`);
    }
  } else if (pattern === "soldier") {
    for (let cursor = x + 2; cursor < x + width; cursor += 4) {
      parts.push(`M ${cursor} ${y} v ${height}`);
    }
  } else if (pattern === "basketweave") {
    for (let row = 0; row < height; row += 8) {
      const even = Math.floor(row / 8) % 2 === 0;
      if (even) {
        for (let col = 0; col < width; col += 8) parts.push(`M ${x + col} ${y + row} h 8 v 4 h -8`);
      } else {
        for (let col = 0; col < width; col += 8) parts.push(`M ${x + col} ${y + row} v 8 h 4 v -8`);
      }
    }
  } else {
    const step = pattern === "ashlar" ? 10 : 6;
    for (let row = 0; row < height; row += step) {
      const offset = (Math.floor(row / step) % 2) * (step / 2);
      parts.push(`M ${x} ${y + row} h ${width}`);
      for (let col = offset; col < width; col += step * 1.6) {
        parts.push(`M ${x + col} ${y + row} v ${step}`);
      }
    }
  }
  if (!parts.length) return null;
  const clipId = `clip-${shape.id}`;
  return (
    <g>
      <clipPath id={clipId}>
        <rect x={x} y={y} width={width} height={height} />
      </clipPath>
      <path
        d={parts.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth={0.35}
        opacity={0.45}
        clipPath={`url(#${clipId})`}
      />
    </g>
  );
}

function centroid(shape) {
  if (shape.type === "rect") return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
  if (shape.type === "circle") return { x: shape.cx, y: shape.cy };
  if ((shape.type === "poly" || shape.type === "drainage") && shape.points?.length) {
    const xs = shape.points.map((p) => p.x);
    const ys = shape.points.map((p) => p.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  }
  if (shape.x1 != null) return { x: (shape.x1 + shape.x2) / 2, y: (shape.y1 + shape.y2) / 2 };
  return null;
}

function SetbackGuides({ geometry }) {
  const properties = listPropertyShapes(geometry);
  return properties.map((shape) => {
    const inset = computeSetbackPolygon(shape);
    if (inset.length < 3) return null;
    return (
      <path
        key={`setback-${shape.id}`}
        d={pointsPath(inset, true)}
        fill="none"
        stroke="#f97316"
        strokeWidth={0.9}
        strokeDasharray="8 5"
        opacity={0.85}
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
        data-testid={`cad-setback-${shape.id}`}
      />
    );
  });
}

function DrainageMarks({ shape, selected }) {
  const marks = drainageArrowMarks(shape.points || [], 1);
  const stroke = selected ? "#f8fafc" : shape.stroke || "#0ea5e9";
  return (
    <g>
      <path
        d={shapePath(shape)}
        fill="none"
        stroke={stroke}
        strokeWidth={selected ? 1.8 : 1.25}
        vectorEffect="non-scaling-stroke"
      />
      {marks.map((mark, index) => (
        <polygon
          key={`${shape.id}-arr-${index}`}
          points={`${mark.tip.x},${mark.tip.y} ${mark.left.x},${mark.left.y} ${mark.right.x},${mark.right.y}`}
          fill={stroke}
        />
      ))}
      {marks[0] ? (
        <text
          x={marks[0].mid.x}
          y={marks[0].mid.y - 4}
          fill={stroke}
          fontSize={6}
          textAnchor="middle"
        >
          {shape.label || `Drenaje ${shape.gradePercent ?? 2}%`}
        </text>
      ) : null}
    </g>
  );
}

function SetbackWarnings({ geometry }) {
  const warnings = hardscapeOutsideSetback(geometry);
  if (!warnings.length) return null;
  const byId = new Set(warnings.map((item) => item.shapeId));
  return listShapes(geometry)
    .filter((shape) => byId.has(shape.id))
    .map((shape) => (
      <path
        key={`warn-${shape.id}`}
        d={shapePath(shape)}
        fill="rgba(248, 113, 113, 0.18)"
        stroke="#ef4444"
        strokeWidth={1.4}
        strokeDasharray="5 3"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
        data-testid={`cad-setback-warn-${shape.id}`}
      />
    ));
}

export default function CadStage({
  geometry,
  pan,
  zoom,
  draft,
  cursor,
  snap,
  selectedId,
  handles = [],
  viewMode = "plan",
  mapRef,
  onMapSync,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onWheel,
}) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const scale = toPx(unitSystem);
  const shapes = useMemo(() => listShapes(geometry), [geometry]);
  const minor = unitSystem === "metric" ? 100 : 6;
  const major = minor * 4;
  const north = Number(geometry?.northDeg || 0);
  const site = geometry?.site;
  const reference = geometry?.reference;
  const scaleBar = scaleBarSpec({ zoom, unitSystem, targetPx: 120 });
  const handleIn = 10 / Math.max(0.05, zoom * scale);
  const earth = Boolean(site?.lat);
  const show3d = viewMode === "iso";
  const world = `translate(${pan.x} ${pan.y}) scale(${zoom * scale})`;
  const wrapRef = useRef(null);
  const [frame, setFrame] = useState({ w: 1200, h: 800 });
  useEffect(() => {
    const node = wrapRef.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect?.width) return;
      setFrame({ w: Math.max(320, Math.round(rect.width)), h: Math.max(240, Math.round(rect.height)) });
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={styles.stageStack} ref={wrapRef}>
      {show3d ? <CadView3D geometry={geometry} /> : null}
      {!show3d && earth && cadEarthAvailable() ? <CadEarth site={site} mapRef={mapRef} onSync={onMapSync} /> : null}
    <svg
      className={styles.stage}
      viewBox={`0 0 ${frame.w} ${frame.h}`}
      preserveAspectRatio="none"
      data-testid="cad-stage"
      style={show3d ? { visibility: "hidden", pointerEvents: "none" } : undefined}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
    >
      <defs>
        <pattern
          id="cad-minor"
          width={minor}
          height={minor}
          patternUnits="userSpaceOnUse"
          patternTransform={world}
        >
          <path d={`M ${minor} 0 L 0 0 0 ${minor}`} fill="none" stroke="rgba(125,211,199,0.14)" strokeWidth={0.18} />
        </pattern>
        <pattern
          id="cad-major"
          width={major}
          height={major}
          patternUnits="userSpaceOnUse"
          patternTransform={world}
        >
          <rect width={major} height={major} fill="url(#cad-minor)" />
          <path d={`M ${major} 0 L 0 0 0 ${major}`} fill="none" stroke="rgba(125,211,199,0.32)" strokeWidth={0.4} />
        </pattern>
        <pattern id="cad-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(45,212,191,0.35)" strokeWidth="1" />
        </pattern>
        <filter id="cad-glow">
          <feGaussianBlur stdDeviation="1.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect x={0} y={0} width={frame.w} height={frame.h} fill={earth ? "transparent" : "#0b1220"} />
      <g transform={world}>
        {!earth ? <rect x={-4000} y={-4000} width={16000} height={16000} fill="url(#cad-major)" /> : null}
        {reference?.imageUrl ? (
          <image
            href={reference.imageUrl}
            x={Number(reference.x || 0)}
            y={Number(reference.y || 0)}
            width={Number(reference.widthIn || 1)}
            height={Number(reference.heightIn || 1)}
            opacity={0.9}
            preserveAspectRatio="none"
          />
        ) : null}
        {earth && !cadEarthAvailable() && site.imageUrl ? (
          <image
            href={site.imageUrl}
            x={Number(site.x || 0)}
            y={Number(site.y || 0)}
            width={Number(site.widthIn || 1)}
            height={Number(site.heightIn || 1)}
            preserveAspectRatio="none"
          />
        ) : null}
        {shapes.map((shape) => {
          const selected = shape.id === selectedId;
          const stroke = selected ? "#f8fafc" : shape.stroke || "#2dd4bf";
          const center = centroid(shape);
          if (shape.type === "note") {
            return (
              <text key={shape.id} x={Number(shape.x || 0)} y={Number(shape.y || 0)} fill="#fde68a" fontSize={7}>
                {shape.text || "Nota"}
              </text>
            );
          }
          const rotation = Number(shape.rotation || 0);
          const pivot = shape.type === "rect"
            ? {
                x: Number(shape.x || 0) + Number(shape.width || 0) / 2,
                y: Number(shape.y || 0) + Number(shape.height || 0) / 2,
              }
            : null;
          const spin = rotation && pivot ? `rotate(${rotation} ${pivot.x} ${pivot.y})` : undefined;
          if (shape.type === "block") {
            return (
              <g key={shape.id} filter={selected ? "url(#cad-glow)" : undefined} transform={spin}>
                <BlockMark shape={shape} selected={selected} />
                {shape.label ? (
                  <text x={shape.x} y={Number(shape.y) + Number(shape.r || 12) + 8} fill="#e8eef8" fontSize={6} textAnchor="middle">
                    {shape.label}
                  </text>
                ) : null}
              </g>
            );
          }
          if (shape.type === "dimension") {
            const dim = dimParts({ ...shape, unitSystem });
            return (
              <g key={shape.id} filter={selected ? "url(#cad-glow)" : undefined} transform={spin}>
                <path d={dim.ticks} fill="none" stroke="#fbbf24" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />
                <text x={dim.mx} y={dim.my} fill="#fbbf24" fontSize={7} textAnchor="middle">
                  {dim.label}
                </text>
              </g>
            );
          }
          if (isDrainageShape(shape)) {
            return (
              <g key={shape.id} filter={selected ? "url(#cad-glow)" : undefined} data-testid={`cad-drainage-${shape.id}`}>
                <DrainageMarks shape={shape} selected={selected} />
              </g>
            );
          }
          const isBuilding = shape.label === "Building";
          const property = isPropertyShape(shape);
          return (
            <g key={shape.id} filter={selected ? "url(#cad-glow)" : undefined} transform={spin}>
              <path
                d={shapePath(shape)}
                fill={
                  property
                    ? shape.fill || "rgba(234, 88, 12, 0.05)"
                    : isBuilding
                    ? "rgba(15, 23, 42, 0.12)"
                    : shape.type === "wall"
                    ? "rgba(251,113,133,0.28)"
                    : shape.fill === "none"
                      ? "none"
                      : shape.color && (shape.type === "rect" || shape.type === "poly")
                        ? `${shape.color}59`
                        : shape.type === "rect" || shape.type === "poly"
                          ? "url(#cad-hatch)"
                          : shape.fill || "rgba(45,212,191,0.16)"
                }
                stroke={property ? (selected ? "#f8fafc" : shape.stroke || "#ea580c") : stroke}
                strokeWidth={selected ? 1.8 : property ? 1.35 : shape.type === "wall" ? 0.6 : 1.05}
                vectorEffect="non-scaling-stroke"
              />
              {boardOverlay(shape)}
              {paverHatch(shape)}
              {center && shape.label && shape.type !== "measure" ? (
                <text x={center.x} y={center.y} fill="#e8eef8" fontSize={6} textAnchor="middle" opacity={0.85}>
                  {shape.colorName ? `${shape.series || shape.label} · ${shape.colorName}` : shape.label}
                </text>
              ) : null}
            </g>
          );
        })}
        <SetbackGuides geometry={geometry} />
        <SetbackWarnings geometry={geometry} />
        {draft?.path ? (
          <g>
            <path
              d={draft.path}
              fill={draft.fill || "none"}
              stroke="#fbbf24"
              strokeDasharray="4 3"
              strokeWidth={1.2}
              vectorEffect="non-scaling-stroke"
            />
            {draft.length ? (
              <text x={cursor?.x || 0} y={(cursor?.y || 0) - 4} fill="#fbbf24" fontSize={7}>
                {formatLength(draft.length, unitSystem)}
              </text>
            ) : null}
            {(draft.points || []).map((point, index) => (
              <g key={`c-${index}`}>
                <circle cx={point.x} cy={point.y} r={4} fill="#04221f" stroke="#fbbf24" strokeWidth={0.8} />
                <text x={point.x} y={point.y + 1.6} fill="#fbbf24" fontSize={5} textAnchor="middle">
                  {index + 1}
                </text>
              </g>
            ))}
          </g>
        ) : null}
        {snap ? (
          <g>
            <rect x={snap.x - 3} y={snap.y - 3} width={6} height={6} fill="none" stroke="#fbbf24" strokeWidth={0.7} />
            <text x={snap.x + 5} y={snap.y - 5} fill="#fbbf24" fontSize={6}>
              {snap.kind}
            </text>
          </g>
        ) : null}
        {handles.map((handle) => (
          <rect
            key={handle.id}
            x={handle.x - handleIn / 2}
            y={handle.y - handleIn / 2}
            width={handleIn}
            height={handleIn}
            fill="#0b1220"
            stroke="#f8fafc"
            strokeWidth={0.6}
          />
        ))}
        {cursor ? (
          <g opacity={0.7}>
            <line x1={cursor.x - 14} x2={cursor.x + 14} y1={cursor.y} y2={cursor.y} stroke="#94a3b8" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
            <line x1={cursor.x} x2={cursor.x} y1={cursor.y - 14} y2={cursor.y + 14} stroke="#94a3b8" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
          </g>
        ) : null}
      </g>
      <g transform={`translate(${Math.max(80, frame.w - 52)} 64)`}>
        <circle r="26" fill="rgba(8,14,26,0.9)" stroke="rgba(125,211,199,0.45)" />
        <g transform={`rotate(${north})`}>
          <polygon points="0,-18 6,10 -6,10" fill="#fb7185" />
          <text y="22" textAnchor="middle" fill="#e8eef8" fontSize="9">
            N
          </text>
        </g>
      </g>
      <g transform={`translate(24 ${Math.max(48, frame.h - 40)})`}>
        <rect width={Math.max(72, scaleBar.widthPx + 24)} height="26" rx="8" fill="rgba(8,14,26,0.9)" />
        <line x1="12" y1="10" x2={12 + scaleBar.widthPx} y2="10" stroke="#7dd3c7" />
        <line x1="12" y1="6" x2="12" y2="14" stroke="#7dd3c7" />
        <line x1={12 + scaleBar.widthPx} y1="6" x2={12 + scaleBar.widthPx} y2="14" stroke="#7dd3c7" />
        <text x={12 + scaleBar.widthPx / 2} y="22" textAnchor="middle" fill="#c5d4e8" fontSize="10">
          {scaleBar.label}
        </text>
      </g>
    </svg>
    </div>
  );
}
