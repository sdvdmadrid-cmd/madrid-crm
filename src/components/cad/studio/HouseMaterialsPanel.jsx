"use client";

import { useId, useMemo, useState } from "react";
import { buildingWalls, wallCompass, wallSiding } from "@/lib/cad-building";
import { elevationWallOptions, frontWallIndex } from "@/lib/cad-house-elevation";
import { houseSummary } from "@/lib/cad-house-takeoff";
import {
  DEFAULT_STYLE_BY_KIND,
  DOOR_COLORS,
  OPENING_STYLES,
  PAINT_COLORS,
  PITCH_OPTIONS,
  ROOF_MATERIALS,
  ROOF_SHAPES,
  SIDING_TYPES,
  WINDOW_COLORS,
  WINDOW_GRIDS,
  colorName,
  normalizeHex,
  roofMaterial,
  roofPalette,
  sidingPalette,
  sidingType,
} from "@/lib/cad-house-materials";
import { ElevationSvg, PatternDef, patternDomId } from "./HouseSvg";
import styles from "./studio.module.css";

export function ColorSwatches({ colors, value, onPick, scope, allowCustom = true }) {
  const current = normalizeHex(value);
  const isCustom = current && !colors.some((item) => item.hex === current);
  return (
    <div>
      <div className={styles.matSwatches} role="group" aria-label="Colores">
        {colors.map((item) => (
          <button
            key={item.id}
            type="button"
            className={styles.matSwatch}
            style={{ background: item.hex }}
            title={item.label}
            aria-label={item.label}
            data-active={item.hex === current}
            data-testid={`cad-swatch-${scope}-${item.id}`}
            onClick={() => onPick(item.hex)}
          />
        ))}
      </div>
      {allowCustom ? (
        <label className={styles.field} style={{ marginTop: 6 }}>
          <span>{isCustom ? "Personalizado" : "Otro color"}</span>
          <input
            type="color"
            value={current || "#888888"}
            aria-label="Color personalizado"
            data-testid={`cad-color-custom-${scope}`}
            onChange={(event) => onPick(event.target.value)}
            style={{ width: 44, height: 26, padding: 0, border: "1px solid var(--line-2)", borderRadius: 6, background: "none" }}
          />
        </label>
      ) : null}
    </div>
  );
}

function TypeTile({ id, patternId, color, label, active, onClick, testId }) {
  const uid = useId().replace(/[^a-z0-9]/gi, "");
  const patId = `tile-${uid}`;
  return (
    <button type="button" className={styles.matType} data-active={active} onClick={onClick} data-testid={testId} title={label}>
      <svg viewBox="0 0 36 20" aria-hidden="true">
        <defs>
          <PatternDef id={patId} patternId={patternId} color={color} />
        </defs>
        <rect width="36" height="20" fill={`url(#${patId})`} />
      </svg>
      <span>{label}</span>
    </button>
  );
}

