/**
 * Shipping Instruction ("DRAFT BILL") — vector A4 PDF in the shipping line's draft bill layout.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import type { Row } from '../lib/data';
import { loadNotoFont } from './exportInvoicePdf';

export interface SiContainer { container_no: string; size: string; seal_no: string; packages: string; gross_kg: string; net_kg: string }

const n = (v: unknown) => Number(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
const kg = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 3 });
export const siTotals = (cs: SiContainer[]) => ({
  packages: cs.reduce((s, c) => s + n(c.packages), 0),
  gross: cs.reduce((s, c) => s + n(c.gross_kg), 0),
  net: cs.reduce((s, c) => s + n(c.net_kg), 0),
});
/** "1X20'" style count from the container sizes. */
export function containerCount(cs: SiContainer[]) {
  const by = new Map<string, number>();
  for (const c of cs) if (c.container_no || c.size) by.set(c.size || "20'", (by.get(c.size || "20'") ?? 0) + 1);
  return [...by].map(([s, k]) => `${k}X${s}`).join(' + ');
}
export const defaultMarks = (cs: SiContainer[]) =>
  cs.filter((c) => c.container_no || c.seal_no).map((c) => `${c.container_no || ''} /\n${c.seal_no || ''}`).join('\n\n');

const M = 10, W = 190, PT = 0.3528, PAD = 1.8;
const LABEL_FS = 6.8, BODY_FS = 8.6;
const BLUE: [number, number, number] = [21, 67, 160];

