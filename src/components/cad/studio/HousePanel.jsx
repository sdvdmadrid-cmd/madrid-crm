"use client";

import { useEffect, useMemo, useState } from "react";
import { formatLength } from "@/lib/cad-geometry";
import {
  BUILDING_TYPES,
  ROOF_TYPES,
  buildingStats,
  buildingWalls,
  findOpening,
  listBuildings,
  wallCompass,
} from "@/lib/cad-building";
import { listAllShapes } from "@/lib/cad-hardscape-design";
import { getCadProduct, CAD_PRODUCTS } from "@/lib/cad-product-library";
import { ExteriorPanel, OpeningLookEditor } from "./HouseMaterialsPanel";
import { OPENING_STYLES } from "@/lib/cad-house-materials";
import styles from "./studio.module.css";

const ftOf = (inches) => Math.round((Number(inches) / 12) * 100) / 100;

function FtIn({ label, ft, inch, onFt, onIn, testId }) {
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <span className={styles.dimInputs}>
        <input className={`${styles.input} ${styles.inputSm}`} type="number" aria-label={`${label} pies`} data-testid={`${testId}-ft`} value={ft} onChange={(e) => onFt(e.target.value)} />
        ft
        <input className={`${styles.input} ${styles.inputSm}`} type="number" step="0.25" aria-label={`${label} pulgadas`} data-testid={`${testId}-in`} value={inch} onChange={(e) => onIn(e.target.value)} />
        in
      </span>
    </div>
  );
}

function Num({ label, value, onChange, step = 1, min, testId, suffix }) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <span className={styles.dimInputs}>
        <input
          className={`${styles.input} ${styles.inputSm}`}
          type="number"
          step={step}
          min={min}
          value={value}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix || ""}
      </span>
    </label>
  );
}

function wallOptions(building, northDeg, k = 1) {
  return buildingWalls(building, k).map((wall) => ({
    value: wall.index,
    label: `Pared ${wall.index + 1} · ${wallCompass(wall, northDeg)} · ${formatLength(wall.lengthIn, k === 1 ? "imperial" : "metric")}`,
  }));
}

