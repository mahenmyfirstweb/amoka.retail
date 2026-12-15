/**
 * Customer tax invoice PDF (A4) in Star Lucents Pte Ltd's own layout:
 * logo + name, "ORIGINAL INVOICE", details box (date, invoice no, customer ID, terms, bank, PayNow UEN),
 * Bill To bar, Subject / Cargo band, Item | Description | Tax | Amount, totals with "GST 9% Only ST Items",
 * advance payment, balance outstanding, signature stamp.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import type { Row } from '../../lib/data';

const NAVY: [number, number, number] = [47, 62, 110];
const TEAL: [number, number, number] = [0, 128, 128];
const TITLE: [number, number, number] = [122, 132, 196];
const BAND: [number, number, number] = [255, 229, 153];
const M = 12;            // margin
const R = 198;           // right edge
const sgdFmt = (v: unknown) => `SGD ${Number(v ?? 0).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dmy = (d: unknown) => { const s = String(d ?? '').slice(0, 10); const [y, m, dd] = s.split('-'); return y && m && dd ? `${dd}/${m}/${y}` : ''; };
/** Payment terms as printed: 0 days = COD. */
export const termsText = (d: unknown) => (Number(d ?? 0) > 0 ? `${Number(d)} days` : 'COD');
/** Discount is stored as a minus line with this description (it lowers the GST base of its tax code). */
export const DISC_LABEL = 'Less: Discount';
export const isDiscLine = (l: Row) => String(l.description ?? '').startsWith(DISC_LABEL) && Number(l.amount) < 0;
/** Item lines and the discount (positive number) of an invoice. */
export const splitDiscount = (lines: Row[]) => ({ items: lines.filter((l) => !isDiscLine(l)), discount: Math.round(lines.filter(isDiscLine).reduce((s, l) => s - Number(l.amount), 0) * 100) / 100 });
export const TAX_NAMES: Record<string, string> = { ST: 'Standard-rated, GST charged', ZR: 'Zero-rated (0%)', ES: 'Exempt', NT: 'Not taxable / no GST' };

interface Img { data: string; w: number; h: number }
const fmt = (i: Img) => (/^data:image\/jpe?g/.test(i.data) ? 'JPEG' : 'PNG');
async function loadImage(url?: unknown): Promise<Img | null> {
  if (!url) return null;
  try {
    const src = String(url);
    const data = src.startsWith('data:') ? src : await fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => new Promise<string>((res, rej) => {
      const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(b);
    }));
    if (!data.startsWith('data:image/')) return null;
    const img = new Image(); img.src = data; await img.decode();
    return { data, w: img.naturalWidth, h: img.naturalHeight };
  } catch { return null; }
}