async function build(si: Row) {
  const { jsPDF } = await import('jspdf');
  const pdf: JsPDF = new jsPDF({ unit: 'mm', format: 'a4' });
  const noto = await loadNotoFont(pdf);
  const F = noto ? 'Noto' : 'helvetica';
  pdf.setLineWidth(0.25);
  pdf.setDrawColor(0);
  const cs = ((si.containers as SiContainer[]) ?? []).filter((c) => c.container_no || c.seal_no || c.packages || c.gross_kg || c.net_kg);
  const t = siTotals(cs);
  const kind = String(si.package_kind || 'BOX').toUpperCase();

  const text = (s: string, x: number, y: number, size: number, bold = false, maxW?: number, lineH = 1.25) => {
    pdf.setFont(F, bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const lines = maxW ? pdf.splitTextToSize(String(s ?? ''), maxW) as string[] : String(s ?? '').split('\n');
    lines.forEach((ln, i) => pdf.text(ln, x, y + i * size * PT * lineH));
    return lines.length * size * PT * lineH;
  };
  /** Plain white box with a blue bold caption and the value below it. */
  const cell = (x: number, y: number, w: number, h: number, label: string, value?: string, opts: { bold?: boolean; size?: number } = {}) => {
    pdf.rect(x, y, w, h);
    let yy = y + PAD;
    if (label) {
      pdf.setTextColor(...BLUE); text(label, x + PAD, y + 1.2 + LABEL_FS * PT, LABEL_FS, true); pdf.setTextColor(0);
      yy = y + LABEL_FS * PT + 4.6;
    }
    if (value) text(value, x + PAD, yy, opts.size ?? BODY_FS, opts.bold, w - 2 * PAD);
  };

  let y = M;
  const LW = 108, RW = W - LW, RX = M + LW;
  const partyH = 33;
  // Shipper / Consignee / Notify (left), DRAFT BILL + BL NO (right)
  cell(M, y, LW, partyH, 'Shipper', si.shipper);
  cell(M, y + partyH, LW, partyH, 'Consignee', si.consignee);
  cell(M, y + 2 * partyH, LW, partyH, 'Notify Party', si.notify_party || 'SAME AS CONSIGNEE');
  pdf.rect(RX, y, RW, 2 * partyH);
  pdf.setTextColor(...BLUE); pdf.setFont(F, 'bold'); pdf.setFontSize(22);
  pdf.text('DRAFT BILL', RX + RW / 2, y + partyH - 2, { align: 'center' });
  pdf.setDrawColor(...BLUE); pdf.setLineWidth(0.5); pdf.line(RX + 18, y + partyH + 0.8, RX + RW - 18, y + partyH + 0.8); pdf.setLineWidth(0.25); pdf.setDrawColor(0);
  pdf.setFont(F, 'bold'); pdf.setFontSize(9);
  pdf.text('SHIPPING INSTRUCTION', RX + RW / 2, y + partyH + 5.5, { align: 'center' });
  pdf.setTextColor(60); pdf.setFont(F, 'normal');
  pdf.setFontSize(7.5);
  pdf.text(`${si.doc_no ?? ''}   ·   ${dmy(si.si_date)}`, RX + RW / 2, y + partyH + 10.5, { align: 'center' }); pdf.setTextColor(0);
  cell(RX, y + 2 * partyH, RW, partyH, 'BL NO:', si.bl_no, { bold: true, size: 10 });
  y += 3 * partyH;

  const r1 = 12;
  cell(M, y, LW, r1, 'Invoice No:', si.invoice_no, { bold: true });
  cell(RX, y, RW, r1, 'Place of Receipt:', si.place_of_receipt);
  y += r1;
  const r2 = 14;
  cell(M, y, LW, r2, 'Vessel and Voyage No:', si.vessel_voyage, { bold: true });
  cell(RX, y, RW, r2, 'Place of Delivery:', si.place_of_delivery);
  y += r2;
  cell(M, y, LW / 2, r1, 'Port of Loading:', si.port_of_loading);
  cell(M + LW / 2, y, LW / 2, r1, 'Port of Discharge:', si.port_of_discharge);
  cell(RX, y, RW, r1, 'Final Destination:', si.final_destination);
  y += r1;

  // Goods
  const c1 = 40, c2 = 98, c3 = 28, c4 = W - c1 - c2 - c3;
  const goodsH = 74;
  const x2 = M + c1, x3 = x2 + c2, x4 = x3 + c3;
  cell(M, y, c1, goodsH, 'Marks & Numbers', si.marks || defaultMarks(cs), { bold: true, size: 9 });
  cell(x2, y, c2, goodsH, 'Number and Kind of Packages / Description of Goods', si.description, { bold: true, size: 9 });
  cell(x3, y, c3, goodsH, 'Gross Weight', '');
  cell(x4, y, c4, goodsH, 'Measurement', si.measurement || '');
  const gy = y + LABEL_FS * PT + 4.2;
  text(`${kg(t.gross)} KGS`, x3 + PAD, gy + 0.4, 10, true);
  text('NET WT.', x3 + PAD, gy + 8, 7.5);
  text(`${kg(t.net)} KGS`, x3 + PAD, gy + 12, 8.5, true);
  y += goodsH;

  const r3 = 13;
  cell(M, y, 75, r3, 'Total No. Containers / Packages:', `${containerCount(cs) || '—'}  /  ${kg(t.packages)} ${kind}`, { bold: true });
  cell(M + 75, y, 55, r3, 'Movement:', si.movement);
  cell(M + 130, y, W - 130, r3, 'Freight:', si.freight, { bold: true });
  y += r3 + 6;

  // Container list
  const cols = [
    { h: 'CONTAINER NO', w: 50 }, { h: 'SEAL NO', w: 40 }, { h: `NO. OF ${kind === 'BOX' ? 'BOXES' : kind + 'S'}`, w: 32 },
    { h: 'GR.WT / KGS', w: 34 }, { h: 'NET.WT / KGS', w: W - 156 },
  ];
  const head = 10, rowH = 8;
  let x = M;
  pdf.setTextColor(...BLUE);
  for (const c of cols) { pdf.rect(x, y, c.w, head); text(c.h, x + PAD, y + 6, 7.8, true, c.w - 2 * PAD); x += c.w; }
  pdf.setTextColor(0);
  y += head;
  const rows = cs.length ? cs : [{ container_no: '', size: '', seal_no: '', packages: '', gross_kg: '', net_kg: '' }];
  for (const c of [...rows, null]) {
    x = M;
    const vals = c
      ? [`${c.container_no}${c.size ? ` (1X${c.size})` : ''}`, c.seal_no, c.packages ? `${kg(n(c.packages))} ${kind}` : '', c.gross_kg ? `${kg(n(c.gross_kg))} KG` : '', c.net_kg ? `${kg(n(c.net_kg))} KG` : '']
      : ['TOTAL', '', `${kg(t.packages)} ${kind}`, `${kg(t.gross)} KG`, `${kg(t.net)} KG`];
    cols.forEach((col, i) => { pdf.rect(x, y, col.w, rowH); text(vals[i] ?? '', x + PAD, y + 5.3, 8.6, !c || i === 0); x += col.w; });
    y += rowH;
  }
  if (si.notes) { y += 5; pdf.setTextColor(...BLUE); text('Remarks:', M, y, 7.5, true); pdf.setTextColor(0); text(si.notes, M + 15, y, 8, false, W - 15); }
  return pdf;
}

const dmy = (d: unknown) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const fileName = (si: Row) => `ShippingInstruction_${String(si.invoice_no || si.doc_no).replace(/[^A-Za-z0-9-]+/g, '_')}.pdf`;

export async function downloadShippingInstruction(si: Row) {
  const pdf = await build(si);
  pdf.save(fileName(si));
}
export async function printShippingInstruction(si: Row) {
  const pdf = await build(si);
  pdf.autoPrint();
  const url = URL.createObjectURL(pdf.output('blob'));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
}
export async function shippingInstructionPdfBytes(si: Row) {
  return (await build(si)).output('arraybuffer');
}

/** Excel copy of the draft bill (same boxes as the PDF), A4 portrait, fit to one page wide. */
export async function downloadShippingInstructionExcel(si: Row) {
  const ExcelJS = (await import('exceljs')).default;
  const cs = ((si.containers as SiContainer[]) ?? []).filter((c) => c.container_no || c.seal_no || c.packages || c.gross_kg || c.net_kg);
  const t = siTotals(cs);
  const kind = String(si.package_kind || 'BOX').toUpperCase();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Shipping Instruction', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
  ws.columns = [24, 22, 26, 20, 18, 18].map((width) => ({ width }));   // A..F
  const thin = { style: 'thin' as const };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const blue = { argb: 'FF1543A0' };
  let row = 1;
  /** Boxed cell: blue caption line + value, merged over from..to columns and `rows` rows. */
  const put = (c1: number, c2: number, rows: number, label: string, value: unknown, opt: { bold?: boolean; size?: number; center?: boolean } = {}) => {
    ws.mergeCells(row, c1, row + rows - 1, c2);
    const cell = ws.getCell(row, c1);
    const v = String(value ?? '');
    cell.value = label
      ? { richText: [{ text: label + '\n', font: { bold: true, size: 8, color: blue } }, { text: v, font: { bold: !!opt.bold, size: opt.size ?? 10 } }] }
      : v;
    if (!label) cell.font = { bold: !!opt.bold, size: opt.size ?? 10, color: opt.center ? blue : undefined };
    cell.alignment = { vertical: 'top', horizontal: opt.center ? 'center' : 'left', wrapText: true };
    for (let r = row; r < row + rows; r++) for (let c = c1; c <= c2; c++) ws.getCell(r, c).border = border;
  };
  const height = (rows: number, h: number) => { for (let r = row; r < row + rows; r++) ws.getRow(r).height = h; };

  // Parties (A-C) | DRAFT BILL (D-F)
  height(3, 95);
  put(1, 3, 1, 'Shipper', si.shipper);
  ws.mergeCells(row, 4, row + 1, 6);
  const db = ws.getCell(row, 4);
  db.value = { richText: [{ text: 'DRAFT BILL\n', font: { bold: true, size: 22, color: blue } }, { text: 'SHIPPING INSTRUCTION\n', font: { bold: true, size: 10, color: blue } }, { text: `${si.doc_no ?? ''}  ·  ${dmy(si.si_date)}`, font: { size: 9, color: { argb: 'FF555555' } } }] };
  db.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  for (let r = row; r <= row + 1; r++) for (let c = 4; c <= 6; c++) ws.getCell(r, c).border = border;
  row++;
  put(1, 3, 1, 'Consignee', si.consignee);
  row++;
  put(1, 3, 1, 'Notify Party', si.notify_party || 'SAME AS CONSIGNEE');
  put(4, 6, 1, 'BL NO:', si.bl_no, { bold: true, size: 11 });
  row++;

  height(1, 32); put(1, 3, 1, 'Invoice No:', si.invoice_no, { bold: true }); put(4, 6, 1, 'Place of Receipt:', si.place_of_receipt); row++;
  height(1, 32); put(1, 3, 1, 'Vessel and Voyage No:', si.vessel_voyage, { bold: true }); put(4, 6, 1, 'Place of Delivery:', si.place_of_delivery); row++;
  height(1, 32); put(1, 1, 1, 'Port of Loading:', si.port_of_loading); put(2, 3, 1, 'Port of Discharge:', si.port_of_discharge); put(4, 6, 1, 'Final Destination:', si.final_destination); row++;

  // Goods
  const descLines = String(si.description ?? '').split('\n').length;
  height(1, Math.max(170, 15 * (descLines + 2)));
  put(1, 1, 1, 'Marks & Numbers', si.marks || defaultMarks(cs), { bold: true });
  put(2, 4, 1, 'Number and Kind of Packages / Description of Goods', si.description, { bold: true });
  put(5, 5, 1, 'Gross Weight', `${kg(t.gross)} KGS\n\nNET WT.\n${kg(t.net)} KGS`, { bold: true });
  put(6, 6, 1, 'Measurement', si.measurement || '');
  row++;
  height(1, 32);
  put(1, 2, 1, 'Total No. Containers / Packages:', `${containerCount(cs) || '—'}  /  ${kg(t.packages)} ${kind}`, { bold: true });
  put(3, 4, 1, 'Movement:', si.movement);
  put(5, 6, 1, 'Freight:', si.freight, { bold: true });
  row += 2;

  // Container list
  const heads = ['CONTAINER NO', 'SEAL NO', `NO. OF ${kind === 'BOX' ? 'BOXES' : kind + 'S'}`, 'GR.WT / KGS', 'NET.WT / KGS'];
  heads.forEach((h, i) => {
    const c = ws.getCell(row, i + 1);
    c.value = h; c.font = { bold: true, size: 9, color: blue }; c.border = border; c.alignment = { vertical: 'middle', wrapText: true };
  });
  ws.getRow(row).height = 22;
  row++;
  const body = cs.map((c) => [`${c.container_no}${c.size ? ` (1X${c.size})` : ''}`, c.seal_no, n(c.packages), n(c.gross_kg), n(c.net_kg)] as (string | number)[]);
  body.push(['TOTAL', '', t.packages, t.gross, t.net]);
  body.forEach((vals, k) => {
    const last = k === body.length - 1;
    vals.forEach((v, i) => {
      const c = ws.getCell(row, i + 1);
      c.value = v; c.border = border; c.font = { bold: last || i === 0, size: 10 };
      if (i >= 2) { c.numFmt = '#,##0.###'; c.alignment = { horizontal: 'right' }; }
    });
    row++;
  });
  if (si.notes) {
    row++;
    const c = ws.getCell(row, 1);
    c.value = { richText: [{ text: 'Remarks: ', font: { bold: true, size: 9, color: blue } }, { text: String(si.notes), font: { size: 9 } }] };
    ws.mergeCells(row, 1, row, 6);
    c.alignment = { wrapText: true, vertical: 'top' };
  }
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = fileName(si).replace(/\.pdf$/, '.xlsx');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
