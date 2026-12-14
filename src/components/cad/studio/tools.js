/** Tool catalogue for the Design Studio palette (Spanish labels). */

export const TOOL_GROUPS = [
  {
    id: "view",
    label: "Vista",
    tools: [
      { id: "select", label: "Seleccionar", key: "V", icon: "select", hint: "Clic para seleccionar · arrastra para mover · arrastra los puntos para editar la forma" },
      { id: "pan", label: "Mover vista", key: "H", icon: "pan", hint: "Arrastra para mover la vista · rueda = desplazar · Ctrl + rueda = zoom" },
    ],
  },
  {
    id: "draw",
    label: "Dibujo",
    tools: [
      { id: "line", label: "Línea", key: "L", icon: "line", hint: "Arrastra de un punto a otro · Shift = ortogonal · Alt = 45°" },
      { id: "rect", label: "Rectángulo", key: "R", icon: "rect", hint: "Arrastra una esquina a la opuesta para dibujar un rectángulo" },
      { id: "poly", label: "Polígono", key: "P", icon: "poly", hint: "Clic en cada vértice · clic en el primero, doble clic o Enter para cerrar · Esc cancela" },
      { id: "arc", label: "Arco (3 puntos)", key: "A", icon: "arc", hint: "Clic: inicio, fin y punto de curvatura" },
      { id: "dimension", label: "Cota", key: "D", icon: "dimension", hint: "Arrastra entre dos puntos para acotar la distancia" },
      { id: "note", label: "Nota", key: "N", icon: "note", hint: "Clic para colocar una nota · edita el texto en Propiedades" },
    ],
  },
  {
    id: "design",
    label: "Diseño",
    tools: [
      { id: "patio", label: "Patio (con borde)", key: "Q", icon: "patio", hint: "Arrastra un rectángulo: patio de pavers con borde soldado · ajusta la medida exacta en Propiedades" },
      { id: "walk", label: "Camino", key: "K", icon: "walk", hint: "Arrastra de un punto a otro: camino de 4 ft de ancho · se puede conectar a un patio desde Propiedades" },
      { id: "deck", label: "Deck", key: "E", icon: "deck", hint: "Arrastra un rectángulo junto a una pared de la casa: el deck queda pegado a ella · medida exacta, altura y escalones en Propiedades" },
      { id: "bed", label: "Jardín / cama de plantas", key: "J", icon: "bed", hint: "Clic en cada vértice de la cama · clic en el primero o Enter para cerrar · mulch, tierra y plantas en Propiedades" },
      { id: "wall", label: "Muro", key: "W", icon: "wall", hint: "Arrastra para trazar un muro con el espesor del producto activo" },
    ],
  },
  {
    id: "house",
    label: "Casa",
    tools: [
      { id: "houserect", label: "Casa rectangular", key: "5", icon: "houserect", hint: "Arrastra la huella de la casa o edificio · usa «Medida exacta» (p. ej. 40×28 ft) en Propiedades" },
      { id: "house", label: "Casa / edificio (polígono)", key: "4", icon: "house", hint: "Clic en cada esquina (L, entrantes…) · clic en el primer punto o Enter para cerrar" },
      { id: "door", label: "Puerta", key: "O", icon: "door", hint: "Clic sobre una pared de la casa para colocar una puerta · se puede mover y ajustar en Propiedades" },
      { id: "window", label: "Ventana", key: "I", icon: "window", hint: "Clic sobre una pared de la casa para colocar una ventana" },
    ],
  },
  {
    id: "site",
    label: "Sitio",
    tools: [
      { id: "property", label: "Lote y retiros", key: "T", icon: "property", hint: "Arrastra un rectángulo o haz clic en cada esquina del lote (Enter cierra) · luego edita los retiros" },
      { id: "drainage", label: "Drenaje", key: "G", icon: "drainage", hint: "Clic a lo largo de la pendiente · Enter termina · el % se edita en Propiedades" },
    ],
  },
  {
    id: "objects",
    label: "Objetos",
    tools: [
      { id: "stamp", label: "Plantas y productos", key: "B", icon: "stamp", hint: "Elige un producto en Materiales y haz clic para colocarlo" },
    ],
  },
];

export const ALL_TOOLS = [
  ...TOOL_GROUPS.flatMap((group) => group.tools),
  { id: "circle", label: "Círculo", key: "C", hint: "Arrastra desde el centro" },
  { id: "measure", label: "Medir", key: "M", hint: "Arrastra para medir una distancia" },
];

export function toolMeta(id) {
  return ALL_TOOLS.find((tool) => tool.id === id) || ALL_TOOLS[0];
}

export const LAYER_LABELS = {
  "layer-site": "Sitio",
  "layer-constraints": "Restricciones",
  "layer-hardscape": "Hardscape",
  "layer-plants": "Plantas",
  "layer-lighting": "Iluminación",
  "layer-walls": "Muros",
  "layer-dims": "Cotas",
};

export const CATEGORY_LABELS = {
  decks: "Terrazas / deck",
  brick: "Ladrillo y mampostería",
  pavers: "Pavers",
  stone: "Piedra natural",
  aggregate: "Base y grava",
  turf: "Césped artificial",
  mulch: "Mulch y tierra",
  edging: "Bordes",
  walls: "Muros",
  trees: "Árboles",
  shrubs: "Arbustos",
  perennials: "Perennes",
  groundcover: "Cubresuelos",
  lighting: "Iluminación",
  irrigation: "Riego",
  features: "Elementos del sitio",
};

export const UNIT_LABELS = {
  sq_ft: "sq ft",
  m2: "m²",
  lf: "lf",
  m: "m",
  ea: "pzas",
  cy: "yd³",
  tons: "ton",
  pcs: "pzas",
  sq: "squares",
};