/** inv: sg_invoices row + lines[]; co: companies row. */
async function build(inv: Row, co: Row) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf: JsPDF = new jsPDF({ unit: 'mm', format: 'a4' });
  const [logo, sign] = await Promise.all([loadImage(co.logo_url), loadImage(co.signature_url)]);
  const text = (t: string, x: number, y: number, size = 9, bold = false, color: [number, number, number] | number = 0, align: 'left' | 'right' | 'center' = 'left') => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size);
    if (Array.isArray(color)) pdf.setTextColor(...color); else pdf.setTextColor(color);
    pdf.text(t, x, y, { align });
  };

  // ---- heading
  let x = M;
  if (logo) { const h = 15, w = Math.min(22, (logo.w / logo.h) * h); pdf.addImage(logo.data, fmt(logo), M, 8, w, h); x = M + w + 3; }
  text(String(co.name ?? '').replace(/PTE LTD$/i, 'PTE. LTD.'), x, 19, 17, true, TEAL);
  text('ORIGINAL INVOICE', R - 4, 31, 17, true, TITLE, 'right');

  // ---- company details (left)
  let y = 33;
  const left = [co.reg_no ? `Co Reg No. ${co.reg_no}` : '', ...String(co.address ?? '').split('\n'), co.phone ? `Phone: ${co.phone}` : '', co.email ? `Email: ${co.email}` : '']
    .filter(Boolean);
  for (const l of left) { text(l, M, y, 8.5); y += 4.6; }
  if (co.gst_reg_no && co.gst_reg_no !== co.reg_no) { text(`GST Reg No. ${co.gst_reg_no}`, M, y, 8.5); y += 4.6; }

  // ---- details box (right)
  const rows: [string, string][] = [
    ['DATE:', dmy(inv.inv_date)], ['Invoice No', String(inv.invoice_no ?? '')], ['Customer ID', String(inv.cust_code ?? '')],
    ['Terms', termsText(inv.terms_days)],
  ];
  if (co.bank_account) rows.push([`${String(co.bank_name ?? 'Bank').replace(/ bank$/i, '')} Bank ACC`, String(co.bank_account)]);
  if (co.paynow) rows.push(['Paynow UEN', String(co.paynow)]);
  let ry = 34;
  pdf.setDrawColor(0); pdf.setLineWidth(0.25);
  for (const [k, v] of rows) {
    text(k, 135, ry + 3.6, 8.5);
    pdf.rect(160, ry, R - 160, 5);
    text(v, (160 + R) / 2, ry + 3.6, 8.5, false, 0, 'center');
    ry += 5;
  }
  y = Math.max(y, ry) + 4;

  // ---- bill to
  pdf.setFillColor(...NAVY); pdf.rect(M, y, 70, 5.5, 'F');
  text('Bill To:', M + 1.5, y + 4, 9.5, true, 255);
  y += 9.5;
  text(String(inv.cust_name ?? ''), M, y, 8.5);
  const by = y;
  if (inv.cust_uen) { y += 4.6; text(`UEN: ${inv.cust_uen}`, M, y, 8.5); }
  for (const l of String(inv.cust_address ?? '').split('\n').filter(Boolean)) { y += 4.6; text(l, M, y, 8.5); }
  text(`Phone:${inv.cust_phone ?? ''}`, 120, by + 4.6, 8.5);
  text(`Email:${inv.cust_email ?? ''}`, 120, by + 9.2, 8.5);
  y = Math.max(y, by + 9.2) + 6;

  // ---- subject band
  if (inv.subject || inv.cargo || inv.container_no) {
    const parts = [inv.subject ? `Subject:${inv.subject}` : '', inv.cargo ? `Cargo : ${inv.cargo}` : '', inv.container_no ? `Container : ${inv.container_no}` : ''].filter(Boolean);
    const h = 3 + parts.length * 5.4;
    pdf.setFillColor(...BAND); pdf.rect(M, y, R - M, h, 'F');
    parts.forEach((p, i) => text(p, i === 0 ? M + 1.5 : M + 37, y + 5 + i * 5.4, 10.5, true));
    y += h;
  }

  // ---- lines
  const { items: lines, discount } = splitDiscount((inv.lines ?? []) as Row[]);
  const body: string[][] = [];
  lines.forEach((l, i) => {
    const [first, ...more] = String(l.description ?? '').split('\n');
    body.push([String(i + 1), first, String(l.tax_code ?? ''), sgdFmt(l.amount)]);
    for (const m of more) body.push(['', m, '', '']);
    if (i < lines.length - 1) body.push(['', '', '', '']);
  });
  while (body.length < 10) body.push(['', '', '', '']);
  const paid = Number(inv.paid ?? 0), total = Number(inv.total ?? 0);
  const foot: [string, string, boolean][] = [
    ['SubTotal', sgdFmt(Number(inv.subtotal ?? 0) + discount), false],
    ...(discount ? [['Less: Discount', `- ${sgdFmt(discount)}`, false] as [string, string, boolean]] : []),
    [`GST ${Number(inv.gst_rate ?? 9)}% Only ST Items`, sgdFmt(inv.gst), true],
    ['Total Amount', sgdFmt(total), true],
    ['Advance Payment', sgdFmt(paid), false],
    ['Balance Outstanding', sgdFmt(total - paid), true],
  ];
  autoTable(pdf, {
    startY: y,
    margin: { left: M, right: 210 - R },
    head: [['Item', 'DESCRIPTION', 'Tax', 'Amount']],
    body: [...body, ...foot.map(([k, v]) => ['', k, '', v])],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 1, bottom: 1, left: 1.5, right: 1.5 }, lineColor: 0, lineWidth: 0.2, textColor: 0, minCellHeight: 5 },
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 104 }, 2: { cellWidth: 22, halign: 'center' }, 3: { halign: 'center' } },
    didParseCell: (d) => {
      if (d.section !== 'body') return;
      const fi = d.row.index - body.length;
      if (fi < 0) return;
      if (d.column.index === 0) { d.cell.colSpan = 3; d.cell.text = [foot[fi][0]]; d.cell.styles.halign = 'right'; d.cell.styles.fontStyle = foot[fi][2] ? 'bold' : 'normal'; }
      d.cell.styles.fillColor = [242, 242, 242];
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY ?? y) + 5;

  // ---- tax code key + notes
  const used = [...new Set(lines.map((l) => String(l.tax_code)))];
  text(used.map((c) => `${c} = ${c === 'ST' ? `${TAX_NAMES.ST} ${Number(inv.gst_rate ?? 9)}%` : TAX_NAMES[c]}`).join('   ·   '), M, y, 7, false, 90);
  y += 5;
  if (inv.notes) {
    for (const l of pdf.splitTextToSize(String(inv.notes), R - M) as string[]) { text(l, M, y, 8.5); y += 4.4; }
  }
  // company footer note (Finance Settings), on every invoice
  if (co.inv_footer) {
    y += 2;
    for (const l of String(co.inv_footer).split('\n')) {
      for (const w of (l.trim() ? pdf.splitTextToSize(l.trim(), R - M) : ['']) as string[]) { text(w, M, y, 8.5); y += 4.4; }
    }
  }

  // ---- signature
  y = Math.max(y + 8, 240);
  if (y > 270) { pdf.addPage(); y = 30; }
  text('Thanks & Regards', M, y, 8.5);
  if (sign) { const h = 16, w = Math.min(45, (sign.w / sign.h) * h); pdf.addImage(sign.data, fmt(sign), M, y + 1.5, w, h); }
  else { pdf.setDrawColor(0); pdf.line(M, y + 15, M + 45, y + 15); text('Authorized Signature', M, y + 19, 7.5, false, 90); }
  text(`Name:${co.signatory_name ?? ''}`, M, y + 23, 8.5);
  text(`Date:${dmy(inv.inv_date)}`, M, y + 27.5, 8.5);
  if (inv.status === 'VOID') { text('VOID', 105, 150, 80, true, [230, 120, 120], 'center'); }
  return pdf;
}

