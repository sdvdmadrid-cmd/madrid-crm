/**
 * Branded contractor SKUs for CAD takeoff (Unilock, Trex, clay brick, woods).
 * Names are common field-spec lines, not a live manufacturer feed.
 */

function slug(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function colorSkus(product, base) {
  return (base.colors || []).map((swatch) =>
    product(`${base.id}-${slug(swatch.name)}`, `${base.brand} ${base.series} · ${swatch.name}`, base.category, "area", {
      brand: base.brand,
      series: base.series,
      material: base.material,
      colorName: swatch.name,
      color: swatch.hex,
      pattern: base.pattern,
      pcsPerSqFt: base.pcsPerSqFt || 0,
      boardWidthIn: base.boardWidthIn || 0,
      wastePct: base.wastePct ?? 8,
      layerId: base.layerId,
    }),
  );
}

export function buildBrandedProducts(product) {
  const unilock = [
    {
      id: "unilock-beacon-hill",
      brand: "Unilock",
      series: "Beacon Hill Flagstone",
      category: "pavers",
      material: "EnduraColor concrete",
      pcsPerSqFt: 1.1,
      pattern: "ashlar",
      colors: [
        { name: "Alpine Grey", hex: "#8b9098" },
        { name: "Granite", hex: "#6b6f76" },
        { name: "Steel Mountain", hex: "#5c6470" },
        { name: "Sierra", hex: "#8a6a4f" },
        { name: "Midnight Sky", hex: "#2f3338" },
      ],
    },
    {
      id: "unilock-brussels",
      brand: "Unilock",
      series: "Brussels Block",
      category: "pavers",
      material: "concrete paver",
      pcsPerSqFt: 2.25,
      pattern: "running",
      colors: [
        { name: "Sierra", hex: "#8a6a4f" },
        { name: "Limestone", hex: "#c4b8a5" },
        { name: "Granite", hex: "#6b6f76" },
        { name: "Sandstone", hex: "#c4a574" },
      ],
    },
    {
      id: "unilock-copthorne",
      brand: "Unilock",
      series: "Copthorne",
      category: "brick",
      material: "clay-look paver",
      pcsPerSqFt: 4.5,
      pattern: "herringbone",
      colors: [
        { name: "Burnt Clay", hex: "#8c3b2a" },
        { name: "Autumn", hex: "#a85a32" },
        { name: "Old Oak", hex: "#5c4030" },
      ],
    },
    {
      id: "unilock-umbriano",
      brand: "Unilock",
      series: "Umbriano",
      category: "pavers",
      material: "EnduraColor concrete",
      pcsPerSqFt: 1.0,
      pattern: "modular",
      colors: [
        { name: "Winter Marvel", hex: "#d5d2cc" },
        { name: "Summer Wheat", hex: "#c9b48a" },
        { name: "Midnight Sky", hex: "#2f3338" },
        { name: "French Grey", hex: "#9aa0a6" },
      ],
    },
    {
      id: "unilock-ilcampo",
      brand: "Unilock",
      series: "Il Campo",
      category: "pavers",
      material: "concrete paver",
      pcsPerSqFt: 2.0,
      pattern: "running",
      colors: [
        { name: "Mocha", hex: "#6b4f3a" },
        { name: "Slate", hex: "#4d5560" },
        { name: "Granite", hex: "#6b6f76" },
      ],
    },
    {
      id: "unilock-series3000",
      brand: "Unilock",
      series: "Series 3000",
      category: "pavers",
      material: "concrete paver",
      pcsPerSqFt: 2.67,
      pattern: "herringbone",
      colors: [
        { name: "Natural", hex: "#b7a48a" },
        { name: "Burnt Clay", hex: "#8c3b2a" },
        { name: "Charcoal", hex: "#3f444b" },
      ],
    },
  ];

  const otherHardscape = [
    {
      id: "belgard-mega-arbel",
      brand: "Belgard",
      series: "Mega-Arbel",
      category: "pavers",
      material: "concrete slab",
      pcsPerSqFt: 0.35,
      pattern: "ashlar",
      colors: [
        { name: "Bella", hex: "#c9b49a" },
        { name: "Catalina", hex: "#8f8678" },
        { name: "Rio", hex: "#9a6b4a" },
      ],
    },
    {
      id: "belgard-dublin",
      brand: "Belgard",
      series: "Dublin Cobble",
      category: "pavers",
      material: "concrete cobble",
      pcsPerSqFt: 2.4,
      pattern: "running",
      colors: [
        { name: "Bella", hex: "#c9b49a" },
        { name: "Vicenza", hex: "#7a756c" },
      ],
    },
    {
      id: "techo-blu80",
      brand: "Techo-Bloc",
      series: "Blu 80mm",
      category: "pavers",
      material: "concrete paver",
      pcsPerSqFt: 1.0,
      pattern: "modular",
      colors: [
        { name: "Greyed Nickel", hex: "#9aa0a6" },
        { name: "Chestnut Brown", hex: "#6b4a32" },
        { name: "Onyx Black", hex: "#2a2c30" },
      ],
    },
    {
      id: "cambridge-ledgestone",
      brand: "Cambridge",
      series: "Ledgestone",
      category: "pavers",
      material: "concrete paver",
      pcsPerSqFt: 1.8,
      pattern: "ashlar",
      colors: [
        { name: "Sahara", hex: "#c4a574" },
        { name: "Graphite", hex: "#4d5560" },
      ],
    },
    {
      id: "belden-windsor",
      brand: "Belden Brick",
      series: "Windsor",
      category: "brick",
      material: "clay brick",
      pcsPerSqFt: 6.75,
      pattern: "running",
      colors: [
        { name: "Red", hex: "#8c2f24" },
        { name: "Buff", hex: "#c4a574" },
        { name: "Gray", hex: "#7a7f86" },
      ],
    },
    {
      id: "glengery-colonial",
      brand: "Glen-Gery",
      series: "Colonial",
      category: "brick",
      material: "clay brick",
      pcsPerSqFt: 6.75,
      pattern: "running",
      colors: [
        { name: "Red", hex: "#9a3428" },
        { name: "Antique", hex: "#6b3a2a" },
        { name: "White", hex: "#e7e1d6" },
      ],
    },
    {
      id: "acme-modular",
      brand: "Acme Brick",
      series: "Modular",
      category: "brick",
      material: "clay brick",
      pcsPerSqFt: 6.75,
      pattern: "running",
      colors: [
        { name: "Red", hex: "#a33a2c" },
        { name: "Plantation", hex: "#6e3f2d" },
        { name: "Cream", hex: "#d9c7a3" },
      ],
    },
    {
      id: "pinehall-english",
      brand: "Pine Hall Brick",
      series: "English Edge",
      category: "brick",
      material: "clay paver",
      pcsPerSqFt: 4.5,
      pattern: "herringbone",
      colors: [
        { name: "Red", hex: "#8c2f24" },
        { name: "Rose", hex: "#a44a4a" },
        { name: "Dark", hex: "#4a2c24" },
      ],
    },
  ];

  const decks = [
    {
      id: "deck-pt-syp",
      brand: "Generic lumber",
      series: "Pressure-treated SYP",
      category: "decks",
      material: "pressure-treated pine",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      wastePct: 10,
      colors: [
        { name: "Natural green", hex: "#6b7a4a" },
        { name: "Brown stain", hex: "#6b4a32" },
        { name: "Cedar-tone", hex: "#a86b3c" },
      ],
    },
    {
      id: "deck-cedar",
      brand: "Generic lumber",
      series: "Western red cedar",
      category: "decks",
      material: "cedar",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Unstained", hex: "#c48a54" },
        { name: "Semi-transparent brown", hex: "#8a5a32" },
        { name: "Red tone", hex: "#b45a38" },
      ],
    },
    {
      id: "deck-redwood",
      brand: "Generic lumber",
      series: "Redwood",
      category: "decks",
      material: "redwood",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Clear heart", hex: "#b24a32" },
        { name: "Construction heart", hex: "#8c3b2a" },
      ],
    },
    {
      id: "deck-ipe",
      brand: "Exotic hardwood",
      series: "Ipe",
      category: "decks",
      material: "ipe",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Natural", hex: "#5c3a28" },
        { name: "Oiled", hex: "#3f2a1c" },
      ],
    },
    {
      id: "deck-cumaru",
      brand: "Exotic hardwood",
      series: "Cumaru",
      category: "decks",
      material: "cumaru",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [{ name: "Natural", hex: "#8a5a28" }],
    },
    {
      id: "deck-tigerwood",
      brand: "Exotic hardwood",
      series: "Tigerwood",
      category: "decks",
      material: "tigerwood",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [{ name: "Natural", hex: "#a85a28" }],
    },
    {
      id: "trex-enhance",
      brand: "Trex",
      series: "Enhance Naturals",
      category: "decks",
      material: "composite",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      wastePct: 7,
      colors: [
        { name: "Beach Dune", hex: "#c4b49a" },
        { name: "Toasted Sand", hex: "#b89a72" },
        { name: "Rocky Harbor", hex: "#6b6560" },
        { name: "Coastal Bluff", hex: "#8a8680" },
        { name: "Foggy Wharf", hex: "#9aa0a6" },
        { name: "Saddle", hex: "#6b4a32" },
      ],
    },
    {
      id: "trex-transcend",
      brand: "Trex",
      series: "Transcend",
      category: "decks",
      material: "composite",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Island Mist", hex: "#8a9088" },
        { name: "Spiced Rum", hex: "#6b3a28" },
        { name: "Tiki Torch", hex: "#a85a28" },
        { name: "Gravel Path", hex: "#6b6560" },
      ],
    },
    {
      id: "timbertech-vintage",
      brand: "TimberTech",
      series: "AZEK Vintage",
      category: "decks",
      material: "PVC",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Dark Roast", hex: "#3f2a1c" },
        { name: "Coastline", hex: "#8a8680" },
        { name: "Mahogany", hex: "#5c2e22" },
      ],
    },
    {
      id: "timbertech-landmark",
      brand: "TimberTech",
      series: "Landmark",
      category: "decks",
      material: "PVC",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "American Walnut", hex: "#5c4030" },
        { name: "French White Oak", hex: "#c4b49a" },
      ],
    },
    {
      id: "fiberon-goodlife",
      brand: "Fiberon",
      series: "Good Life",
      category: "decks",
      material: "composite",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Beach House", hex: "#c4b49a" },
        { name: "Cabin", hex: "#6b4a32" },
        { name: "Weekday", hex: "#7a756c" },
      ],
    },
    {
      id: "wolf-serenity",
      brand: "Wolf",
      series: "Serenity",
      category: "decks",
      material: "composite",
      boardWidthIn: 5.5,
      pattern: "deck-boards",
      colors: [
        { name: "Brazilian Walnut", hex: "#5c3a28" },
        { name: "Espresso", hex: "#2a1c14" },
      ],
    },
  ];

  const railing = [
    product("deck-rail-alum-black", "Aluminum railing · Black", "decks", "linear", {
      brand: "Generic railing",
      series: "Aluminum",
      material: "aluminum",
      colorName: "Black",
      color: "#1f2937",
    }),
    product("deck-rail-alum-white", "Aluminum railing · White", "decks", "linear", {
      brand: "Generic railing",
      series: "Aluminum",
      material: "aluminum",
      colorName: "White",
      color: "#e8eef8",
    }),
    product("deck-rail-cable", "Cable rail infill", "decks", "linear", {
      brand: "Generic railing",
      series: "Cable",
      material: "stainless",
      colorName: "Stainless",
      color: "#94a3b8",
    }),
    product("deck-rail-cedar", "Cedar rail & picket", "decks", "linear", {
      brand: "Generic lumber",
      series: "Cedar rail",
      material: "cedar",
      colorName: "Unstained",
      color: "#c48a54",
    }),
  ];

  return [
    ...unilock.flatMap((row) => colorSkus(product, row)),
    ...otherHardscape.flatMap((row) => colorSkus(product, row)),
    ...decks.flatMap((row) => colorSkus(product, row)),
    ...railing,
  ];
}

export function listProductBrands(products = []) {
  return [...new Set(products.map((item) => item.brand).filter(Boolean))].sort();
}

export function listProductColors(products = []) {
  const seen = new Map();
  for (const item of products) {
    if (!item.colorName) continue;
    if (!seen.has(item.colorName)) seen.set(item.colorName, item.color);
  }
  return [...seen.entries()].map(([name, hex]) => ({ name, hex }));
}
