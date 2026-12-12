/**
 * Vector A4 PDFs for the export invoice (no screenshots): real text, sharp lines, exact layout.
 *  - Commercial Invoice & Packing List
 *  - E-way Bill Invoice ("COMMERCIAL INVOICE (Original)")
 * Font: Noto Sans (embedded, has the ₹ sign). Falls back to Helvetica + "Rs." if the font cannot load.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import type { Row } from '../lib/data';
import { qtyFmt } from '../lib/format';
import {
  amountInWords, amt, boxRanges, dmy, printLines, EW_UNIT, PER, ewQty, finYear, lineAmount, num, rateOf, SYMBOL, toLines, totalsOf, unitPrice, wt,
  type ExLine,
} from './ExportInvoice';

const M = 10;          // page margin (mm)
const W = 190;         // content width (mm)
const PAGE_H = 297;
const PT = 0.3528;     // mm per point
const PAD = 1.8;       // cell padding (mm)
const LABEL = 6.3;     // label font size (pt)
const BODY = 8.3;      // value font size (pt)

// ---------------------------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------------------------
let fontData: { reg: string; bold: string } | null = null;
async function fetchFont(file: string) {
  const res = await fetch(`/fonts/${file}`);
  if (!res.ok) throw new Error('font');
  const u = new Uint8Array(await res.arrayBuffer());
  if (u[0] !== 0 || u[1] !== 1) throw new Error('font'); // not a TrueType file (e.g. the SPA page)
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function useNoto(pdf: JsPDF) {
  try {
    if (!fontData) fontData = { reg: await fetchFont('NotoSans-Regular.ttf'), bold: await fetchFont('NotoSans-SemiBold.ttf') };
    pdf.addFileToVFS('NotoSans-Regular.ttf', fontData.reg);
    pdf.addFont('NotoSans-Regular.ttf', 'Noto', 'normal');
    pdf.addFileToVFS('NotoSans-SemiBold.ttf', fontData.bold);
    pdf.addFont('NotoSans-SemiBold.ttf', 'Noto', 'bold');
    return true;
  } catch {
    return false;
  }
}

interface Img { data: string; w: number; h: number }
async function loadImage(url?: unknown): Promise<Img | null> {
  if (!url) return null;
  try {
    const src = String(url);
    const data = src.startsWith('data:')
      ? src
      : await fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => new Promise<string>((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result));
        fr.onerror = rej;
        fr.readAsDataURL(b);
      }));
    if (!data.startsWith('data:image/')) return null;
    const img = new Image();
    img.src = data;
    await img.decode();
    return { data, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------------------------
/** One piece of text in a box. `label` = small grey caps heading. */
interface Item { t: unknown; s?: number; b?: boolean; a?: 'left' | 'center' | 'right'; label?: boolean; gap?: number }
interface Box { items: Item[]; logo?: Img | null; minH?: number; fill?: number; vcenter?: boolean }