/** Siding picker: target (all walls / one wall), type tiles and colors. */
export function SidingPicker({ building, h, northDeg = 0, k = 1 }) {
  const walls = useMemo(() => buildingWalls(building, k), [building, k]);
  const [target, setTarget] = useState("all");
  const wallIndex = target === "all" ? null : Number(target);
  const finish = wallIndex == null ? building.siding : wallSiding(building, wallIndex);
  const spec = sidingType(finish.type);
  const apply = (next) => {
    if (wallIndex == null) h.updateBuilding({ siding: next, wallFinish: {} });
    else h.updateBuilding({ wallFinish: { ...(building.wallFinish || {}), [wallIndex]: next } });
  };
  const resetWall = () => {
    if (wallIndex == null) return;
    const next = { ...(building.wallFinish || {}) };
    delete next[wallIndex];
    h.updateBuilding({ wallFinish: next });
  };
  const overridden = wallIndex != null && building.wallFinish?.[wallIndex];
  return (
    <div className={styles.section} data-testid="cad-siding-picker">
      <div className={styles.sectionTitle}>Siding (paredes)</div>
      <label className={styles.field}>
        <span>Aplicar a</span>
        <select className={styles.select} value={target} data-testid="cad-siding-target" onChange={(e) => setTarget(e.target.value)}>
          <option value="all">Todas las paredes</option>
          {walls.map((wall) => (
            <option key={wall.index} value={wall.index}>
              Pared {wall.index + 1} · {wallCompass(wall, northDeg)}
              {building.wallFinish?.[wall.index] ? " ●" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.matTypes}>
        {SIDING_TYPES.map((item) => {
          const palette = sidingPalette(item.id);
          const color = item.id === finish.type ? finish.color : palette[0].hex;
          return (
            <TypeTile
              key={item.id}
              id={item.id}
              patternId={item.pattern}
              color={color}
              label={item.label}
              active={item.id === finish.type}
              testId={`cad-siding-type-${item.id}`}
              onClick={() => apply({ type: item.id, color: sidingPalette(item.id).some((c) => c.hex === finish.color) ? finish.color : palette[0].hex })}
            />
          );
        })}
      </div>
      <ColorSwatches colors={sidingPalette(spec.id)} value={finish.color} scope="siding" onPick={(hex) => apply({ type: spec.id, color: hex })} />
      <p className={styles.hint} data-testid="cad-siding-current">
        {spec.label} · {colorName(finish.color)} ({finish.color})
        {overridden ? " · pared con acabado propio" : ""}
      </p>
      {overridden ? (
        <button type="button" className={styles.btn} onClick={resetWall} data-testid="cad-siding-reset-wall">
          Quitar acabado propio de la pared {wallIndex + 1}
        </button>
      ) : null}
    </div>
  );
}

export function RoofPicker({ building, h }) {
  const mat = roofMaterial(building.roofMaterial);
  const shape = ROOF_SHAPES.find((item) => item.id === building.roofType) || ROOF_SHAPES[0];
  return (
    <div className={styles.section} data-testid="cad-roof-picker">
      <div className={styles.sectionTitle}>Techo</div>
      <label className={styles.field}>
        <span>Forma</span>
        <select className={styles.select} value={building.roofType} data-testid="cad-building-roof" onChange={(e) => h.updateBuilding({ roofType: e.target.value, roofPitch: undefined })}>
          {ROOF_SHAPES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <div className={styles.matTypes}>
        {ROOF_MATERIALS.map((item) => {
          const palette = roofPalette(item.id);
          return (
            <TypeTile
              key={item.id}
              id={item.id}
              patternId={item.pattern}
              color={item.id === mat.id ? building.roofColor : palette[0].hex}
              label={item.label}
              active={item.id === mat.id}
              testId={`cad-roof-material-${item.id}`}
              onClick={() => h.updateBuilding({ roofMaterial: item.id, roofColor: palette.some((c) => c.hex === building.roofColor) ? building.roofColor : item.defaultColor })}
            />
          );
        })}
      </div>
      <ColorSwatches colors={roofPalette(mat.id)} value={building.roofColor} scope="roof" onPick={(hex) => h.updateBuilding({ roofColor: hex })} />
      {shape.id !== "flat" ? (
        <label className={styles.field}>
          <span>Pendiente</span>
          <select className={styles.select} value={Math.round(building.roofPitch)} data-testid="cad-roof-pitch" onChange={(e) => h.updateBuilding({ roofPitch: Number(e.target.value) })}>
            {PITCH_OPTIONS.map((p) => (
              <option key={p} value={p}>{p}/12</option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={styles.field}>
        <span>Alero (overhang)</span>
        <span className={styles.dimInputs}>
          <input
            className={`${styles.input} ${styles.inputSm}`}
            type="number"
            min="0"
            max="48"
            step="2"
            value={building.roofOverhangIn}
            data-testid="cad-roof-overhang"
            onChange={(e) => e.target.value !== "" && h.updateBuilding({ roofOverhangIn: Number(e.target.value) })}
          />
          in
        </span>
      </label>
      <p className={styles.hint} data-testid="cad-roof-current">
        {mat.label} · {colorName(building.roofColor)} · {shape.label}
        {shape.id !== "flat" ? ` ${Math.round(building.roofPitch)}/12` : ""}
      </p>
    </div>
  );
}

export function TrimPicker({ building, h }) {
  const trim = building.trim || { color: "#f4f1ea", widthIn: 4, fasciaIn: 8, soffitColor: "#f7f5f0" };
  const apply = (patch) => h.updateBuilding({ trim: { ...trim, ...patch } });
  return (
    <div className={styles.section} data-testid="cad-trim-picker">
      <div className={styles.sectionTitle}>Trim: esquineros, marcos, fascia y soffit</div>
      <ColorSwatches colors={PAINT_COLORS} value={trim.color} scope="trim" onPick={(hex) => apply({ color: hex })} />
      <label className={styles.field}>
        <span>Ancho del marco y esquinero</span>
        <span className={styles.dimInputs}>
          <input
            className={`${styles.input} ${styles.inputSm}`}
            type="number"
            min="2"
            max="12"
            step="0.5"
            value={trim.widthIn}
            data-testid="cad-trim-width"
            onChange={(event) => event.target.value !== "" && apply({ widthIn: Number(event.target.value) })}
          />
          in
        </span>
      </label>
      <label className={styles.field}>
        <span>Alto de la fascia</span>
        <span className={styles.dimInputs}>
          <input
            className={`${styles.input} ${styles.inputSm}`}
            type="number"
            min="4"
            max="16"
            step="1"
            value={trim.fasciaIn}
            data-testid="cad-trim-fascia"
            onChange={(event) => event.target.value !== "" && apply({ fasciaIn: Number(event.target.value) })}
          />
          in
        </span>
      </label>
      <p className={styles.hint}>Color del soffit</p>
      <ColorSwatches colors={PAINT_COLORS} value={trim.soffitColor} scope="soffit" onPick={(hex) => apply({ soffitColor: hex })} />
    </div>
  );
}

/** Style / color / grid editor for the selected door or window. */
export function OpeningLookEditor({ opening, h }) {
  const isWindow = opening.kind === "window";
  const doorLike = Object.entries(OPENING_STYLES).filter(([, spec]) => spec.kind !== "window");
  const windowLike = Object.entries(OPENING_STYLES).filter(([, spec]) => spec.kind === "window");
  const list = isWindow ? windowLike : doorLike;
  const palette = isWindow ? WINDOW_COLORS : DOOR_COLORS;
  const setStyle = (id) => {
    const spec = OPENING_STYLES[id];
    if (!spec) return;
    h.updateOpening(opening.id, {
      style: id,
      kind: spec.kind,
      label: spec.label,
      widthIn: spec.widthIn,
      heightIn: spec.heightIn,
      sillIn: spec.sillIn,
    });
  };
  return (
    <div className={styles.section} data-testid="cad-opening-look">
      <div className={styles.sectionTitle}>{isWindow ? "Estilo de ventana" : "Estilo de puerta"}</div>
      <label className={styles.field}>
        <span>Estilo</span>
        <select className={styles.select} value={opening.style} data-testid="cad-opening-style" onChange={(e) => setStyle(e.target.value)}>
          {list.map(([id, spec]) => (
            <option key={id} value={id}>{spec.label} ({Math.round(spec.widthIn)}×{spec.heightIn} in)</option>
          ))}
        </select>
      </label>
      {isWindow ? (
        <label className={styles.field}>
          <span>Retícula</span>
          <select className={styles.select} value={opening.grid || "none"} data-testid="cad-opening-grid" onChange={(e) => h.updateOpening(opening.id, { grid: e.target.value })}>
            {WINDOW_GRIDS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>
      ) : null}
      <ColorSwatches colors={palette} value={opening.color} scope={isWindow ? "window" : "door"} onPick={(hex) => h.updateOpening(opening.id, { color: hex })} />
      <p className={styles.hint}>
        {colorName(opening.color)} · el tamaño del estilo se aplica al cambiarlo; ajústalo abajo si hace falta.
      </p>
    </div>
  );
}

/** Bulk "all doors / all windows" color + style, for when no single opening is selected. */
export function OpeningBulk({ building, h }) {
  const doors = (building.openings || []).filter((o) => o.kind !== "window");
  const windows = (building.openings || []).filter((o) => o.kind === "window");
  const apply = (group, patch) => {
    h.updateBuilding({
      openings: (building.openings || []).map((o) => ((group === "window") === (o.kind === "window") ? { ...o, ...patch } : o)),
    });
  };
  if (!doors.length && !windows.length) return null;
  return (
    <div className={styles.section} data-testid="cad-opening-bulk">
      <div className={styles.sectionTitle}>Todas las puertas y ventanas</div>
      {doors.length ? (
        <>
          <p className={styles.hint}>Color de las {doors.length} puerta(s)</p>
          <ColorSwatches colors={DOOR_COLORS} value={doors[0].color} scope="alldoors" allowCustom={false} onPick={(hex) => apply("door", { color: hex })} />
        </>
      ) : null}
      {windows.length ? (
        <>
          <p className={styles.hint}>Color de marco de las {windows.length} ventana(s)</p>
          <ColorSwatches colors={WINDOW_COLORS} value={windows[0].color} scope="allwindows" allowCustom={false} onPick={(hex) => apply("window", { color: hex })} />
        </>
      ) : null}
    </div>
  );
}

export function ElevationPanel({ building, geometry, k = 1 }) {
  const northDeg = geometry?.northDeg || 0;
  const options = useMemo(() => elevationWallOptions(building, northDeg, k), [building, northDeg, k]);
  const [wall, setWall] = useState("front");
  const index = wall === "front" ? frontWallIndex(building) : Number(wall);
  return (
    <div className={styles.section} data-testid="cad-elevation-panel">
      <div className={styles.sectionTitle}>Vista frontal (elevación)</div>
      <label className={styles.field}>
        <span>Pared</span>
        <select className={styles.select} value={wall} data-testid="cad-elevation-wall" onChange={(e) => setWall(e.target.value)}>
          <option value="front">Frente (calle)</option>
          {options.map((item) => (
            <option key={item.index} value={item.index}>{item.label}</option>
          ))}
        </select>
      </label>
      <ElevationSvg building={building} wallIndex={index} k={k} scope={`el-${building.id}`} />
      <p className={styles.hint}>Ilustración genérica del acabado elegido; no es un plano constructivo.</p>
    </div>
  );
}

export function HouseSummary({ building, k = 1 }) {
  const summary = useMemo(() => houseSummary(building, k), [building, k]);
  return (
    <div className={styles.section} data-testid="cad-house-summary">
      <div className={styles.sectionTitle}>Cantidades del exterior</div>
      <div className={styles.matSummary}>
        {summary.siding.map((group) => (
          <div key={`${group.type}${group.color}`}>
            <span>Siding {group.label} · {group.colorLabel}</span>
            <strong data-testid="cad-sum-siding">{Math.round(group.withWasteSqFt)} sq ft</strong>
          </div>
        ))}
        <div>
          <span>Techo ({summary.roof.pitch ? `${summary.roof.pitch}/12` : "plano"} · +{summary.roof.wastePct}%)</span>
          <strong data-testid="cad-sum-roof">{summary.roof.squares.toFixed(2)} squares</strong>
        </div>
        {summary.openings.map((group) => (
          <div key={`${group.style}${group.widthIn}${group.heightIn}${group.kind}`}>
            <span>{group.label} {group.widthIn}×{group.heightIn}</span>
            <strong>{group.count}</strong>
          </div>
        ))}
      </div>
      <p className={styles.hint}>Siding = pared − aberturas + frontones, con merma por tipo.</p>
    </div>
  );
}

/** Everything about the exterior finish of one building (used in Propiedades and the Materiales tab). */
export function ExteriorPanel({ building, geometry, h, unitSystem, showElevation = true }) {
  const k = unitSystem === "metric" ? 25.4 : 1;
  const northDeg = geometry?.northDeg || 0;
  return (
    <div data-testid="cad-exterior-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <SidingPicker building={building} h={h} northDeg={northDeg} k={k} />
      <RoofPicker building={building} h={h} />
      <TrimPicker building={building} h={h} />
      <OpeningBulk building={building} h={h} />
      {showElevation ? <ElevationPanel building={building} geometry={geometry} k={k} /> : null}
      <HouseSummary building={building} k={k} />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={building.estimateHouse === true}
          data-testid="cad-estimate-house"
          onChange={(e) => h.updateBuilding({ estimateHouse: e.target.checked })}
        />
        Incluir siding, techo, puertas y ventanas en el estimado (solo cantidades)
      </label>
    </div>
  );
}

export { DEFAULT_STYLE_BY_KIND, patternDomId };