const fileName = (inv: Row) => `${String(inv.invoice_no ?? 'invoice').replace(/[^\w-]+/g, '_')}.pdf`;

export async function downloadSlInvoice(inv: Row, co: Row) {
  const pdf = await build(inv, co);
  const url = URL.createObjectURL(pdf.output('blob'));
  try { const a = document.createElement('a'); a.href = url; a.download = fileName(inv); document.body.appendChild(a); a.click(); a.remove(); }
  catch { window.open(url, '_blank'); }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function printSlInvoice(inv: Row, co: Row) {
  const pdf = await build(inv, co);
  pdf.autoPrint();
  const url = URL.createObjectURL(pdf.output('blob'));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
}

/** For tests. */
export async function slInvoicePdfBytes(inv: Row, co: Row) { return (await build(inv, co)).output('arraybuffer'); }

// ---------------------------------------------------------------------------------------------
// Payment receipt (one payment on a customer invoice)
// ---------------------------------------------------------------------------------------------
/** Receipt number shown for a payment (no separate numbering in the database). */
export const receiptNo = (p: Row) => `RC${String(p.id ?? '').padStart(5, '0')}`;

/** pay: sg_invoice_payments row (+ acc.name); inv: its sg_invoices row; co: company. */
async function buildReceipt(pay: Row, inv: Row, co: Row) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf: JsPDF = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' });
  const W = 210, MM = 10, RR = W - MM;
  const [logo, sign] = await Promise.all([loadImage(co.logo_url), loadImage(co.signature_url)]);
  const text = (t: string, x: number, y: number, size = 9, bold = false, color: [number, number, number] | number = 0, align: 'left' | 'right' | 'center' = 'left') => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size);
    if (Array.isArray(color)) pdf.setTextColor(...color); else pdf.setTextColor(color);
    pdf.text(t, x, y, { align });
  };
  let x = MM;
  if (logo) { const h = 12, w = Math.min(18, (logo.w / logo.h) * h); pdf.addImage(logo.data, fmt(logo), MM, 7, w, h); x = MM + w + 3; }
  text(String(co.name ?? '').replace(/PTE LTD$/i, 'PTE. LTD.'), x, 15, 14, true, TEAL);
  const sub = [co.reg_no ? `Co Reg No. ${co.reg_no}` : '', co.gst_reg_no && co.gst_reg_no !== co.reg_no ? `GST Reg No. ${co.gst_reg_no}` : '', co.phone ? `Phone: ${co.phone}` : ''].filter(Boolean).join('   ·   ');
  text(sub, x, 20, 7.5, false, 90);
  text('OFFICIAL RECEIPT', RR, 15, 15, true, TITLE, 'right');
  pdf.setDrawColor(...NAVY); pdf.setLineWidth(0.5); pdf.line(MM, 25, RR, 25);

  const total = Number(inv.total ?? 0), paidAll = Number(inv.paid ?? 0);
  const rows: [string, string][] = [
    ['Receipt No', receiptNo(pay)], ['Date', dmy(pay.pay_date)],
    ['Received from', `${inv.cust_name ?? ''}${inv.cust_code ? ` (Customer ID ${inv.cust_code})` : ''}`],
    ['Amount', sgdFmt(pay.amount)],
    ['Being payment for', `Invoice ${inv.invoice_no ?? ''} dated ${dmy(inv.inv_date)}${inv.subject ? ` · ${inv.subject}` : ''}`],
    ['Paid by', `${pay.acc?.name ?? ''}${pay.reference ? ` · Ref: ${pay.reference}` : ''}`],
  ];
  autoTable(pdf, {
    startY: 30, margin: { left: MM, right: MM }, theme: 'grid', body: rows,
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2, lineColor: 180, lineWidth: 0.2, textColor: 0 },
    columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold', fillColor: [242, 242, 242] } },
    didParseCell: (d) => { if (d.row.index === 3 && d.column.index === 1) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fontSize = 12; } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let y = ((pdf as any).lastAutoTable?.finalY ?? 80) + 6;
  text(`Invoice total ${sgdFmt(total)}   ·   Received to date ${sgdFmt(paidAll)}   ·   Balance outstanding ${sgdFmt(total - paidAll)}`, MM, y, 8.5, false, 60);
  y += 8;
  if (sign) { const h = 14, w = Math.min(40, (sign.w / sign.h) * h); pdf.addImage(sign.data, fmt(sign), RR - 50, y, w, h); }
  pdf.setDrawColor(0); pdf.setLineWidth(0.2); pdf.line(RR - 55, y + 16, RR, y + 16);
  text(`For ${co.name ?? ''}`, RR - 27.5, y + 20, 8, false, 60, 'center');
  text('Authorised Signature', RR - 27.5, y + 24, 7.5, false, 90, 'center');
  text('This is a receipt for the payment above.', MM, y + 24, 7.5, false, 120);
  return pdf;
}
export async function downloadSlReceipt(pay: Row, inv: Row, co: Row) {
  const pdf = await buildReceipt(pay, inv, co);
  pdf.save(`Receipt_${receiptNo(pay)}_${String(inv.invoice_no ?? '').replace(/[^\w-]+/g, '_')}.pdf`);
}
export async function printSlReceipt(pay: Row, inv: Row, co: Row) {
  const pdf = await buildReceipt(pay, inv, co);
  pdf.autoPrint();
  const url = URL.createObjectURL(pdf.output('blob'));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
}