class Pen {
  constructor(public pdf: JsPDF, public font: string) {}
  use(size: number, bold = false, color = 0) {
    this.pdf.setFont(this.font, bold ? 'bold' : 'normal');
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(color);
  }
  lh(size: number) { return size * PT * 1.25; }
  wrap(text: unknown, width: number, size: number, bold = false): string[] {
    const s = String(text ?? '').trim();
    if (!s) return [];
    this.use(size, bold);
    return s.split('\n').flatMap((part) => (part.trim() ? (this.pdf.splitTextToSize(part.trim(), width) as string[]) : []));
  }
  logoW(b: Box) { return b.logo ? Math.min(15, (b.logo.w / b.logo.h) * 14) + 2 : 0; }
  itemLines(it: Item, width: number) {
    const size = it.label ? LABEL : it.s ?? BODY;
    return this.wrap(it.label ? String(it.t ?? '').toUpperCase() : it.t, width, size, it.label ? true : !!it.b);
  }
  measure(b: Box, w: number) {
    const inner = w - PAD * 2 - this.logoW(b);
    let h = PAD;
    for (const it of b.items) {
      const size = it.label ? LABEL : it.s ?? BODY;
      h += (it.gap ?? 0) + this.itemLines(it, inner).length * this.lh(size);
    }
    h += PAD;
    if (b.logo) h = Math.max(h, 14 + PAD * 2);
    return Math.max(h, b.minH ?? 0);
  }
  draw(b: Box, x: number, y: number, w: number, h: number) {
    const { pdf } = this;
    if (b.fill !== undefined) {
      pdf.setFillColor(b.fill, b.fill, b.fill);
      pdf.rect(x, y, w, h, 'F');
    }
    pdf.setDrawColor(0);
    pdf.setLineWidth(0.25);
    pdf.rect(x, y, w, h);
    const lw = this.logoW(b);
    if (b.logo) {
      const lh = 14;
      const lwImg = Math.min(15, (b.logo.w / b.logo.h) * lh);
      pdf.addImage(b.logo.data, 'PNG', x + w - PAD - lwImg, y + PAD, lwImg, (lwImg * b.logo.h) / b.logo.w);
    }
    const inner = w - PAD * 2 - lw;
    let total = 0;
    if (b.vcenter) for (const it of b.items) total += (it.gap ?? 0) + this.itemLines(it, inner).length * this.lh(it.label ? LABEL : it.s ?? BODY);
    let cy = b.vcenter ? y + (h - total) / 2 : y + PAD;
    for (const it of b.items) {
      const size = it.label ? LABEL : it.s ?? BODY;
      cy += it.gap ?? 0;
      const lines = this.itemLines(it, inner);
      this.use(size, it.label ? true : !!it.b, it.label ? 90 : 0);
      for (const line of lines) {
        const a = it.a ?? 'left';
        const tx = a === 'left' ? x + PAD : a === 'right' ? x + w - PAD - lw : x + (w - lw) / 2;
        pdf.text(line, tx, cy, { baseline: 'top', align: a });
        cy += this.lh(size);
      }
    }
  }
}

const L = (t: string, gap = 0): Item => ({ t, label: true, gap });
const V = (t: unknown, b = false, s?: number, a?: Item['a']): Item => ({ t, b, s, a });

/** Rows of side-by-side boxes; each row as tall as its tallest box. */
function rowHeights(pen: Pen, rows: { boxes: Box[]; widths: number[] }[]) {
  return rows.map((r) => Math.max(...r.boxes.map((b, i) => pen.measure(b, r.widths[i]))));
}
function drawRows(pen: Pen, rows: { boxes: Box[]; widths: number[] }[], x: number, y: number, heights: number[]) {
  rows.forEach((r, ri) => {
    let cx = x;
    r.boxes.forEach((b, i) => { pen.draw(b, cx, y, r.widths[i], heights[ri]); cx += r.widths[i]; });
    y += heights[ri];
  });
  return y;
}
/** Two columns of rows, bottoms lined up (the shorter column's last row is stretched). */
function twoColumns(pen: Pen, x: number, y: number, left: { boxes: Box[]; widths: number[] }[], right: { boxes: Box[]; widths: number[] }[], lw: number) {
  const hl = rowHeights(pen, left);
  const hr = rowHeights(pen, right);
  const sl = hl.reduce((a, b) => a + b, 0);
  const sr = hr.reduce((a, b) => a + b, 0);
  if (sl < sr) hl[hl.length - 1] += sr - sl; else hr[hr.length - 1] += sl - sr;
  drawRows(pen, left, x, y, hl);
  drawRows(pen, right, x + lw, y, hr);
  return y + Math.max(sl, sr);
}

function newPdf(jsPDF: typeof JsPDF) {
  return new jsPDF({ unit: 'mm', format: 'a4', compress: true });
}
function ensureSpace(pdf: JsPDF, y: number, need: number) {
  if (y + need > PAGE_H - M) { pdf.addPage(); return M; }
  return y;
}
function title(pen: Pen, text: string, y: number) {
  pen.draw({ items: [V(text, true, 12.5, 'center')], fill: 238, minH: 9.5, vcenter: true }, M, y, W, 9.5);
  return y + 9.5;
}

