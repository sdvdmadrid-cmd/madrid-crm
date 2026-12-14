"use client";

/** Minimal stroke icons (24x24) for the Design Studio. */
function Svg({ children, ...rest }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const ICONS = {
  select: (
    <Svg>
      <path d="M5 3l14 8-6 1.8L10.5 19 5 3z" />
    </Svg>
  ),
  pan: (
    <Svg>
      <path d="M9 11V5.5a1.5 1.5 0 013 0V10m0-3.5a1.5 1.5 0 013 0V11m0-3a1.5 1.5 0 013 0v6a6 6 0 01-6 6h-1.2a6 6 0 01-4.7-2.3L4.5 14a1.5 1.5 0 012.3-1.9L9 14V8.5a1.5 1.5 0 013 0" />
    </Svg>
  ),
  line: (
    <Svg>
      <path d="M5 19L19 5" />
      <circle cx="5" cy="19" r="1.6" fill="currentColor" />
      <circle cx="19" cy="5" r="1.6" fill="currentColor" />
    </Svg>
  ),
  rect: (
    <Svg>
      <rect x="4" y="6" width="16" height="12" rx="1" />
    </Svg>
  ),
  poly: (
    <Svg>
      <path d="M5 8l8-3 6 6-3 8-10-2z" />
    </Svg>
  ),
  arc: (
    <Svg>
      <path d="M4 18a9 9 0 0116 0" />
      <circle cx="4" cy="18" r="1.4" fill="currentColor" />
      <circle cx="20" cy="18" r="1.4" fill="currentColor" />
    </Svg>
  ),
  dimension: (
    <Svg>
      <path d="M4 16h16M4 12v8M20 12v8" />
      <path d="M8 12.5l-2.5 3.5L8 19.5M16 12.5l2.5 3.5-2.5 3.5" transform="translate(0 -4)" />
    </Svg>
  ),
  note: (
    <Svg>
      <path d="M5 5h14v10H11l-4 4v-4H5z" />
      <path d="M8.5 9h7M8.5 12h4" />
    </Svg>
  ),
  patio: (
    <Svg>
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="M4 12h16M12 4v16M8 4v16M16 4v16" opacity="0.5" />
    </Svg>
  ),
  walk: (
    <Svg>
      <path d="M8 21l2-18M16 21L14 3" />
      <path d="M9 14h6M9.5 9h5M8.5 18.5h7" opacity="0.6" />
    </Svg>
  ),
  wall: (
    <Svg>
      <rect x="3" y="9" width="18" height="6" />
      <path d="M9 9v6M15 9v6M3 12h18" opacity="0.5" />
    </Svg>
  ),
  house: (
    <Svg>
      <path d="M3.5 11.5L12 4l8.5 7.5" />
      <path d="M6 10v9h12v-9" />
      <path d="M10 19v-5h4v5" />
    </Svg>
  ),
  houserect: (
    <Svg>
      <rect x="3.5" y="7" width="17" height="11" rx="1" />
      <path d="M3.5 7L12 2.5 20.5 7" />
      <path d="M10 18v-4h4v4" />
    </Svg>
  ),
  door: (
    <Svg>
      <path d="M4 19h16" />
      <path d="M6 19V5h9l3 3v11" />
      <path d="M6 19c0-5 4-9 9-9" strokeDasharray="2 2" />
      <circle cx="14" cy="14" r="0.9" fill="currentColor" />
    </Svg>
  ),
  window: (
    <Svg>
      <rect x="4" y="5" width="16" height="14" rx="1" />
      <path d="M12 5v14M4 12h16" />
    </Svg>
  ),
  deck: (
    <Svg>
      <rect x="3.5" y="6" width="17" height="10" rx="0.5" />
      <path d="M3.5 9.3h17M3.5 12.6h17" />
      <path d="M6 16v4M18 16v4" />
    </Svg>
  ),
  bed: (
    <Svg>
      <path d="M3.5 17c1-6 4-9 8.5-9s7.5 3 8.5 9z" />
      <path d="M9 14v-2M12 14V9.5M15 14v-2.5" />
      <path d="M3 19h18" />
    </Svg>
  ),
  property: (
    <Svg>
      <path d="M4 5h16v14H4z" strokeDasharray="3 2.2" />
      <path d="M8 9h8v6H8z" />
    </Svg>
  ),
  drainage: (
    <Svg>
      <path d="M4 7c4 0 4 5 8 5s4 5 8 5" />
      <path d="M17 14l3 3-3 3" transform="translate(-1 -3)" />
    </Svg>
  ),
  stamp: (
    <Svg>
      <circle cx="12" cy="10" r="5.5" />
      <path d="M12 15.5V21M9 21h6" />
      <path d="M9.5 9.5c1-1.5 3-1.5 4 0" opacity="0.6" />
    </Svg>
  ),
  undo: (
    <Svg>
      <path d="M9 7L4 12l5 5" />
      <path d="M4 12h10a6 6 0 010 12" transform="translate(0 -5)" />
    </Svg>
  ),
  redo: (
    <Svg>
      <path d="M15 7l5 5-5 5" />
      <path d="M20 12H10a6 6 0 000 12" transform="translate(0 -5)" />
    </Svg>
  ),
  save: (
    <Svg>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </Svg>
  ),
  pdf: (
    <Svg>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M9.5 14h5M9.5 17h5" />
    </Svg>
  ),
  dxf: (
    <Svg>
      <path d="M4 20V4l16 0v16z" />
      <path d="M4 14l6-6 4 4 6-6" />
    </Svg>
  ),
  eye: (
    <Svg>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  ),
  eyeOff: (
    <Svg>
      <path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.3 3.9M6.6 7.6A17 17 0 002 12s4 7 10 7c1.5 0 2.9-.4 4.1-1" />
    </Svg>
  ),
  lock: (
    <Svg>
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </Svg>
  ),
  unlock: (
    <Svg>
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V8a4 4 0 017.5-2" />
    </Svg>
  ),
  plus: (
    <Svg>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  ),
  minus: (
    <Svg>
      <path d="M5 12h14" />
    </Svg>
  ),
  fit: (
    <Svg>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </Svg>
  ),
  back: (
    <Svg>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  ),
  panel: (
    <Svg>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M15 4v16" />
    </Svg>
  ),
  folder: (
    <Svg>
      <path d="M3 6h6l2 2h10v11H3z" />
    </Svg>
  ),
  globe: (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </Svg>
  ),
  sparkle: (
    <Svg>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    </Svg>
  ),
  estimate: (
    <Svg>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </Svg>
  ),
};

export function Icon({ name }) {
  return ICONS[name] || null;
}
