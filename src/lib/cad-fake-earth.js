/** Roof of the invented house, as fractions of the satellite frame. */
export const FAKE_ROOF = { x0: 0.34, y0: 0.3, x1: 0.66, y1: 0.55 };

export function fakeHouseCorners(site = {}) {
  const w = Math.max(1, Number(site.widthIn) || 1);
  const h = Math.max(1, Number(site.heightIn) || 1);
  const x = Number(site.x || 0);
  const y = Number(site.y || 0);
  return [
    { x: x + FAKE_ROOF.x0 * w, y: y + FAKE_ROOF.y0 * h },
    { x: x + FAKE_ROOF.x1 * w, y: y + FAKE_ROOF.y0 * h },
    { x: x + FAKE_ROOF.x1 * w, y: y + FAKE_ROOF.y1 * h },
    { x: x + FAKE_ROOF.x0 * w, y: y + FAKE_ROOF.y1 * h },
  ];
}

function blob(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Photoreal-ish aerial when Google/Esri photo is missing. */
export function makeFakeAerialDataUrl(width = 960, height = 640) {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const grass = ctx.createLinearGradient(0, 0, 0, height);
  grass.addColorStop(0, "#4a7a38");
  grass.addColorStop(0.45, "#3f6e32");
  grass.addColorStop(1, "#355c2b");
  ctx.fillStyle = grass;
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < 90; i += 1) {
    ctx.fillStyle = i % 2 ? "rgba(70, 110, 50, 0.28)" : "rgba(30, 55, 22, 0.18)";
    ctx.fillRect(Math.random() * width, Math.random() * height, 40 + Math.random() * 90, 8 + Math.random() * 22);
  }

  ctx.fillStyle = "#3f3f42";
  ctx.fillRect(0, height * 0.78, width, height * 0.22);
  ctx.fillStyle = "#d4c46a";
  ctx.fillRect(0, height * 0.778, width, 3);
  ctx.fillStyle = "#d4c46a";
  ctx.fillRect(0, height * 0.97, width, 3);

  ctx.fillStyle = "#4d4d50";
  ctx.fillRect(width * 0.46, height * 0.54, 58, height * 0.25);

  const rx = FAKE_ROOF.x0 * width;
  const ry = FAKE_ROOF.y0 * height;
  const rw = (FAKE_ROOF.x1 - FAKE_ROOF.x0) * width;
  const rh = (FAKE_ROOF.y1 - FAKE_ROOF.y0) * height;
  ctx.fillStyle = "#6a4638";
  ctx.fillRect(rx, ry, rw, rh);
  ctx.fillStyle = "#5a3a30";
  ctx.fillRect(rx, ry, rw, 10);
  ctx.strokeStyle = "#4a2f28";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rx, ry + rh / 2);
  ctx.lineTo(rx + rw, ry + rh / 2);
  ctx.stroke();
  ctx.fillStyle = "#2f4a62";
  ctx.fillRect(rx + rw * 0.12, ry + rh * 0.18, rw * 0.18, rh * 0.22);
  ctx.fillRect(rx + rw * 0.7, ry + rh * 0.18, rw * 0.18, rh * 0.22);

  ctx.fillStyle = "#5c4034";
  ctx.fillRect(width * 0.08, height * 0.18, 150, 95);
  ctx.fillRect(width * 0.78, height * 0.22, 130, 88);

  blob(ctx, width * 0.22, height * 0.48, 28, "#245022");
  blob(ctx, width * 0.18, height * 0.52, 22, "#1e461c");
  blob(ctx, width * 0.74, height * 0.46, 32, "#21501f");
  blob(ctx, width * 0.8, height * 0.5, 20, "#1a3f18");
  blob(ctx, width * 0.62, height * 0.62, 18, "#274f22");

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(0, 0, width, 18);

  return canvas.toDataURL("image/jpeg", 0.78);
}