interface Prep { lines: ExLine[]; rate: number; cur: string; money: (n: number) => string; t: ReturnType<typeof totalsOf> }
function prep(inv: Row, rupee: boolean): Prep {
  const lines = toLines(inv.lines);
  const rate = rateOf(inv);
  const cur = String(inv.currency ?? 'INR');
  const sym = cur === 'INR' ? (rupee ? '₹' : 'Rs.') : SYMBOL[cur] ?? cur;
  return { lines, rate, cur, money: (n: number) => `${sym} ${amt(n)}`, t: totalsOf(lines, rate) };
}
const tableBase = (font: string) => ({
  theme: 'grid' as const,
  margin: { left: M, right: M, top: M, bottom: M },
  rowPageBreak: 'avoid' as const,
  showHead: 'everyPage' as const,
  styles: { font, fontSize: 7.6, textColor: 0, lineColor: 0, lineWidth: 0.25, cellPadding: { top: 0.9, bottom: 0.9, left: 1.6, right: 1.6 }, valign: 'top' as const, overflow: 'linebreak' as const },
  headStyles: { font, fontStyle: 'bold' as const, fontSize: 6.6, fillColor: 238, textColor: 0, halign: 'center' as const, valign: 'middle' as const },
});

// ---------------------------------------------------------------------------------------------
// Commercial Invoice & Packing List
// ---------------------------------------------------------------------------------------------
async function buildCommercial(inv: Row, safe = false) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = newPdf(jsPDF);
  const noto = safe ? false : await useNoto(pdf);
  const font = noto ? 'Noto' : 'helvetica';
  const pen = new Pen(pdf, font);
  const { lines, rate, cur, t } = prep(inv, noto);
  const r = boxRanges(lines, Number(inv.first_box ?? 1));
  const [exLogo, coLogo] = safe ? [null, null] : await Promise.all([loadImage(inv.exporter_logo), loadImage(inv.consignee_logo)]);

  let y = title(pen, 'TAX INVOICE & PACKING LIST', M);
  const LW = 99, RW = W - LW;
  const half = (w: number) => [w / 2, w / 2];
  const pair = (a: Box, b: Box, w: number) => ({ boxes: [a, b], widths: half(w) });
  const one = (a: Box, w: number) => ({ boxes: [a], widths: [w] });
  const f = (label: string, value: unknown, bold = false): Box => ({ items: [L(label), V(value || ' ', bold)] });

  const left = [
    one({ logo: exLogo, items: [L('Exporter'), V(inv.exporter_name, true, 9.3), V(inv.exporter_address)] }, LW),
    one({ logo: coLogo, items: [L('Consignee'), V(inv.consignee_name, true, 9.3), V(inv.consignee_address), ...(inv.consignee_phone ? [V(`Ph: ${inv.consignee_phone}`)] : [])] }, LW),
    pair(f('Pre-carriage by', inv.pre_carriage), f('Place of receipt', inv.place_of_receipt), LW),
    pair(f('Port of loading', inv.port_of_loading, true), f('Port of discharge', inv.port_of_discharge, true), LW),
    pair(f('Final destination', inv.final_destination, true), f('Country of origin of goods', inv.country_origin, true), LW),
  ];
  const right = [
    pair({ items: [L('Invoice no.'), V(inv.invoice_no, true, 9.5)] }, { items: [L('Invoice date'), V(dmy(inv.invoice_date), true, 9.5)] }, RW),
    pair(f('GST no.', inv.gst_no), f('FSSAI no.', inv.fssai_no), RW),
    pair(f('IE code', inv.ie_code), f('LUT no.', inv.lut_no), RW),
    one(f('Other reference(s)', inv.other_ref), RW),
    one(f('Buyer (if other than consignee)', inv.buyer), RW),
    one(f('Terms of delivery and payment', inv.terms), RW),
    pair({ items: [L('Currency'), V(cur, true), ...(cur !== 'INR' ? [V(`1 ${cur} = ${Number(inv.exchange_rate)} INR`, false, 7)] : [])] }, f('Marks & Nos', inv.marks), RW),
    one({ items: [L('No. & kind of packages'), V(`${qtyFmt(t.boxes)} packages (${r.all})`, true)] }, RW),
  ];
  y = twoColumns(pen, M, y, left, right, LW);

  const hsn = !!inv._hsn; // optional HSN code column
  const withH = <T,>(a: T[], h: T) => (hsn ? [...a.slice(0, 4), h, ...a.slice(4)] : a);
  const per = (l: ExLine) => (l.basis === 'PCS' ? `/pc\n× ${qtyFmt(num(l.pcs))} pcs` : PER[l.basis]);
  const bold = { fontStyle: 'bold' as const, fillColor: 238 };
  autoTable(pdf, {
    ...tableBase(font),
    startY: y,
    head: [withH(['S.No', 'Box No.', 'Description of goods', 'Brand', 'Box / Ctn / Bag', 'Net wt (kg)', 'Gross wt (kg)', `Unit price (${cur})`, `Amount (${cur})`], 'HSN code')],
    body: [
      ...printLines(lines, Number(inv.first_box ?? 1), rate).map((l, i) => withH([String(i + 1), l.box, l.varieties ? `${l.description}\n${l.varieties}` : l.description, l.brand, qtyFmt(num(l.boxes)), wt(num(l.net_kg)), wt(num(l.gross_kg)), `${amt(l.unit)}\n${per(l)}`, amt(l.amount)], l.hsn)),
      [
        { content: 'TOTAL', colSpan: hsn ? 5 : 4, styles: { ...bold, halign: 'right' as const } },
        { content: qtyFmt(t.boxes), styles: { ...bold, halign: 'right' as const } },
        { content: wt(t.net), styles: { ...bold, halign: 'right' as const } },
        { content: wt(t.gross), styles: { ...bold, halign: 'right' as const } },
        { content: '', styles: bold },
        { content: amt(t.amount), styles: { ...bold, halign: 'right' as const } },
      ],
    ],
    // With HSN: every column gives a little room so the description stays wide (total 190 mm either way).
    ...(hsn ? { styles: { ...tableBase(font).styles, fontSize: 7.2, cellPadding: { top: 0.9, bottom: 0.9, left: 1.2, right: 1.2 } } } : {}),
    columnStyles: Object.fromEntries((hsn
      ? [[8, 'center'], [18, 'center'], [47.5, 'left'], [16, 'center'], [14, 'center'], [12, 'right'], [15, 'right'], [15, 'right'], [21, 'right'], [23.5, 'right']]
      : [[9, 'center'], [21, 'center'], [49.5, 'left'], [19, 'center'], [13, 'right'], [16.5, 'right'], [16.5, 'right'], [22, 'right'], [23.5, 'right']]
    ).map(([w, h], i) => [i, { cellWidth: w as number, halign: h as 'left' | 'center' | 'right' }])),
  });
  y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // Amount in words + declaration | totals
  const SW = 62;
  const wordsBox: Box = { items: [L('Amount chargeable (in words)'), V(amountInWords(t.amount, cur), true), L('Declaration', 2), V(inv.declaration)] };
  const totalsH = PAD * 2 + pen.lh(BODY) * 3 + 2 + pen.lh(10.5) + 1;
  const sumH = Math.max(pen.measure(wordsBox, W - SW), totalsH);
  const footH = 20;
  y = ensureSpace(pdf, y, sumH + footH);
  pen.draw(wordsBox, M, y, W - SW, sumH);
  // totals (drawn by hand for two aligned columns)
  pdf.setDrawColor(0); pdf.setLineWidth(0.25); pdf.rect(M + W - SW, y, SW, sumH);
  const tx = M + W - SW + PAD, vx = M + W - PAD;
  let ty = y + PAD;
  for (const [k, v] of [['Total packages', `${qtyFmt(t.boxes)} CTNS`], ['Net weight', `${wt(t.net)} KG`], ['Gross weight', `${wt(t.gross)} KG`]]) {
    pen.use(BODY); pdf.text(k, tx, ty, { baseline: 'top' });
    pen.use(BODY, true); pdf.text(v, vx, ty, { baseline: 'top', align: 'right' });
    ty += pen.lh(BODY);
  }
  ty += 1;
  pdf.line(M + W - SW, ty, M + W, ty);
  ty += 1.5;
  pen.use(BODY, true); pdf.text('Total amount', tx, ty + 0.6, { baseline: 'top' });
  pen.use(10.5, true); pdf.text(`${cur} ${amt(t.amount)}`, vx, ty, { baseline: 'top', align: 'right' });
  y += sumH;

  // Place / date | signature
  pdf.rect(M, y, W - SW, footH);
  pdf.rect(M + W - SW, y, SW, footH);
  pen.use(LABEL, true, 90); pdf.text('PLACE:', M + PAD, y + footH - PAD - pen.lh(BODY) * 2, { baseline: 'top' });
  pdf.text('DATE:', M + PAD, y + footH - PAD - pen.lh(BODY), { baseline: 'top' });
  pen.use(BODY); pdf.text(String(inv.ew_loading || inv.port_of_loading || ''), M + PAD + 11, y + footH - PAD - pen.lh(BODY) * 2 - 0.3, { baseline: 'top' });
  pdf.text(dmy(inv.invoice_date), M + PAD + 11, y + footH - PAD - pen.lh(BODY) - 0.3, { baseline: 'top' });
  pen.use(BODY, true); pdf.text(`For ${inv.signatory || inv.exporter_name || ''}`, M + W - PAD, y + PAD, { baseline: 'top', align: 'right' });
  pdf.line(M + W - SW + 4, y + footH - 7, M + W - 4, y + footH - 7);
  pen.use(BODY); pdf.text('Authorised Signatory', M + W - SW / 2, y + footH - 6, { baseline: 'top', align: 'center' });
  return pdf;
}

