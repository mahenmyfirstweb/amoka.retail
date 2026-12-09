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
const GREY: [number, number, number] = [220, 220, 220];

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
  /** Box with a small shaded caption and a value below it. */
  const cell = (x: number, y: number, w: number, h: number, label: string, value?: string, opts: { bold?: boolean; size?: number; fill?: boolean } = {}) => {
    if (opts.fill) { pdf.setFillColor(...GREY); pdf.rect(x, y, w, h, 'F'); }
    pdf.rect(x, y, w, h);
    let yy = y + PAD;
    if (label) {
      pdf.setFont(F, 'normal'); pdf.setFontSize(LABEL_FS);
      const lw = pdf.getTextWidth(label) + 2;
      if (!opts.fill) { pdf.setFillColor(...GREY); pdf.rect(x + 0.6, y + 0.6, Math.min(lw, w - 1.2), LABEL_FS * PT + 1.2, 'F'); }
      pdf.setTextColor(40); text(label, x + 1.6, y + 0.6 + LABEL_FS * PT + 0.1, LABEL_FS); pdf.setTextColor(0);
      yy = y + LABEL_FS * PT + 4.2;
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
  pdf.setFillColor(...GREY); pdf.rect(RX, y, RW, 2 * partyH, 'FD');
  pdf.setFont(F, 'bold'); pdf.setFontSize(20);
  pdf.text('DRAFT BILL', RX + RW / 2, y + partyH - 2, { align: 'center' });
  pdf.setFont(F, 'normal'); pdf.setFontSize(8.5);
  pdf.text('SHIPPING INSTRUCTION', RX + RW / 2, y + partyH + 4, { align: 'center' });
  pdf.setFontSize(7.5);
  pdf.text(`${si.doc_no ?? ''}   ·   ${dmy(si.si_date)}`, RX + RW / 2, y + partyH + 9, { align: 'center' });
  cell(RX, y + 2 * partyH, RW, partyH, 'BL NO:', si.bl_no, { fill: true, bold: true, size: 10 });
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
  text('Gross weight', x3 + PAD, gy, 8.5);
  text(`${kg(t.gross)} KGS`, x3 + PAD, gy + 4.5, 10, true);
  text('NET WT.', x3 + PAD, gy + 13, 7.5);
  text(`${kg(t.net)} KGS`, x3 + PAD, gy + 17, 8.5, true);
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
  pdf.setFillColor(...GREY);
  pdf.rect(M, y, W, head, 'FD');
  for (const c of cols) { pdf.rect(x, y, c.w, head); text(c.h, x + PAD, y + 6, 7.8, true, c.w - 2 * PAD); x += c.w; }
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
  if (si.notes) { y += 5; text('Remarks:', M, y, 7.5, true); text(si.notes, M + 15, y, 8, false, W - 15); }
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
