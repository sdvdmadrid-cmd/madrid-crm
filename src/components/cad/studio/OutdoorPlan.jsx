"use client";

import {
  buildingStats,
  buildingWalls,
  openingPlanParts,
  pointsBox,
} from "@/lib/cad-building";
import { bedPlantPoints, deckBoardLines, deckStairGeometry } from "@/lib/cad-outdoor";
import { formatLength } from "@/lib/cad-geometry";
import { buildingPatternDefs } from "./HouseSvg";

function poly(points = []) {
  if (!points.length) return "";
  return `M ${points.map((p) => `${p.x} ${p.y}`).join(" L ")} Z`;
}

function segs(lines = []) {
  return lines.map(([a, b]) => `M ${a.x} ${a.y} L ${b.x} ${b.y}`).join(" ");
}

export function BuildingPlan({ shape, selected, geometry, selectedOpeningId = "" }) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const k = unitSystem === "metric" ? 25.4 : 1;
  const stats = buildingStats(shape, k);
  const box = pointsBox(shape.points);
  const clipId = `bclip-${shape.id}`;
  const wallW = Number(shape.wallIn || 6) * k;
  const stroke = selected ? "#f8fafc" : shape.stroke || "#e2e8f0";
  const walls = buildingWalls(shape, k);
  const { ids: patIds, defs: patDefs } = buildingPatternDefs(shape, shape.id);
  const wallQuad = (wall) => [
    { x: wall.x1, y: wall.y1 },
    { x: wall.x2, y: wall.y2 },
    { x: wall.x2 - wall.nx * wallW, y: wall.y2 - wall.ny * wallW },
    { x: wall.x1 - wall.nx * wallW, y: wall.y1 - wall.ny * wallW },
  ];
  const areaLabel = unitSystem === "metric" ? `${(stats.areaSqFt * 0.092903).toFixed(1)} m²` : `${Math.round(stats.areaSqFt * 10) / 10} sq ft`;
  return (
    <g data-testid={`cad-building-${shape.id}`} data-building="true">
      <defs>
        <clipPath id={clipId}>
          <path d={poly(shape.points)} />
        </clipPath>
        {patDefs}
      </defs>
      <path d={poly(shape.points)} fill="rgba(148,163,184,0.14)" stroke="none" />
      <path d={poly(shape.points)} fill={`url(#${patIds.roof})`} fillOpacity={0.4} stroke="none" data-testid={`cad-building-roof-fill-${shape.id}`} />
      {walls.map((wall) => (
        <path key={wall.id} d={poly(wallQuad(wall))} fill={`url(#${patIds.walls[wall.index]})`} stroke="rgba(15,23,42,0.55)" strokeWidth={0.5} vectorEffect="non-scaling-stroke" data-testid={`cad-wall-band-${shape.id}-${wall.index}`} />
      ))}
      <path d={poly(shape.points)} fill="none" stroke={stroke} strokeWidth={selected ? 1.8 : 1.2} vectorEffect="non-scaling-stroke" strokeLinejoin="miter" />
      {(shape.openings || []).map((opening) => {
        const parts = openingPlanParts(shape, opening, k);
        if (!parts) return null;
        const active = opening.id === selectedOpeningId;
        const color = active ? "#fbbf24" : opening.kind === "window" ? "#7dd3fc" : "#fde68a";
        return (
          <g key={opening.id} data-testid={`cad-opening-${opening.id}`} data-opening-kind={opening.kind}>
            <path d={poly(parts.gap)} fill="#0e1116" stroke={color} strokeWidth={active ? 1.6 : 0.9} vectorEffect="non-scaling-stroke" />
            {parts.bay ? (
              <path d={`M ${parts.bay.map((p) => `${p.x} ${p.y}`).join(" L ")}`} stroke={color} strokeWidth={1} fill="rgba(125,211,252,0.18)" vectorEffect="non-scaling-stroke" />
            ) : null}
            {parts.leaves.length ? (
              <path d={segs(parts.leaves)} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />
            ) : null}
            {parts.swings.map((swing, i) => (
              <path
                key={`s${i}`}
                d={`M ${swing.from.x} ${swing.from.y} A ${swing.radius} ${swing.radius} 0 0 ${swing.sweep} ${swing.to.x} ${swing.to.y}`}
                stroke={color}
                strokeWidth={0.8}
                strokeDasharray="3 2"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {parts.arcs.map((arc, i) => (
              <path
                key={`a${i}`}
                d={`M ${arc.from.x} ${arc.from.y} A ${arc.radius} ${arc.radius} 0 0 ${arc.sweep} ${arc.to.x} ${arc.to.y}`}
                stroke={color}
                strokeWidth={0.9}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {parts.ticks.length ? (
              <path d={segs(parts.ticks)} stroke={color} strokeWidth={0.8} fill="none" vectorEffect="non-scaling-stroke" />
            ) : null}
          </g>
        );
      })}
      <text
        x={box.x + box.width / 2}
        y={box.y + box.height / 2 - 4}
        fill="#e8eef8"
        fontSize={9}
        fontWeight="700"
        textAnchor="middle"
        pointerEvents="none"
      >
        {shape.label}
      </text>
      <text x={box.x + box.width / 2} y={box.y + box.height / 2 + 8} fill="#a7b4c8" fontSize={7} textAnchor="middle" pointerEvents="none">
        {areaLabel} · {stats.stories} {stats.stories === 1 ? "piso" : "pisos"}
      </text>
      {selected
        ? walls.map((wall) => (
            <text
              key={wall.id}
              x={(wall.x1 + wall.x2) / 2 + wall.nx * 12 * k}
              y={(wall.y1 + wall.y2) / 2 + wall.ny * 12 * k + 2}
              fill="#fbbf24"
              fontSize={7}
              textAnchor="middle"
              pointerEvents="none"
            >
              {wall.index + 1}
            </text>
          ))
        : null}
    </g>
  );
}

export function DeckPlan({ shape, selected, geometry }) {
  const clipId = `dclip-${shape.id}`;
  const boards = deckBoardLines(shape, geometry);
  const stairs = deckStairGeometry(shape, geometry);
  const box = pointsBox(shape.points);
  const stroke = selected ? "#f8fafc" : shape.stroke || "#c48a54";
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  return (
    <g data-testid={`cad-deck-${shape.id}`} data-deck="true">
      <defs>
        <clipPath id={clipId}>
          <path d={poly(shape.points)} />
        </clipPath>
      </defs>
      <path d={poly(shape.points)} fill={shape.fill || "rgba(196,138,84,0.4)"} stroke={stroke} strokeWidth={selected ? 1.8 : 1.1} vectorEffect="non-scaling-stroke" />
      <path d={segs(boards)} stroke={shape.stroke || "#c48a54"} strokeWidth={0.45} opacity={0.7} clipPath={`url(#${clipId})`} vectorEffect="non-scaling-stroke" fill="none" />
      {stairs ? (
        <g data-testid={`cad-deck-stairs-${shape.id}`}>
          <path d={poly(stairs.rect)} fill="rgba(196,138,84,0.22)" stroke={stroke} strokeWidth={0.9} vectorEffect="non-scaling-stroke" />
          <path d={segs(stairs.lines)} stroke={stroke} strokeWidth={0.7} vectorEffect="non-scaling-stroke" fill="none" />
        </g>
      ) : null}
      <text x={box.x + box.width / 2} y={box.y + box.height / 2 - 2} fill="#fff7ed" fontSize={7.5} fontWeight="700" textAnchor="middle" pointerEvents="none">
        {shape.label || "Deck"} · {Math.round(Number(shape.deckHeightIn || 0))} in
      </text>
      <text x={box.x + box.width / 2} y={box.y + box.height / 2 + 8} fill="#fde7c9" fontSize={6.5} textAnchor="middle" pointerEvents="none">
        {formatLength(box.width, unitSystem)} × {formatLength(box.height, unitSystem)}
      </text>
    </g>
  );
}

export function BedPlan({ shape, selected, geometry }) {
  const plants = bedPlantPoints(shape, geometry, 220);
  const k = geometry?.unitSystem === "metric" ? 25.4 : 1;
  const r = Math.max(3 * k, Number(shape.plantSpacingIn || 24) * k * 0.28);
  const box = pointsBox(shape.points);
  const stroke = selected ? "#f8fafc" : shape.stroke || "#65a30d";
  return (
    <g data-testid={`cad-bed-${shape.id}`} data-bed="true">
      <path
        d={poly(shape.points)}
        fill={shape.fill || "rgba(120,72,30,0.38)"}
        stroke={stroke}
        strokeWidth={selected ? 1.8 : 1.2}
        strokeDasharray={shape.edging === false ? "4 3" : undefined}
        vectorEffect="non-scaling-stroke"
      />
      {plants.map((p, i) => (
        <g key={i} pointerEvents="none">
          <circle cx={p.x} cy={p.y} r={r} fill="rgba(74,222,128,0.28)" stroke="#4ade80" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
          <circle cx={p.x} cy={p.y} r={Math.max(1, r * 0.25)} fill="#4ade80" />
        </g>
      ))}
      <text x={box.x + box.width / 2} y={box.y + box.height / 2 + 2} fill="#f0fdf4" fontSize={7.5} fontWeight="700" textAnchor="middle" pointerEvents="none" stroke="rgba(0,0,0,0.45)" strokeWidth={2} paintOrder="stroke">
        {shape.label || "Jardín"}
      </text>
    </g>
  );
}