// ---------------------------------------------------------------------------------------------
// E-way Bill Invoice
// ---------------------------------------------------------------------------------------------
async function buildEway(inv: Row, safe = false) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = newPdf(jsPDF);
  const noto = safe ? false : await useNoto(pdf);
  const font = noto ? 'Noto' : 'helvetica';
  const pen = new Pen(pdf, font);
  const { lines, rate, cur, money, t } = prep(inv, noto);
  const [exLogo, coLogo] = safe ? [null, null] : await Promise.all([loadImage(inv.exporter_logo), loadImage(inv.consignee_logo)]);
  const fy = (() => { const [a, b] = finYear(String(inv.invoice_date)).split('-'); return `20${a}-${b}`; })();

  let y = title(pen, 'COMMERCIAL INVOICE (Original)', M);
  const C1 = 36, C2 = 36, C3 = 65, C4 = 53;
  const A = C1 + C2;

  /** One row: a box on the left, then stacks of boxes (stretched to the row height). */
  const stackRow = (first: Box, stacks: Box[][], widths: number[]) => {
    const hFirst = pen.measure(first, A);
    const stackH = stacks.map((s, i) => s.map((b) => pen.measure(b, widths[i])));
    const h = Math.max(hFirst, ...stackH.map((s) => s.reduce((a, b) => a + b, 0)));
    pen.draw(first, M, y, A, h);
    let x = M + A;
    stacks.forEach((s, i) => {
      let sy = y;
      s.forEach((b, j) => {
        const bh = j === s.length - 1 ? y + h - sy : stackH[i][j];
        pen.draw(b, x, sy, widths[i], bh);
        sy += bh;
      });
      x += widths[i];
    });
    y += h;
  };
  const contact = [inv.exporter_phone && `Phone No: ${inv.exporter_phone}`, inv.exporter_email && `Email: ${inv.exporter_email}`].filter(Boolean).join(', ');
  stackRow(
    { logo: exLogo, items: [L('Invoice From'), V(inv.exporter_name, true, 9.3), V(inv.exporter_address), ...(contact ? [V(contact, false, 7)] : [])] },
    [
      [{ items: [L('Invoice Number'), V(inv.invoice_no, true)] }, { items: [L('Delivery Note'), V(inv.delivery_note || inv.invoice_no)] }, { items: [V(`GST NO: ${inv.gst_no ?? ''}`, true), V(`IE CODE: ${inv.ie_code ?? ''}`)] }],
      [{ items: [L('Invoice Date'), V(dmy(inv.invoice_date), true)] }, { items: [V(`Freight Term: ${inv.freight_term ?? ''}`), V(`FSSAI: ${inv.fssai_no ?? ''}`), V(`LUT No: ${inv.lut_no ?? ''}`, true), V(`Date: ${fy}`), ...(inv.ewb_no ? [V(`E-way Bill No: ${inv.ewb_no}`, true)] : []), ...(inv.ewb_valid_upto ? [V(`Valid upto: ${dmy(inv.ewb_valid_upto)}`)] : []), ...(inv.vehicle_no ? [V(`Vehicle No: ${inv.vehicle_no}`)] : [])] }],
    ],
    [C3, C4],
  );
  stackRow(
    { logo: coLogo, items: [L('Consignee'), V(inv.consignee_name, true, 9.3), V(inv.consignee_address), ...(inv.consignee_reg_no ? [V(`Co.Regn.no: ${inv.consignee_reg_no}`)] : []), ...(inv.consignee_phone ? [V(`HP: ${inv.consignee_phone}`)] : [])] },
    [
      [{ items: [L('Place of Dispatch:'), V(inv.dispatch_from || ' '), L('Place of Delivery:', 1.5), V(inv.deliver_to || ' ')] }],
      [{ items: [L('Country of Origin'), V(inv.country_origin, true)] }, { items: [L('Country of Final Destination'), V(inv.final_destination, true)] }],
    ],
    [C3, C4],
  );
  // Shipment rows (currency spans both)
  const r3: [Box, number][] = [[{ items: [L('Pre-Carriage by'), V(inv.pre_carriage || ' ')] }, C1], [{ items: [L('Vessel / Voyage No'), V(inv.vessel_voyage || ' ')] }, C2], [{ items: [L('Terms of Delivery and Payments'), V(inv.terms, true, BODY, 'center')] }, C3]];
  const r4: [Box, number][] = [[{ items: [L('Place of Loading'), V(inv.ew_loading, true)] }, C1], [{ items: [L('Place of Discharge'), V(inv.ew_discharge, true)] }, C2], [{ items: [{ t: 'Final Destination', label: true, a: 'center' }, V(inv.ew_destination, false, BODY, 'center')] }, C3]];
  const h3 = Math.max(...r3.map(([b, w]) => pen.measure(b, w)));
  const h4 = Math.max(...r4.map(([b, w]) => pen.measure(b, w)));
  let x = M;
  for (const [b, w] of r3) { pen.draw(b, x, y, w, h3); x += w; }
  x = M;
  for (const [b, w] of r4) { pen.draw(b, x, y + h3, w, h4); x += w; }
  pen.draw({ vcenter: true, items: [V(`CURRENCY     ${cur}`, true, BODY, 'center'), ...(cur !== 'INR' ? [V(`1 ${cur} = ${Number(inv.exchange_rate)} INR`, false, 7, 'center')] : [])] }, M + C1 + C2 + C3, y, C4, h3 + h4);
  y += h3 + h4;

  const big = { fontSize: 10, halign: 'right' as const };
  autoTable(pdf, {
    ...tableBase(font),
    startY: y,
    head: [['S.No', 'Description of Product', 'Qty', 'Unit', 'Unit Rate', 'Total']],
    body: [
      ...printLines(lines, Number(inv.first_box ?? 1), rate).map((l, i) => [String(i + 1), l.varieties ? `${l.description}\n${l.varieties}` : l.description, qtyFmt(ewQty(l)), EW_UNIT[l.basis], money(l.unit), money(l.amount)]),
      ...Array.from({ length: Math.max(0, 3 - printLines(lines, Number(inv.first_box ?? 1), rate).length) }, () => ['', '', '', '', '', '']),
      [{ content: 'Total Invoice Amount', colSpan: 5, styles: big }, { content: money(t.amount), styles: { ...big, fontStyle: 'bold' as const } }],
      [{ content: 'Total no of box', colSpan: 5, styles: big }, { content: qtyFmt(t.boxes), styles: { ...big, fontStyle: 'bold' as const } }],
      [{ content: 'E & O.E', colSpan: 6, styles: { halign: 'right' as const, fontSize: 7.5 } }],
    ],
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 90 }, 2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 16, halign: 'center' }, 4: { cellWidth: 24, halign: 'right' }, 5: { cellWidth: 30, halign: 'right' },
    },
  });
  y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // Bank details
  const bank: [string, unknown][] = [['Bank Name', inv.bank_name], ['Beneficiary Name', inv.bank_beneficiary || inv.exporter_name], ['A/C No.', inv.bank_account], ['Branch and IFSC Code', inv.bank_branch_ifsc]];
  const bankH = PAD * 2 + pen.lh(BODY) * 5;
  const decl: Box = { items: [V('Declaration'), V(inv.declaration)] };
  const declH = pen.measure(decl, W);
  const bottomH = 17;
  y = ensureSpace(pdf, y, bankH + declH + bottomH);
  pdf.setDrawColor(0); pdf.setLineWidth(0.25); pdf.rect(M, y, W, bankH);
  let by = y + PAD;
  pen.use(BODY); pdf.text('Form to Receive:', M + PAD, by, { baseline: 'top' });
  pdf.text(`GSTIN: ${inv.gst_no ?? ''}`, M + PAD, by + pen.lh(BODY), { baseline: 'top' });
  const bx = M + 57, vx = M + 100;
  pen.use(BODY, true); pdf.text("Company's Bank Detail", bx, by, { baseline: 'top' });
  for (const [k, v] of bank) {
    by += pen.lh(BODY);
    pen.use(BODY); pdf.text(k, bx, by, { baseline: 'top' });
    pdf.text(`: ${v ?? ''}`, vx, by, { baseline: 'top' });
  }
  y += bankH;
  pen.draw(decl, M, y, W, declH);
  y += declH;

  const LW = 57;
  pdf.rect(M, y, LW, bottomH);
  pdf.rect(M + LW, y, W - LW, bottomH);
  const tl: [string, string][] = [['Total Number of Box: ', qtyFmt(t.boxes)], ['Total GRS. Weight: ', `${wt(t.gross)} KGS`], ['Total Net Weight: ', `${wt(t.net)} KGS`]];
  let ly = y + PAD + 1;
  for (const [k, v] of tl) {
    pen.use(BODY); const kw = pdf.getTextWidth(k);
    pen.use(BODY, true); const vw = pdf.getTextWidth(v);
    const sx = M + (LW - kw - vw) / 2;
    pen.use(BODY); pdf.text(k, sx, ly, { baseline: 'top' });
    pen.use(BODY, true); pdf.text(v, sx + kw, ly, { baseline: 'top' });
    ly += pen.lh(BODY);
  }
  pen.use(BODY); pdf.text(`For ${inv.signatory || inv.exporter_name || ''}`, M + W - PAD, y + PAD, { baseline: 'top', align: 'right' });
  pdf.text('Authorised Signatory', M + W - PAD, y + bottomH - PAD - pen.lh(BODY), { baseline: 'top', align: 'right' });
  return pdf;
}

