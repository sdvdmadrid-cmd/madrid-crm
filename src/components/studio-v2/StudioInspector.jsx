"use client";
import { useMemo } from "react";
import { useStudioStore } from "@/lib/studio-v2/document/store";
import { computeBuildingMetrics, computeTakeoff, polygonAreaM2, polygonPerimeterM } from "@/lib/studio-v2/document/takeoff";
import { CUYD_PER_CUM, FEET_PER_METER, SQFT_PER_SQM, createStarterOpenings } from "@/lib/studio-v2/document/schema";
import { classLabel } from "@/lib/studio-v2/document/property-intelligence";
import { createEditableStarterHouse, streetViewImageUrl } from "@/lib/studio-v2/engine/GeoBridge";
import { isUnitPaverMaterial, patternForMaterial, resolvePaverPattern } from "@/lib/studio-v2/engine/HardscapeLayout";
import OpeningEditor from "./OpeningEditor";
import styles from "./studio-v2.module.css";

const WALL_MATS = [
  { id: "red-brick", label: "Ladrillo clásico" },
  { id: "lap-siding", label: "Siding / Madera" },
  { id: "stone-veneer", label: "Piedra fachada" },
  { id: "painted-trim", label: "Estuco / Pintura" },
];

const ROOF_MATS = [
  { id: "asphalt-shingle", label: "Teja / Shingle" },
  { id: "brushed-concrete", label: "Membrana / Plano" },
];

const HARDSCAPE_MATS = [
  { id: "paver-running-bond", label: "Adoquín trabado" },
  { id: "paver-herringbone", label: "Adoquín espiga" },
  { id: "paver-cobble", label: "Adoquín rústico" },
  { id: "paver-stone", label: "Losa piedra natural" },
  { id: "brushed-concrete", label: "Concreto cepillado" },
  { id: "asphalt-driveway", label: "Asfalto entrada" },
  { id: "wood-decking", label: "Madera deck" },
];

const PAVER_PATTERNS = [
  { id: "running-bond", label: "Trabado a soga" },
  { id: "herringbone", label: "Espiga 90°" },
  { id: "basket-weave", label: "Cestería" },
  { id: "stacked", label: "Junta corrida" },
  { id: "modular", label: "Modular" },
  { id: "cobble", label: "Adoquín irregular" },
  { id: "stone", label: "Losa de piedra" },
];

