/**
 * Dimensioned plan PDF. Vectors and takeoff text only — no CAD kernel.
 * pdfkit runs in Node. compress is off so tests can see the takeoff figures.
 * Phase 7: title block + assembly quantity sheet.
 */

import PDFDocument from "pdfkit";
import {
  computeTakeoffs,
  formatArea,
  formatLength,
  listShapes,
  polygonArea,
  shapeBounds,
  shapePoints,
  wallPolygon,
} from "./cad-geometry.js";
import { assemblyProfileOf, computeAssemblyTakeoffs } from "./cad-hardscape-assembly.js";
import { buildingWalls, isBuildingShape, openingPlanParts } from "./cad-building.js";
import { bedPlantPoints, deckBoardLines, isBedShape, isDeckShape, outdoorTakeoffLines } from "./cad-outdoor.js";

function bufferFromDocument(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function drawingBounds(geometry) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const consider = (point) => {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  };
  for (const shape of listShapes(geometry)) {
    const points = shape.type === "note"
      ? [{ x: Number(shape.x || 0), y: Number(shape.y || 0) }]
      : shape.type === "wall"
        ? wallPolygon(shape)
        : shapePoints(shape);
    points.forEach(consider);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 288, maxY: 288 };
  }
  const padX = Math.max(12, (maxX - minX) * 0.08);
  const padY = Math.max(12, (maxY - minY) * 0.08);
  return { minX: minX - padX, minY: minY - padY, maxX: maxX + padX, maxY: maxY + padY };
}