type Kind = 'CI' | 'EWAY';
/** Build the PDF; if anything fails (font / logo / unusual data) try again in a plain version. */
async function build(inv: Row, kind: Kind) {
  try {
    return kind === 'CI' ? await buildCommercial(inv) : await buildEway(inv);
  } catch (e) {
    console.error('Invoice PDF failed, trying the plain version', e);
    try {
      return kind === 'CI' ? await buildCommercial(inv, true) : await buildEway(inv, true);
    } catch (e2) {
      console.error('Plain invoice PDF failed', e2);
      throw new Error((e as Error)?.message || 'PDF could not be created');
    }
  }
}
const fileName = (inv: Row, kind: Kind) => {
  const base = String(inv.invoice_no ?? 'invoice').replace(/[^\w-]+/g, '_');
  return kind === 'CI' ? `${base}_Invoice_PackingList.pdf` : `${base}_EwayBill_Invoice.pdf`;
};

/** Build and save the PDF. kind: 'CI' (invoice & packing list) | 'EWAY'. */
export async function downloadExportInvoicePdf(inv: Row, kind: Kind) {
  const pdf = await build(inv, kind);
  const blob = pdf.output('blob');
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(inv, kind);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    window.open(url, '_blank');                 // download blocked: open the PDF instead
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Print exactly the same A4 PDF (no browser page layout involved). */
export async function printExportInvoicePdf(inv: Row, kind: Kind) {
  const pdf = await build(inv, kind);
  pdf.autoPrint();
  const url = URL.createObjectURL(pdf.output('blob'));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => {
    try { frame.contentWindow?.focus(); frame.contentWindow?.print(); }
    catch { window.open(url, '_blank'); }
  };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
}

/** For tests: the PDF as an ArrayBuffer. */
export async function exportInvoicePdfBytes(inv: Row, kind: Kind) {
  return (await build(inv, kind)).output('arraybuffer');
}

/** Embedded Noto Sans (₹) for other PDFs. */
export const loadNotoFont = useNoto;