/** Empty-selection builder: exact rectangle by feet/inches (e.g. 40×28 ft). */
export function HouseBuilder({ onPlace, hasBuilding }) {
  const [form, setForm] = useState({
    wFt: 40,
    wIn: 0,
    dFt: 28,
    dIn: 0,
    type: "house",
    stories: 1,
    roof: "gable",
    backDoor: true,
  });
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  return (
    <form
      className={styles.section}
      data-testid="cad-house-builder"
      onSubmit={(event) => {
        event.preventDefault();
        onPlace({
          widthIn: Number(form.wFt) * 12 + Number(form.wIn || 0),
          depthIn: Number(form.dFt) * 12 + Number(form.dIn || 0),
          buildingType: form.type,
          stories: Number(form.stories),
          roofType: form.roof,
          backDoor: form.backDoor,
        });
      }}
    >
      <div className={styles.sectionTitle}>{hasBuilding ? "Agregar edificio" : "Diseñar casa / edificio"}</div>
      <p className={styles.hint}>Medida exacta de la huella. También puedes dibujarla con las herramientas «Casa» (L, entrantes) en la paleta.</p>
      <FtIn label="Ancho" ft={form.wFt} inch={form.wIn} onFt={(v) => set({ wFt: v })} onIn={(v) => set({ wIn: v })} testId="cad-house-w" />
      <FtIn label="Fondo" ft={form.dFt} inch={form.dIn} onFt={(v) => set({ dFt: v })} onIn={(v) => set({ dIn: v })} testId="cad-house-d" />
      <label className={styles.field}>
        <span>Tipo</span>
        <select className={styles.select} value={form.type} data-testid="cad-house-type" onChange={(e) => set({ type: e.target.value })}>
          {BUILDING_TYPES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Pisos</span>
        <select className={styles.select} value={form.stories} data-testid="cad-house-stories" onChange={(e) => set({ stories: e.target.value })}>
          <option value={1}>1 piso</option>
          <option value={2}>2 pisos</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Techo (3D)</span>
        <select className={styles.select} value={form.roof} data-testid="cad-house-roof" onChange={(e) => set({ roof: e.target.value })}>
          {ROOF_TYPES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={form.backDoor} onChange={(e) => set({ backDoor: e.target.checked })} data-testid="cad-house-backdoor" />
        Puerta trasera
      </label>
      <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-house-place">
        Colocar {BUILDING_TYPES.find((t) => t.id === form.type)?.label.toLowerCase()} {form.wFt}×{form.dFt} ft
      </button>
    </form>
  );
}

/** Attach new outdoor elements to a wall or door of the selected building. */
function AttachNew({ building, geometry, h }) {
  const northDeg = geometry?.northDeg || 0;
  const k = geometry?.unitSystem === "metric" ? 25.4 : 1;
  const walls = useMemo(() => wallOptions(building, northDeg, k), [building, northDeg, k]);
  const doors = (building.openings || []).filter((o) => o.kind !== "window");
  const [kind, setKind] = useState("deck");
  const [target, setTarget] = useState(doors[0] ? `door:${doors[0].id}` : `wall:${walls[2]?.value ?? 0}`);
  const [w, setW] = useState(16);
  const [d, setD] = useState(12);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    const defaults = { patio: [16, 14], deck: [16, 12], bed: [20, 6], walk: [4, 0] }[kind];
    if (defaults) {
      setW(defaults[0]);
      setD(defaults[1]);
    }
  }, [kind]);
  useEffect(() => {
    if (target.startsWith("door:") && !doors.some((o) => `door:${o.id}` === target)) {
      setTarget(doors[0] ? `door:${doors[0].id}` : `wall:${walls[0]?.value ?? 0}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [building.openings]);
  const submit = (event) => {
    event.preventDefault();
    const spec = { kind, buildingId: building.id };
    if (target.startsWith("door:")) spec.openingId = target.slice(5);
    else spec.wall = Number(target.slice(5));
    if (kind === "walk") {
      spec.widthFt = Number(w) || 4;
      spec.lengthFt = auto ? 0 : Number(d) || 20;
    } else {
      spec.widthFt = Number(w) || 12;
      spec.depthFt = Number(d) || 10;
    }
    h.addAttached(spec);
  };
  return (
    <form className={styles.section} onSubmit={submit} data-testid="cad-attach-form">
      <div className={styles.sectionTitle}>Diseño exterior pegado a la casa</div>
      <p className={styles.hint}>Los elementos quedan anclados a la pared o puerta: si mueves o cambias la casa, se reacomodan solos.</p>
      <label className={styles.field}>
        <span>Elemento</span>
        <select className={styles.select} value={kind} data-testid="cad-attach-kind" onChange={(e) => setKind(e.target.value)}>
          <option value="deck">Deck</option>
          <option value="patio">Patio con borde</option>
          <option value="walk">Camino (hasta la calle)</option>
          <option value="bed">Jardín / cama de plantas</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Anclar a</span>
        <select className={styles.select} value={target} data-testid="cad-attach-target" onChange={(e) => setTarget(e.target.value)}>
          {doors.map((o) => (
            <option key={o.id} value={`door:${o.id}`}>
              {o.label} · pared {o.wall + 1}
            </option>
          ))}
          {walls.map((wall) => (
            <option key={`w${wall.value}`} value={`wall:${wall.value}`}>
              {wall.label}
            </option>
          ))}
        </select>
      </label>
      <Num label={kind === "walk" ? "Ancho (ft)" : "A lo largo de la pared (ft)"} value={w} onChange={setW} step={0.5} min={1} testId="cad-attach-w" />
      {kind === "walk" ? (
        <>
          <label className={styles.check}>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Largo automático hasta la calle / lindero
          </label>
          {!auto ? <Num label="Largo (ft)" value={d} onChange={setD} step={1} min={3} testId="cad-attach-d" /> : null}
        </>
      ) : (
        <Num label="Hacia afuera (ft)" value={d} onChange={setD} step={0.5} min={1} testId="cad-attach-d" />
      )}
      <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-attach-add">
        Agregar {kind === "deck" ? "deck" : kind === "patio" ? "patio" : kind === "walk" ? "camino" : "jardín"}
      </button>
    </form>
  );
}

export function BuildingInspector({ building, geometry, selectedOpeningId, h, unitSystem }) {
  const k = unitSystem === "metric" ? 25.4 : 1;
  const stats = buildingStats(building, k);
  const northDeg = geometry?.northDeg || 0;
  const walls = useMemo(() => wallOptions(building, northDeg, k), [building, northDeg, k]);
  const opening = findOpening(building, selectedOpeningId);
  const [name, setName] = useState(building.label || "");
  const [newKind, setNewKind] = useState("entry-panel");
  const [newWall, setNewWall] = useState(2);
  useEffect(() => setName(building.label || ""), [building.id, building.label]);
  const attached = listAllShapes(geometry).filter((s) => s.attach?.buildingId === building.id);
  const attachedLabels = [...new Set(attached.map((s) => s.label || s.kind || s.type))];
  return (
    <>
      <div className={styles.section} data-testid="cad-building-panel">
        <div className={styles.sectionTitle}>Casa / edificio</div>
        <div className={styles.statBig}>
          <div className={styles.label}>Huella</div>
          <div className={styles.value} data-testid="cad-building-area">
            {unitSystem === "metric" ? `${(stats.areaSqFt * 0.092903).toFixed(1)} m²` : `${Math.round(stats.areaSqFt * 10) / 10} sq ft`}
          </div>
        </div>
        <div className={styles.stat}>
          <span>Perímetro</span>
          <strong data-testid="cad-building-perimeter">{Math.round(stats.perimeterLf * 10) / 10} lf</strong>
        </div>
        <div className={styles.stat}>
          <span>Altura total</span>
          <strong>
            {ftOf(stats.heightIn)} ft · {stats.stories} {stats.stories === 1 ? "piso" : "pisos"}
          </strong>
        </div>
        <label className={styles.field}>
          <span>Nombre</span>
          <input
            className={styles.input}
            value={name}
            data-testid="cad-building-name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== building.label && h.updateBuilding({ label: name.trim() })}
            onKeyDown={(e) => e.key === "Enter" && h.updateBuilding({ label: name.trim() || building.label })}
          />
        </label>
        <label className={styles.field}>
          <span>Tipo</span>
          <select className={styles.select} value={building.buildingType} data-testid="cad-building-type" onChange={(e) => h.updateBuilding({ buildingType: e.target.value })}>
            {BUILDING_TYPES.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Pisos</span>
          <select className={styles.select} value={building.stories} data-testid="cad-building-stories" onChange={(e) => h.updateBuilding({ stories: Number(e.target.value) })}>
            <option value={1}>1 piso</option>
            <option value={2}>2 pisos</option>
            <option value={3}>3 pisos</option>
          </select>
        </label>
        <Num label="Altura de pared por piso" value={ftOf(building.wallHeightIn)} step={0.5} suffix="ft" testId="cad-building-wallh" onChange={(v) => Number(v) > 0 && h.updateBuilding({ wallHeightIn: Number(v) * 12 })} />
        <Num label="Espesor de pared" value={building.wallIn} step={0.5} suffix="in" testId="cad-building-wallt" onChange={(v) => Number(v) > 0 && h.updateBuilding({ wallIn: Number(v) })} />
        {attachedLabels.length ? (
          <p className={styles.hint} data-testid="cad-building-attached">
            Anclado a esta casa: {attachedLabels.join(", ")}.
          </p>
        ) : null}
      </div>

      <div className={styles.section} data-testid="cad-openings-panel">
        <div className={styles.sectionTitle}>Puertas y ventanas</div>
        <div className={styles.row}>
          <select className={styles.select} value={newKind} data-testid="cad-opening-kind" onChange={(e) => setNewKind(e.target.value)}>
            <optgroup label="Puertas">
              {Object.entries(OPENING_STYLES).filter(([, spec]) => spec.kind === "door" || spec.kind === "slider").map(([id, spec]) => (
                <option key={id} value={id}>{spec.label}</option>
              ))}
            </optgroup>
            <optgroup label="Garaje">
              {Object.entries(OPENING_STYLES).filter(([, spec]) => spec.kind === "garage").map(([id, spec]) => (
                <option key={id} value={id}>{spec.label}</option>
              ))}
            </optgroup>
            <optgroup label="Ventanas">
              {Object.entries(OPENING_STYLES).filter(([, spec]) => spec.kind === "window").map(([id, spec]) => (
                <option key={id} value={id}>{spec.label}</option>
              ))}
            </optgroup>
          </select>
          <select className={styles.select} value={newWall} data-testid="cad-opening-wall" onChange={(e) => setNewWall(Number(e.target.value))}>
            {walls.map((wall) => (
              <option key={wall.value} value={wall.value}>{wall.label}</option>
            ))}
          </select>
        </div>
        <button type="button" className={styles.btn} data-testid="cad-opening-add" onClick={() => h.addOpening({ style: newKind, wall: newWall })}>
          + Agregar al centro de la pared
        </button>
        {(building.openings || []).map((item) => (
          <button
            key={item.id}
            type="button"
            className={styles.btn}
            data-active={item.id === selectedOpeningId}
            data-testid={`cad-opening-row-${item.id}`}
            onClick={() => h.selectOpening(item.id === selectedOpeningId ? "" : item.id)}
          >
            {item.label} · pared {item.wall + 1} · {formatLength(item.offsetIn, unitSystem)}
          </button>
        ))}
        {!(building.openings || []).length ? <p className={styles.hint}>Aún no hay aberturas. Usa las herramientas Puerta (O) / Ventana (I) y haz clic sobre una pared.</p> : null}
        {opening ? <OpeningEditor key={`${opening.id}-${opening.wall}-${Math.round(opening.offsetIn)}-${Math.round(opening.widthIn)}`} building={building} opening={opening} h={h} unitSystem={unitSystem} walls={walls} /> : null}
      </div>

      <div className={styles.section} data-testid="cad-house-materials">
        <div className={styles.sectionTitle}>Acabados exteriores</div>
        <ExteriorPanel building={building} geometry={geometry} h={h} unitSystem={unitSystem} />
      </div>

      <AttachNew building={building} geometry={geometry} h={h} />
    </>
  );
}

function OpeningEditor({ opening, h, unitSystem, walls }) {
  const k = unitSystem === "metric" ? 25.4 : 1;
  const [f, setF] = useState({
    off: Math.round((opening.offsetIn / k / 12) * 100) / 100,
    width: Math.round(opening.widthIn / k),
    sill: opening.sillIn,
    height: opening.heightIn,
  });
  const push = (patch) => h.updateOpening(opening.id, patch);
  return (
    <div className={styles.section} data-testid="cad-opening-editor">
      <div className={styles.sectionTitle}>{opening.label}</div>
      <OpeningLookEditor opening={opening} h={h} />
      <label className={styles.field}>
        <span>Pared</span>
        <select className={styles.select} value={opening.wall} data-testid="cad-opening-edit-wall" onChange={(e) => push({ wall: Number(e.target.value) })}>
          {walls.map((wall) => (
            <option key={wall.value} value={wall.value}>{wall.label}</option>
          ))}
        </select>
      </label>
      <Num label="Posición (centro)" value={f.off} step={0.25} suffix="ft" testId="cad-opening-offset" onChange={(v) => setF({ ...f, off: v })} />
      <Num label="Ancho" value={f.width} step={1} suffix="in" testId="cad-opening-width" onChange={(v) => setF({ ...f, width: v })} />
      <Num label="Antepecho (sill)" value={f.sill} step={1} suffix="in" testId="cad-opening-sill" onChange={(v) => setF({ ...f, sill: v })} />
      <Num label="Alto" value={f.height} step={1} suffix="in" testId="cad-opening-height" onChange={(v) => setF({ ...f, height: v })} />
      {opening.kind === "door" ? (
        <label className={styles.field}>
          <span>Abre hacia</span>
          <select className={styles.select} value={opening.swing} onChange={(e) => push({ swing: e.target.value })}>
            <option value="in">Adentro</option>
            <option value="out">Afuera</option>
          </select>
        </label>
      ) : null}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.btn}
          data-variant="primary"
          data-testid="cad-opening-apply"
          onClick={() => push({ offsetIn: Number(f.off) * 12 * k, widthIn: Number(f.width) * k, sillIn: Number(f.sill), heightIn: Number(f.height) })}
        >
          Aplicar
        </button>
        <button type="button" className={styles.btn} data-variant="danger" data-testid="cad-opening-delete" onClick={() => h.removeOpening(opening.id)}>
          Quitar
        </button>
      </div>
    </div>
  );
}

/** Deck (wood/composite on posts) inspector. */
export function DeckInspector({ deck, geometry, h, unitSystem }) {
  const deckProducts = CAD_PRODUCTS.filter((p) => p.category === "decks" && !p.brand).slice(0, 8);
  const attached = Boolean(deck.attach);
  return (
    <div className={styles.section} data-testid="cad-deck-panel">
      <div className={styles.sectionTitle}>Deck</div>
      <label className={styles.field}>
        <span>Material</span>
        <select className={styles.select} value={deck.productId || ""} data-testid="cad-deck-product" onChange={(e) => h.updateOutdoor({ productId: e.target.value })}>
          {deckProducts.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <Num label="Altura sobre el suelo" value={deck.deckHeightIn} step={1} suffix="in" testId="cad-deck-height" onChange={(v) => v !== "" && h.updateOutdoor({ deckHeightIn: Number(v) })} />
      <label className={styles.field}>
        <span>Dirección de tablas</span>
        <select className={styles.select} value={deck.boardDir} data-testid="cad-deck-boarddir" onChange={(e) => h.updateOutdoor({ boardDir: e.target.value })}>
          <option value="x">Horizontal (→)</option>
          <option value="y">Vertical (↓)</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Vigas cada</span>
        <select className={styles.select} value={deck.joistSpacingIn} data-testid="cad-deck-joist" onChange={(e) => h.updateOutdoor({ joistSpacingIn: Number(e.target.value) })}>
          <option value={12}>12 in</option>
          <option value={16}>16 in</option>
          <option value={24}>24 in</option>
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={deck.stairs?.enabled !== false} data-testid="cad-deck-stairs" onChange={(e) => h.updateOutdoor({ stairs: { ...deck.stairs, enabled: e.target.checked } })} />
        Escalones (7.5&quot; de contrahuella)
      </label>
      {deck.stairs?.enabled !== false ? (
        <Num label="Ancho de escalera" value={deck.stairs?.widthIn ?? 48} step={6} suffix="in" testId="cad-deck-stairw" onChange={(v) => v !== "" && h.updateOutdoor({ stairs: { ...deck.stairs, widthIn: Number(v) } })} />
      ) : null}
      <AttachControls shape={deck} geometry={geometry} h={h} attached={attached} unitSystem={unitSystem} />
      <p className={styles.hint}>
        Takeoff estimado: tablas + merma, vigas por separación, rim, ledger (si va pegado), postes cada 8 ft y zapatas. No es un cálculo estructural.
      </p>
    </div>
  );
}

export function BedInspector({ bed, geometry, h, unitSystem }) {
  const products = (cat) => CAD_PRODUCTS.filter((p) => p.category === cat && !p.brand);
  const mulch = products("mulch");
  const plants = [...products("shrubs"), ...products("perennials"), ...products("groundcover")];
  const edging = products("edging");
  return (
    <div className={styles.section} data-testid="cad-bed-panel">
      <div className={styles.sectionTitle}>Jardín / cama de plantas</div>
      <label className={styles.field}>
        <span>Mulch</span>
        <select className={styles.select} value={bed.mulchProductId || ""} data-testid="cad-bed-mulch" onChange={(e) => h.updateOutdoor({ mulchProductId: e.target.value })}>
          {mulch.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <Num label="Profundidad de mulch" value={bed.mulchDepthIn} step={0.5} suffix="in" testId="cad-bed-mulchdepth" onChange={(v) => v !== "" && h.updateOutdoor({ mulchDepthIn: Number(v) })} />
      <Num label="Tierra / topsoil" value={bed.soilDepthIn} step={0.5} suffix="in" testId="cad-bed-soildepth" onChange={(v) => v !== "" && h.updateOutdoor({ soilDepthIn: Number(v) })} />
      <label className={styles.field}>
        <span>Planta</span>
        <select className={styles.select} value={bed.plantProductId || ""} data-testid="cad-bed-plant" onChange={(e) => h.updateOutdoor({ plantProductId: e.target.value })}>
          {plants.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <Num label="Separación de plantas" value={bed.plantSpacingIn} step={2} suffix="in" testId="cad-bed-spacing" onChange={(v) => Number(v) >= 6 && h.updateOutdoor({ plantSpacingIn: Number(v) })} />
      <label className={styles.check}>
        <input type="checkbox" checked={bed.edging !== false} data-testid="cad-bed-edging" onChange={(e) => h.updateOutdoor({ edging: e.target.checked })} />
        Borde (edging)
      </label>
      {bed.edging !== false ? (
        <label className={styles.field}>
          <span>Tipo de borde</span>
          <select className={styles.select} value={bed.edgingProductId || ""} onChange={(e) => h.updateOutdoor({ edgingProductId: e.target.value })}>
            {edging.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      ) : null}
      <AttachControls shape={bed} geometry={geometry} h={h} attached={Boolean(bed.attach)} unitSystem={unitSystem} />
      <p className={styles.hint}>Plantas = área ÷ separación² (cuadrícula). Mulch/tierra: área × profundidad ÷ 324 yd³ + merma del producto.</p>
    </div>
  );
}

/** Attach / detach any outdoor element (deck, bed, patio, walk) to a wall or door. */
export function AttachControls({ shape, geometry, h, attached, unitSystem }) {
  const buildings = listBuildings(geometry);
  const k = unitSystem === "metric" ? 25.4 : 1;
  const [buildingId, setBuildingId] = useState(shape.attach?.buildingId || buildings[0]?.id || "");
  const building = buildings.find((b) => b.id === buildingId) || buildings[0];
  const [target, setTarget] = useState("");
  const options = useMemo(() => {
    if (!building) return [];
    const doors = (building.openings || []).filter((o) => o.kind !== "window");
    return [
      ...doors.map((o) => ({ value: `door:${o.id}`, label: `${o.label} · pared ${o.wall + 1}` })),
      ...wallOptions(building, geometry?.northDeg || 0, k).map((w) => ({ value: `wall:${w.value}`, label: w.label })),
    ];
  }, [building, geometry?.northDeg, k]);
  useEffect(() => {
    if (shape.attach) setTarget(shape.attach.openingId ? `door:${shape.attach.openingId}` : `wall:${shape.attach.wall}`);
    else if (options[0]) setTarget(options[0].value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.id, shape.attach?.openingId, shape.attach?.wall, options.length]);
  if (!buildings.length) return <p className={styles.hint}>Dibuja una casa para poder anclar este elemento a una pared o puerta.</p>;
  const linkedBuilding = shape.attach ? buildings.find((b) => b.id === shape.attach.buildingId) : null;
  return (
    <div className={styles.section} data-testid="cad-attach-controls">
      <div className={styles.sectionTitle}>Anclaje a la casa</div>
      {attached && linkedBuilding ? (
        <p className={styles.hint} data-testid="cad-attach-status">
          Pegado a {linkedBuilding.label}, pared {shape.attach.wall + 1}
          {shape.attach.openingId ? ` · centrado en la puerta` : ""}. Si la casa cambia, se reacomoda. Arrastrarlo lo desliza por la pared.
        </p>
      ) : (
        <p className={styles.hint}>Libre. Ánclalo para que siga a la casa.</p>
      )}
      {buildings.length > 1 ? (
        <select className={styles.select} value={building?.id || ""} onChange={(e) => setBuildingId(e.target.value)}>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>{b.label}</option>
          ))}
        </select>
      ) : null}
      <select className={styles.select} value={target} data-testid="cad-reattach-target" onChange={(e) => setTarget(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.btn}
          data-testid="cad-reattach"
          onClick={() =>
            h.attachTo(
              target.startsWith("door:")
                ? { buildingId: building.id, openingId: target.slice(5) }
                : { buildingId: building.id, wall: Number(target.slice(5)) },
            )
          }
        >
          {attached ? "Re-anclar" : "Anclar"}
        </button>
        {attached ? (
          <button type="button" className={styles.btn} data-testid="cad-detach" onClick={h.detach}>
            Soltar
          </button>
        ) : null}
      </div>
    </div>
  );
}

export { getCadProduct };