function segmentsOf(shape) {
  const points = shape.type === "wall" ? wallPolygon(shape) : shapePoints(shape);
  if (points.length < 2 || shape.type === "note") return [];
  const closed = Boolean(shape.closed) || shape.type === "rect" || shape.type === "circle" || shape.type === "wall";
  const segments = [];
  for (let i = 1; i < points.length; i += 1) segments.push([points[i - 1], points[i]]);
  if (closed && points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export async function buildCadPlanPdf({ geometry, title = "Plano" } = {}) {
  const doc = new PDFDocument({
    size: "LETTER",
    layout: "landscape",
    compress: false,
    margins: { top: 28, bottom: 28, left: 28, right: 28 },
    info: { Title: String(title || "Plano").slice(0, 120), Creator: "FieldBase Design Studio" },
  });
  const done = bufferFromDocument(doc);
  const pageWidth = doc.page.width;
  const plotX = 36;
  const plotY = 58;
  const plotW = pageWidth - 280;
  const plotH = doc.page.height - 96;
  const bounds = drawingBounds(geometry);
  const worldW = Math.max(1, bounds.maxX - bounds.minX);
  const worldH = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(plotW / worldW, plotH / worldH);
  const ox = plotX + (plotW - worldW * scale) / 2;
  const oy = plotY + (plotH - worldH * scale) / 2;
  const mapX = (x) => ox + (x - bounds.minX) * scale;
  const mapY = (y) => oy + (y - bounds.minY) * scale;

  const drawnAt = new Date().toISOString().slice(0, 10);
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#0f172a").text(String(title || "Plano").slice(0, 120), 36, 22, {
    lineBreak: false,
  });
  doc.font("Helvetica").fontSize(9).fillColor("#475569").text(
    `FieldBase Design Studio · ${drawnAt} · cotas en pies/pulgadas · no es un presupuesto`,
    36,
    42,
    { lineBreak: false },
  );
  // Title block (customer presentation)
  const tbX = pageWidth - 210;
  doc.save();
  doc.rect(tbX, 18, 174, 52).strokeColor("#cbd5e1").lineWidth(0.8).stroke();
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#0f172a").text("BLOQUE DE TÍTULO", tbX + 6, 22, { lineBreak: false });
  doc.font("Helvetica").fontSize(8).fillColor("#334155").text(String(title || "Plano").slice(0, 36), tbX + 6, 34, {
    lineBreak: false,
    width: 162,
  });
  doc.text(`Fecha: ${drawnAt}`, tbX + 6, 46, { lineBreak: false });
  doc.text("Escala: ver pie de página", tbX + 6, 56, { lineBreak: false });
  doc.restore();

  doc.save();
  doc.rect(plotX, plotY, plotW, plotH).strokeColor("#e2e8f0").lineWidth(1).stroke();
  doc.restore();

  for (const shape of listShapes(geometry)) {
    if (shape.type === "note") {
      doc.font("Helvetica").fontSize(8).fillColor("#92400e").text(
        String(shape.text || "Nota").slice(0, 80),
        mapX(shape.x),
        mapY(shape.y),
        { lineBreak: false },
      );
      continue;
    }
    const color =
      shape.type === "dimension" || shape.type === "measure"
        ? "#b45309"
        : shape.siteRole === "property"
          ? "#c2410c"
          : shape.type === "drainage"
            ? "#0284c7"
            : "#0f766e";
    doc.save();
    doc.strokeColor(color).lineWidth(shape.type === "dimension" ? 0.6 : 1.1);
    for (const [a, b] of segmentsOf(shape)) {
      doc.moveTo(mapX(a.x), mapY(a.y)).lineTo(mapX(b.x), mapY(b.y));
    }
    doc.stroke();
    doc.restore();

    const unitK = geometry.unitSystem === "metric" ? 25.4 : 1;
    if (isBuildingShape(shape)) {
      // Wall thickness + door/window symbols.
      doc.save();
      doc.strokeColor("#334155").lineWidth(Math.max(0.8, Number(shape.wallIn || 6) * unitK * scale));
      for (const wall of buildingWalls(shape, unitK)) {
        doc.moveTo(mapX(wall.x1), mapY(wall.y1)).lineTo(mapX(wall.x2), mapY(wall.y2));
      }
      doc.stroke();
      doc.restore();
      doc.save();
      doc.strokeColor("#0f172a").lineWidth(0.7);
      for (const opening of shape.openings || []) {
        const parts = openingPlanParts(shape, opening, unitK);
        if (!parts) continue;
        const [g0, g1, g2, g3] = parts.gap;
        doc.save();
        doc.fillColor("#ffffff").moveTo(mapX(g0.x), mapY(g0.y)).lineTo(mapX(g1.x), mapY(g1.y)).lineTo(mapX(g2.x), mapY(g2.y)).lineTo(mapX(g3.x), mapY(g3.y)).closePath().fill();
        doc.restore();
        doc.strokeColor("#0f172a").lineWidth(0.7);
        for (const leaf of parts.leaves) doc.moveTo(mapX(leaf[0].x), mapY(leaf[0].y)).lineTo(mapX(leaf[1].x), mapY(leaf[1].y)).stroke();
        if (parts.bay) {
          parts.bay.forEach((pt, i) => (i === 0 ? doc.moveTo(mapX(pt.x), mapY(pt.y)) : doc.lineTo(mapX(pt.x), mapY(pt.y))));
          doc.stroke();
        }
        for (const swing of parts.swings) {
          const { hinge, from, to } = swing;
          const a0 = Math.atan2(from.y - hinge.y, from.x - hinge.x);
          let delta = Math.atan2(to.y - hinge.y, to.x - hinge.x) - a0;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          const r = swing.radius;
          for (let i = 0; i <= 12; i += 1) {
            const a = a0 + (delta * i) / 12;
            const px = mapX(hinge.x + Math.cos(a) * r);
            const py = mapY(hinge.y + Math.sin(a) * r);
            if (i === 0) doc.moveTo(px, py);
            else doc.lineTo(px, py);
          }
          doc.dash(2, { space: 2 }).stroke().undash();
        }
        for (const [a, b] of parts.ticks) doc.moveTo(mapX(a.x), mapY(a.y)).lineTo(mapX(b.x), mapY(b.y)).stroke();
      }
      doc.restore();
    }
    if (isDeckShape(shape)) {
      doc.save();
      doc.strokeColor("#a16207").lineWidth(0.3);
      for (const [a, b] of deckBoardLines(shape, geometry, 120)) {
        doc.moveTo(mapX(a.x), mapY(a.y)).lineTo(mapX(b.x), mapY(b.y));
      }
      doc.stroke();
      doc.restore();
    }
    if (isBedShape(shape)) {
      doc.save();
      doc.strokeColor("#15803d").lineWidth(0.5);
      for (const p of bedPlantPoints(shape, geometry, 200)) doc.circle(mapX(p.x), mapY(p.y), Math.max(1, 6 * scale)).stroke();
      doc.restore();
    }

    if (shape.type === "dimension" || shape.type === "measure") {
      const length = Math.hypot(Number(shape.x2) - Number(shape.x1), Number(shape.y2) - Number(shape.y1));
      doc.font("Helvetica").fontSize(8).fillColor("#b45309").text(
        formatLength(length, geometry.unitSystem),
        mapX((Number(shape.x1) + Number(shape.x2)) / 2),
        mapY((Number(shape.y1) + Number(shape.y2)) / 2) - 8,
        { lineBreak: false },
      );
    }

    if (shape.type === "rect" || (shape.type === "poly" && shape.closed)) {
      const box = shapeBounds(shape);
      const area = polygonArea(shapePoints(shape));
      doc.font("Helvetica").fontSize(8).fillColor("#0f172a").text(
        `${formatLength(box.width, geometry.unitSystem)} x ${formatLength(box.height, geometry.unitSystem)}`,
        mapX(box.x + box.width / 2) - 40,
        mapY(box.y + box.height / 2) - 8,
        { lineBreak: false, width: 120, align: "center" },
      );
      doc.text(formatArea(area, geometry.unitSystem), mapX(box.x + box.width / 2) - 40, mapY(box.y + box.height / 2) + 4, {
        lineBreak: false,
        width: 120,
        align: "center",
      });
    }
  }

  const panelX = plotX + plotW + 16;
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a").text("Ensamble", panelX, plotY, { lineBreak: false });
  const assemblyLines = computeAssemblyTakeoffs(geometry).slice(0, 16);
  let cursor = plotY + 18;
  if (!assemblyLines.length) {
    doc.font("Helvetica").fontSize(8).fillColor("#64748b").text("Sin hardscape de ensamble", panelX, cursor, {
      lineBreak: false,
    });
    cursor += 12;
  }
  for (const line of assemblyLines) {
    const qty = `${Number(line.qty).toFixed(2)} ${line.unit}`;
    doc.font("Helvetica").fontSize(8).fillColor("#334155").text(
      `${String(line.label || "Item").slice(0, 28)}  ${qty}`,
      panelX,
      cursor,
      { lineBreak: false, width: 200 },
    );
    cursor += 12;
  }
  const outdoorLines = listShapes(geometry)
    .flatMap((shape) => outdoorTakeoffLines(shape, geometry) || [])
    .slice(0, 14);
  if (outdoorLines.length) {
    cursor += 6;
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a").text("Casa · deck · jardín", panelX, cursor, { lineBreak: false });
    cursor += 13;
    for (const line of outdoorLines) {
      doc.font("Helvetica").fontSize(7.5).fillColor("#334155").text(
        `${String(line.label || "Item").slice(0, 34)}  ${Number(line.qty).toFixed(1)} ${line.unit}`,
        panelX,
        cursor,
        { lineBreak: false, width: 210 },
      );
      cursor += 10.5;
    }
  }
  const profile = assemblyProfileOf(geometry);
  cursor += 6;
  doc.font("Helvetica").fontSize(7).fillColor("#64748b").text(
    `Perfil: excav ${profile.excavationDepthIn}" · base ${profile.baseDepthIn}" · arena ${profile.sandDepthIn}" · waste ${profile.fieldWastePct}%`,
    panelX,
    cursor,
    { lineBreak: false, width: 200 },
  );

  const paperFeet = (72 / scale) / 12;
  doc.font("Helvetica").fontSize(8).fillColor("#64748b").text(
    `Escala: 1 in en papel = ${paperFeet.toFixed(2)} ft   ·   geometría en pulgadas`,
    36,
    doc.page.height - 36,
    { lineBreak: false },
  );
  if (geometry.reference?.name) {
    doc.text(`Referencia: ${String(geometry.reference.name).slice(0, 80)}`, 360, doc.page.height - 36, {
      lineBreak: false,
    });
  }

  // Page 2 — materials / surface takeoff sheet
  doc.addPage({ size: "LETTER", layout: "landscape", margins: { top: 36, bottom: 36, left: 36, right: 36 } });
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#0f172a").text("Hoja de materiales", 36, 36, { lineBreak: false });
  doc.font("Helvetica").fontSize(9).fillColor("#475569").text(
    `${String(title || "Plano").slice(0, 80)} · cantidades del plano (no presupuesto)`,
    36,
    54,
    { lineBreak: false },
  );

  const allLines = computeTakeoffs(geometry);
  const houseLines = allLines.filter((line) => line.layer === "house");
  const surface = allLines.filter((line) => !line.assembly && line.layer !== "house").slice(0, 40);
  let rowY = 80;
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a");
  doc.text("Descripción", 36, rowY, { lineBreak: false });
  doc.text("Cant.", 420, rowY, { lineBreak: false });
  doc.text("Unidad", 500, rowY, { lineBreak: false });
  rowY += 16;
  doc.moveTo(36, rowY - 4).lineTo(pageWidth - 36, rowY - 4).strokeColor("#e2e8f0").stroke();
  for (const line of surface) {
    doc.font("Helvetica").fontSize(9).fillColor("#334155");
    doc.text(String(line.label || "Item").slice(0, 60), 36, rowY, { lineBreak: false, width: 360 });
    doc.text(Number(line.qty || 0).toFixed(2), 420, rowY, { lineBreak: false });
    doc.text(String(line.unit || ""), 500, rowY, { lineBreak: false });
    rowY += 14;
    if (rowY > doc.page.height - 48) break;
  }

  if (houseLines.length) {
    rowY += 18;
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a").text("Exterior de la casa (siding, techo, puertas y ventanas)", 36, rowY, {
      lineBreak: false,
    });
    rowY += 16;
    for (const line of houseLines.slice(0, 24)) {
      if (rowY > doc.page.height - 48) {
        doc.addPage({ size: "LETTER", layout: "landscape", margins: { top: 36, bottom: 36, left: 36, right: 36 } });
        rowY = 48;
      }
      doc.font("Helvetica").fontSize(9).fillColor("#334155");
      doc.text(String(line.label || "Item").slice(0, 78), 36, rowY, { lineBreak: false, width: 380 });
      doc.text(Number(line.qty || 0).toFixed(2), 420, rowY, { lineBreak: false });
      doc.text(line.unit === "sq" ? "squares" : String(line.unit || ""), 500, rowY, { lineBreak: false });
      rowY += 14;
    }
  }

  rowY += 18;
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f172a").text("Ensamble (instalación)", 36, rowY, {
    lineBreak: false,
  });
  rowY += 16;
  for (const line of computeAssemblyTakeoffs(geometry).slice(0, 20)) {
    doc.font("Helvetica").fontSize(9).fillColor("#334155");
    doc.text(String(line.label || "Item").slice(0, 60), 36, rowY, { lineBreak: false, width: 360 });
    doc.text(Number(line.qty || 0).toFixed(2), 420, rowY, { lineBreak: false });
    doc.text(String(line.unit || ""), 500, rowY, { lineBreak: false });
    rowY += 14;
    if (rowY > doc.page.height - 48) break;
  }

  doc.end();
  return done;
}