export default function StudioInspector({ onReloadAerial }) {
  const tab = useStudioStore((s) => s.inspectorTab);
  const setTab = useStudioStore((s) => s.setInspectorTab);
  const footprintSummary = useStudioStore((s) => s.footprintSummary);
  const doc = useStudioStore((s) => s.doc);
  const selection = useStudioStore((s) => s.selection);
  const setSelection = useStudioStore((s) => s.setSelection);
  const dispatch = useStudioStore((s) => s.dispatchCommand);
  const view = useStudioStore((s) => s.view);
  const setView = useStudioStore((s) => s.setView);
  const transformMode = useStudioStore((s) => s.transformMode);
  const setTransformMode = useStudioStore((s) => s.setTransformMode);
  const streetView = useStudioStore((s) => s.streetView);
  const setStreetView = useStudioStore((s) => s.setStreetView);
  const aerialMeta = useStudioStore((s) => s.aerialMeta);
  const googleConfigured = useStudioStore((s) => s.googleConfigured);
  const manifest = useStudioStore((s) => s.manifest);

  const takeoff = useMemo(() => computeTakeoff(doc), [doc]);

  const selBuilding =
    selection?.kind === "building"
      ? doc.buildings.find((b) => b.id === selection.id)
      : selection?.kind === "opening"
        ? doc.buildings.find((b) => b.id === selection.buildingId)
        : null;
  const selHardscape = selection?.kind === "hardscape" ? doc.hardscapes.find((h) => h.id === selection.id) : null;
  const selBed = selection?.kind === "bed" ? doc.beds.find((b) => b.id === selection.id) : null;
  const selPlant = selection?.kind === "plant" ? doc.plants.find((p) => p.id === selection.id) : null;

  return (
    <aside className={styles.inspector} data-testid="studio-inspector">
      <div className={styles.tabs}>
        <button type="button" className={`${styles.tabBtn} ${tab === "props" ? styles.tabBtnActive : ""}`} onClick={() => setTab("props")}>
          Editar
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "site" ? styles.tabBtnActive : ""}`} onClick={() => setTab("site")}>
          Sitio / Capas
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "takeoff" ? styles.tabBtnActive : ""}`} onClick={() => setTab("takeoff")}>
          Cantidades
        </button>
      </div>

      {tab === "props" ? (
        <>
          {selBuilding ? (
            <>
              <div className={styles.card}>
                <div className={styles.cardTitle}>
                  {selBuilding.name}
                  <span className={`${styles.pill} ${styles.pillWarn}`}>{selBuilding.provenance}</span>
                </div>
                <div className={styles.muted}>Fuente: {selBuilding.source}</div>

                {selBuilding.openings.length === 0 ? (
                  <div className={styles.listItem} style={{ background: "#1e293b", flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                    <span className={styles.muted}>
                      Volumen estimado sin fachada medida. Compara con Street View y agrega ventanas/materiales o aplica una fachada base editable.
                    </span>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnActive}`}
                      onClick={() =>
                        dispatch({
                          type: "UPDATE_BUILDING",
                          id: selBuilding.id,
                          patch: {
                            openings: createStarterOpenings(selBuilding.role),
                            porch: { enabled: selBuilding.role === "primary", wallIndex: 2, widthM: 2.2, depthM: 1.4, canopy: true, offsetRatio: 0.5 },
                            isMassingOnly: false,
                          },
                        })
                      }
                      data-testid="btn-apply-starter-facade"
                    >
                      Aplicar fachada base editable
                    </button>
                  </div>
                ) : null}

                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className={`${styles.btn} ${transformMode === "translate" ? styles.btnActive : ""}`}
                    onClick={() => setTransformMode("translate")}
                  >
                    Mover
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${transformMode === "rotate" ? styles.btnActive : ""}`}
                    onClick={() => setTransformMode("rotate")}
                  >
                    Rotar
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger}`}
                    style={{ marginLeft: "auto" }}
                    onClick={() => {
                      dispatch({ type: "DELETE_BUILDING", id: selBuilding.id });
                      setSelection(null);
                    }}
                  >
                    Eliminar
                  </button>
                </div>

                <div className={styles.row}>
                  <div className={styles.field}>
                    <label className={styles.label}>Ancho (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      className={styles.input}
                      value={Number(selBuilding.widthM.toFixed(2))}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { widthM: Number(e.target.value) } })}
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Fondo (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      className={styles.input}
                      value={Number(selBuilding.depthM.toFixed(2))}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { depthM: Number(e.target.value) } })}
                    />
                  </div>
                </div>

                <div className={styles.row}>
                  <div className={styles.field}>
                    <label className={styles.label}>Altura muro (m)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={2}
                      max={9}
                      className={styles.input}
                      value={Number(selBuilding.wallHeightM.toFixed(2))}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { wallHeightM: Number(e.target.value) } })}
                      data-testid="input-wall-height"
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Niveles</label>
                    <select
                      className={styles.select}
                      value={selBuilding.stories}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { stories: Number(e.target.value) } })}
                    >
                      <option value={1}>1 piso</option>
                      <option value={1.5}>1.5 pisos</option>
                      <option value={2}>2 pisos</option>
                    </select>
                  </div>
                </div>

                <div className={styles.row}>
                  <div className={styles.field}>
                    <label className={styles.label}>Techo</label>
                    <select
                      className={styles.select}
                      value={selBuilding.roof.type}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { roof: { type: e.target.value } } })}
                      data-testid="select-roof-type"
                    >
                      <option value="gable">Dos aguas (Gable)</option>
                      <option value="hip">Cuatro aguas (Hip)</option>
                      <option value="flat">Plano con pretil</option>
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Pendiente ({selBuilding.roof.pitch}/12)</label>
                    <input
                      type="range"
                      min={2}
                      max={12}
                      step={1}
                      value={selBuilding.roof.pitch}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { roof: { pitch: Number(e.target.value) } } })}
                    />
                  </div>
                </div>

                <div className={styles.row}>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={selBuilding.roof.gutters !== false}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { roof: { gutters: e.target.checked } } })}
                    />
                    Canaletas
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(selBuilding.porch?.enabled)}
                      onChange={(e) => dispatch({ type: "UPDATE_BUILDING", id: selBuilding.id, patch: { porch: { enabled: e.target.checked } } })}
                    />
                    Pórtico / escalones
                  </label>
                </div>
              </div>

              <div className={styles.card}>
                <div className={styles.cardTitle}>Materiales y colores PBR</div>
                <div className={styles.row}>
                  <div className={styles.field}>
                    <label className={styles.label}>Muros</label>
                    <select
                      className={styles.select}
                      value={selBuilding.materials.wall.id}
                      onChange={(e) =>
                        dispatch({
                          type: "UPDATE_BUILDING",
                          id: selBuilding.id,
                          patch: { materials: { wall: { ...selBuilding.materials.wall, id: e.target.value } } },
                        })
                      }
                    >
                      {WALL_MATS.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Tinte muros</label>
                    <input
                      type="color"
                      className={`${styles.input} ${styles.colorInput}`}
                      value={selBuilding.materials.wall.tint}
                      onChange={(e) =>
                        dispatch({
                          type: "UPDATE_BUILDING",
                          id: selBuilding.id,
                          patch: { materials: { wall: { ...selBuilding.materials.wall, tint: e.target.value } } },
                        })
                      }
                    />
                  </div>
                </div>
                <div className={styles.row}>
                  <div className={styles.field}>
                    <label className={styles.label}>Techo</label>
                    <select
                      className={styles.select}
                      value={selBuilding.materials.roof.id}
                      onChange={(e) =>
                        dispatch({
                          type: "UPDATE_BUILDING",
                          id: selBuilding.id,
                          patch: { materials: { roof: { ...selBuilding.materials.roof, id: e.target.value } } },
                        })
                      }
                    >
                      {ROOF_MATS.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Tinte techo</label>
                    <input
                      type="color"
                      className={`${styles.input} ${styles.colorInput}`}
                      value={selBuilding.materials.roof.tint}
                      onChange={(e) =>
                        dispatch({
                          type: "UPDATE_BUILDING",
                          id: selBuilding.id,
                          patch: { materials: { roof: { ...selBuilding.materials.roof, tint: e.target.value } } },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <OpeningEditor building={selBuilding} />

              {(() => {
                const m = computeBuildingMetrics(selBuilding);
                return (
                  <div className={styles.card}>
                    <div className={styles.cardTitle}>
                      Medidas del edificio <span className={styles.pill}>Informativo</span>
                    </div>
                    <div className={styles.muted}>
                      Huella: <b>{m.footprintSqFt.toFixed(0)} sq ft</b> · Perímetro: <b>{m.perimeterFt.toFixed(0)} ft</b>
                      <br />
                      Muro neto: <b>{m.netWallSqFt.toFixed(0)} sq ft</b> · Techo: <b>{m.roofSqFt.toFixed(0)} sq ft</b>
                      <br />
                      No se envía al estimado.
                    </div>
                  </div>
                );
              })()}
            </>
          ) : selHardscape ? (
            <div className={styles.card}>
              <div className={styles.cardTitle}>
                {selHardscape.name}
                <span className={styles.pill}>{selHardscape.kind}</span>
              </div>
              <div className={styles.muted}>
                Área: <b>{(polygonAreaM2(selHardscape.points) * SQFT_PER_SQM).toFixed(1)} sq ft</b> · Perímetro:{" "}
                <b>{(polygonPerimeterM(selHardscape.points) * FEET_PER_METER).toFixed(1)} ft</b>
                <br />
                Arrastra los puntos cian en 3D para cambiar la forma.
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Material / patrón</label>
                <select
                  className={styles.select}
                  value={selHardscape.materialId}
                  onChange={(e) => {
                    const materialId = e.target.value;
                    const patch = { materialId };
                    if (isUnitPaverMaterial(materialId)) patch.pattern = patternForMaterial(materialId);
                    dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch });
                  }}
                  data-testid="select-hardscape-mat"
                >
                  {HARDSCAPE_MATS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
              {isUnitPaverMaterial(selHardscape.materialId) ? (
                <div className={styles.field}>
                  <label className={styles.label}>Patrón de colocación</label>
                  <select
                    className={styles.select}
                    value={resolvePaverPattern(selHardscape)}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { pattern: e.target.value } })}
                    data-testid="select-hardscape-pattern"
                  >
                    {PAVER_PATTERNS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className={styles.row}>
                <div className={styles.field}>
                  <label className={styles.label}>Color / tinte</label>
                  <input
                    type="color"
                    className={`${styles.input} ${styles.colorInput}`}
                    value={selHardscape.tint}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { tint: e.target.value } })}
                  />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Rotación ({selHardscape.patternRotationDeg}°)</label>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    step={15}
                    value={selHardscape.patternRotationDeg}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { patternRotationDeg: Number(e.target.value) } })}
                  />
                </div>
              </div>
              <div className={styles.row}>
                <div className={styles.field}>
                  <label className={styles.label}>Escala patrón ({selHardscape.patternScale}×)</label>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    value={selHardscape.patternScale}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { patternScale: Number(e.target.value) } })}
                  />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selHardscape.border?.enabled)}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { border: { enabled: e.target.checked } } })}
                  />
                  Borde perimetral
                </label>
              </div>
              {selHardscape.border?.enabled ? (
                <div className={styles.field}>
                  <label className={styles.label}>Material del borde</label>
                  <select
                    className={styles.select}
                    value={selHardscape.border.materialId || "paver-cobble"}
                    onChange={(e) => dispatch({ type: "UPDATE_HARDSCAPE", id: selHardscape.id, patch: { border: { materialId: e.target.value } } })}
                  >
                    {HARDSCAPE_MATS.filter((m) => m.id.startsWith("paver-")).map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>
              ) : null}
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                onClick={() => {
                  dispatch({ type: "DELETE_HARDSCAPE", id: selHardscape.id });
                  setSelection(null);
                }}
              >
                Eliminar superficie
              </button>
            </div>
          ) : selBed ? (
            <div className={styles.card}>
              <div className={styles.cardTitle}>
                {selBed.name}
                <span className={styles.pill}>Jardinera</span>
              </div>
              <div className={styles.muted}>
                Área: <b>{(polygonAreaM2(selBed.points) * SQFT_PER_SQM).toFixed(1)} sq ft</b> · Volumen:{" "}
                <b>{(polygonAreaM2(selBed.points) * selBed.depthM * CUYD_PER_CUM).toFixed(2)} cu yd</b>
              </div>
              <div className={styles.row}>
                <div className={styles.field}>
                  <label className={styles.label}>Relleno</label>
                  <select
                    className={styles.select}
                    value={selBed.materialId}
                    onChange={(e) => dispatch({ type: "UPDATE_BED", id: selBed.id, patch: { materialId: e.target.value } })}
                  >
                    <option value="bark-mulch">Mulch corteza</option>
                    <option value="river-rock">Piedra de río</option>
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Profundidad ({Math.round(selBed.depthM * 39.37)} in)</label>
                  <input
                    type="range"
                    min={0.05}
                    max={0.2}
                    step={0.01}
                    value={selBed.depthM}
                    onChange={(e) => dispatch({ type: "UPDATE_BED", id: selBed.id, patch: { depthM: Number(e.target.value) } })}
                  />
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={Boolean(selBed.edging?.enabled)}
                  onChange={(e) => dispatch({ type: "UPDATE_BED", id: selBed.id, patch: { edging: { enabled: e.target.checked } } })}
                />
                Borde delimitador
              </label>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                onClick={() => {
                  dispatch({ type: "DELETE_BED", id: selBed.id });
                  setSelection(null);
                }}
              >
                Eliminar jardinera
              </button>
            </div>
          ) : selPlant ? (
            <div className={styles.card}>
              <div className={styles.cardTitle}>
                {selPlant.name}
                <span className={styles.pill}>{selPlant.kind === "tree" ? "Árbol" : "Arbusto"}</span>
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Altura ({(selPlant.targetHeightM * selPlant.scale * FEET_PER_METER).toFixed(1)} ft)</label>
                <input
                  type="range"
                  min={0.4}
                  max={2.4}
                  step={0.05}
                  value={selPlant.scale}
                  onChange={(e) => dispatch({ type: "UPDATE_PLANT", id: selPlant.id, patch: { scale: Number(e.target.value) } })}
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Especie</label>
                <select
                  className={styles.select}
                  value={selPlant.speciesId}
                  onChange={(e) => {
                    const info = manifest?.models?.find((m) => m.id === e.target.value);
                    dispatch({
                      type: "UPDATE_PLANT",
                      id: selPlant.id,
                      patch: { speciesId: e.target.value, name: info?.label || e.target.value, kind: info?.kind || "shrub", targetHeightM: info?.defaultHeightM || 1.1 },
                    });
                  }}
                >
                  {(manifest?.models || []).map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                onClick={() => {
                  dispatch({ type: "DELETE_PLANT", id: selPlant.id });
                  setSelection(null);
                }}
              >
                Eliminar planta
              </button>
            </div>
          ) : (
            <div className={styles.card}>
              <div className={styles.cardTitle}>Elementos del proyecto</div>
              <div className={styles.muted}>Haz clic en cualquier edificio, patio, jardinera o planta en el 3D para editarlo.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {doc.buildings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={styles.listItem}
                    style={{ cursor: "pointer", color: "#e6edf3" }}
                    onClick={() => setSelection({ kind: "building", id: b.id })}
                  >
                    <span>🏠 {b.name}</span>
                    <span className={styles.pill}>Editar</span>
                  </button>
                ))}
                {doc.hardscapes.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className={styles.listItem}
                    style={{ cursor: "pointer", color: "#e6edf3" }}
                    onClick={() => setSelection({ kind: "hardscape", id: h.id })}
                  >
                    <span>⬜ {h.name}</span>
                    <span className={styles.pill}>{(polygonAreaM2(h.points) * SQFT_PER_SQM).toFixed(0)} ft²</span>
                  </button>
                ))}
                {doc.beds.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={styles.listItem}
                    style={{ cursor: "pointer", color: "#e6edf3" }}
                    onClick={() => setSelection({ kind: "bed", id: b.id })}
                  >
                    <span>🌿 {b.name}</span>
                    <span className={styles.pill}>{(polygonAreaM2(b.points) * SQFT_PER_SQM).toFixed(0)} ft²</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={styles.btn}
                onClick={() =>
                  dispatch({
                    type: "ADD_BUILDING",
                    building: { name: "Cochera / Estructura", role: "garage", widthM: 5.5, depthM: 5.5, transform: { x: 10, z: 0, rotationRad: 0 } },
                  })
                }
              >
                + Agregar estructura / cochera
              </button>
            </div>
          )}
        </>
      ) : null}

      {tab === "site" ? (
        <>
          <div className={styles.card} data-testid="property-data-card">
            <div className={styles.cardTitle}>
              Datos reales de la propiedad
              <span className={styles.pill}>{doc.site.geocodeProvider || "—"}</span>
            </div>
            <div className={styles.muted} style={{ color: "#e2e8f0", fontWeight: 500 }}>
              {doc.site.address || "Sin dirección cargada"}
            </div>
            <div className={styles.listItem}>
              <span>Huella pública</span>
              <span className={`${styles.pill} ${doc.buildings.length ? "" : styles.pillWarn}`}>
                {footprintSummary?.status === "found"
                  ? footprintSummary.propertyMatch === false
                    ? `${footprintSummary.primarySqFt || "—"} ft² · sin coincidencia en el punto`
                    : `${footprintSummary.primarySqFt || "—"} ft² · ${footprintSummary.pointCount} vért.`
                  : doc.buildings.length
                    ? `${doc.buildings.length} estructura(s)`
                    : "No encontrada"}
              </span>
            </div>
            {footprintSummary?.status === "found" ? (
              <div className={styles.muted}>
                Fuente huella: <b>{footprintSummary.source}</b>
                {footprintSummary.heightFt ? ` · Altura: ${footprintSummary.heightFt} ft` : ""}
              </div>
            ) : null}
            {doc.propertyIntelligence ? (
              <div className={styles.muted} data-testid="property-intelligence">
                Clase: <b>{classLabel(doc.propertyIntelligence.primaryClass)}</b>
                {" · "}
                Reconstrucción: <b>{doc.propertyIntelligence.outcome}</b>
                <br />
                Visual: {doc.propertyIntelligence.confidence?.visualReconstruction?.level || "none"}
                {" · "}
                Medición: {doc.propertyIntelligence.confidence?.measurement?.level || "none"}
                {doc.propertyIntelligence.primary?.reason ? (
                  <>
                    <br />
                    {doc.propertyIntelligence.primary.reason}
                  </>
                ) : null}
                {Array.isArray(doc.propertyIntelligence.attempts) && doc.propertyIntelligence.attempts.length ? (
                  <>
                    <br />
                    Fuentes: {doc.propertyIntelligence.attempts.map((item) => `${item.source}:${item.outcome}`).join(" · ")}
                  </>
                ) : null}
                {Array.isArray(doc.propertyIntelligence.neighbors) && doc.propertyIntelligence.neighbors.length ? (
                  <>
                    <br />
                    Vecinos: {doc.propertyIntelligence.neighbors.length}
                  </>
                ) : null}
                {Array.isArray(doc.propertyIntelligence.enrichment) && doc.propertyIntelligence.enrichment.some((item) => item.conflict) ? (
                  <>
                    <br />
                    Conflicto de fuentes: {doc.propertyIntelligence.enrichment.filter((item) => item.conflict).map((item) => item.field).join(", ")}
                  </>
                ) : null}
              </div>
            ) : null}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
              <button
                type="button"
                className={`${styles.btn} ${view.aerialOpacity > 0.05 ? styles.btnActive : ""}`}
                onClick={() => setView({ aerialOpacity: view.aerialOpacity > 0.05 ? 0.0 : 0.82 })}
              >
                {view.aerialOpacity > 0.05 ? "Volver a césped 3D" : "Ver referencia aérea"}
              </button>
              {doc.buildings.length > 0 ? (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  onClick={() => setSelection({ kind: "building", id: doc.buildings[0].id })}
                >
                  Editar casa
                </button>
              ) : footprintSummary?.status === "found" ? null : (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  onClick={() => {
                    const b = createEditableStarterHouse({ withStarterFacade: false });
                    dispatch({ type: "ADD_BUILDING", building: b });
                    setSelection({ kind: "building", id: b.id });
                  }}
                  data-testid="btn-add-starter-house"
                >
                  + Colocar casa estimada
                </button>
              )}
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.cardTitle}>Capas espaciales y límites</div>
            <div className={styles.listItem}>
              <span>1. Límite del lote</span>
              <span className={`${styles.pill} ${styles.pillWarn}`}>{doc.parcelBoundary ? "Cargado" : "No disponible"}</span>
            </div>
            <div className={styles.listItem}>
              <span>2. Huellas de edificios</span>
              <input type="checkbox" checked={view.showFootprints} onChange={(e) => setView({ showFootprints: e.target.checked })} />
            </div>
            <div className={styles.listItem}>
              <span>3. Cobertura aérea</span>
              <span className={styles.pill}>
                {aerialMeta?.widthM ? `${aerialMeta.widthM.toFixed(0)}×${aerialMeta.heightM.toFixed(0)} m` : "—"}
              </span>
            </div>
            <div className={styles.listItem}>
              <span>4. Área de trabajo (no es límite legal)</span>
              <input type="checkbox" checked={view.showWorkspaceGrid} onChange={(e) => setView({ showWorkspaceGrid: e.target.checked })} />
            </div>
            <div className={styles.listItem}>
              <span>5. Terreno</span>
              <span className={`${styles.pill} ${doc.terrain?.status === "available" ? "" : styles.pillWarn}`}>
                {doc.terrain?.status === "available"
                  ? `${doc.terrain.elevationLabel || "USGS 3DEP"}${doc.terrain.originElevationM != null ? ` · ${Number(doc.terrain.originElevationM).toFixed(1)} m` : ""}`
                  : doc.terrain?.reason || "Plano estimado · sin LiDAR"}
              </span>
            </div>
            <div className={styles.muted}>{doc.site.calibrationNote}</div>
          </div>

          <div className={styles.card}>
            <div className={styles.cardTitle}>Imagen aérea</div>
            <div className={styles.field}>
              <label className={styles.label}>Proveedor</label>
              <select
                className={styles.select}
                value={view.aerialSource}
                onChange={(e) => {
                  setView({ aerialSource: e.target.value });
                  onReloadAerial?.(e.target.value);
                }}
              >
                <option value="auto">Automático ({googleConfigured ? "Google → Esri" : "Esri"})</option>
                <option value="google" disabled={!googleConfigured}>Google Satélite</option>
                <option value="esri">Esri World Imagery</option>
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Opacidad ({Math.round(view.aerialOpacity * 100)}%)</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={view.aerialOpacity}
                onChange={(e) => setView({ aerialOpacity: Number(e.target.value) })}
              />
            </div>
            {aerialMeta?.attribution ? <div className={styles.muted}>Fuente: {aerialMeta.attribution} (z{aerialMeta.zoom})</div> : null}
          </div>

          <div className={styles.card}>
            <div className={styles.cardTitle}>
              Google Street View
              {streetView.meta?.date ? <span className={styles.pill}>{streetView.meta.date}</span> : null}
            </div>
            {streetView.status === "ready" && streetView.meta?.available ? (
              <>
                <img
                  src={streetViewImageUrl(doc.site.lat, doc.site.lng, streetView.heading)}
                  alt="Referencia Google Street View"
                  className={styles.svImg}
                />
                <div className={styles.field}>
                  <label className={styles.label}>Ángulo ({Math.round(streetView.heading)}°)</label>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={15}
                    value={streetView.heading}
                    onChange={(e) => setStreetView({ heading: Number(e.target.value) })}
                  />
                </div>
                <div className={styles.muted}>
                  {streetView.meta.copyright} · Referencia visual (no se guarda en la base de datos).
                </div>
              </>
            ) : (
              <div className={styles.muted}>Street View no disponible para esta dirección.</div>
            )}
          </div>
        </>
      ) : null}

      {tab === "takeoff" ? (
        <div className={styles.card}>
          <div className={styles.cardTitle}>Cantidades de paisajismo</div>
          <div className={styles.muted}>
            Hardscape: <b>{takeoff.totals.hardscapeSqFt} sq ft</b> · Jardineras: <b>{takeoff.totals.bedSqFt} sq ft</b>
            <br />
            Mulch / piedra: <b>{takeoff.totals.mulchCuYd} cu yd</b> · Plantas: <b>{takeoff.totals.plantCount} ea</b>
            {takeoff.totals.wallBlocks > 0 ? (
              <>
                <br />
                Muro: <b>{takeoff.totals.wallLengthFt} ln ft</b> · Bloques: <b>{takeoff.totals.wallBlocks} ea</b> · Tapas:{" "}
                <b>{takeoff.totals.wallCaps} ea</b> · Grava: <b>{takeoff.totals.wallGravelCuYd} cu yd</b>
              </>
            ) : null}
          </div>
          {takeoff.landscapeLines.length === 0 ? (
            <div className={styles.muted}>Dibuja un patio, camino, jardinera o coloca plantas para ver las cantidades.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {takeoff.landscapeLines.map((line, i) => (
                <div key={i} className={styles.listItem}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{line.label}</span>
                  <b>
                    {line.qty} {line.unit}
                  </b>
                </div>
              ))}
            </div>
          )}
          <div className={styles.muted} style={{ borderTop: "1px solid #2b384a", paddingTop: 6 }}>
            La integración directa con el Estimador se activará en V2-5 usando el contrato sin geometría de FieldBaseApp.
          </div>
        </div>
      ) : null}
    </aside>
  );
}
