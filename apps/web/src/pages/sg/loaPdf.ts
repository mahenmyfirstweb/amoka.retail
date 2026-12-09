/**
 * LOA — authorisation letter on the company letterhead (A4):
 * logo + name + Co.Regn.no, date, carrier / attn / RE, vessel & voyage, BL no, container no,
 * release to the authorised hauler (name, UEN), signature & stamp, address footer.
 */
import type { jsPDF as JsPDF } from 'jspdf';
import type { Row } from '../../lib/data';

const TEAL: [number, number, number] = [0, 128, 128];
const M = 22, R = 188, CX = 105;
export const dmy = (d: unknown) => { const s = String(d ?? '').slice(0, 10); const [y, m, dd] = s.split('-'); return y && m && dd ? `${dd}/${m}/${y}` : ''; };
export const coName = (co: Row) => String(co.name ?? '').replace(/\s*PTE\.?\s*LTD\.?$/i, ' PTE. LTD.');
export const containersOf = (s: unknown) => String(s ?? '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
export const DEFAULT_BODY = 'Please release above mentioned consignment to our authorized hauler.';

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

async function build(loa: Row, co: Row) {
  const { jsPDF } = await import('jspdf');
  const pdf: JsPDF = new jsPDF({ unit: 'mm', format: 'a4' });
  const [logo, sign] = await Promise.all([loadImage(co.logo_url), loadImage(co.signature_url)]);
  const text = (t: string, x: number, y: number, size = 11, bold = false, color: [number, number, number] | number = 0, align: 'left' | 'right' | 'center' = 'left') => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size);
    if (Array.isArray(color)) pdf.setTextColor(...color); else pdf.setTextColor(color);
    pdf.text(t, x, y, { align });
  };
  const name = coName(co);

  // ---- letterhead: logo + name, Co.Regn.no under the name (centred as a group)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(19);
  const nameW = pdf.getTextWidth(name);
  const lh = 20, lw = logo ? Math.min(26, (logo.w / logo.h) * lh) : 0;
  const gx = CX - (lw + (logo ? 4 : 0) + nameW) / 2;
  if (logo) pdf.addImage(logo.data, fmt(logo), gx, 10, lw, lh);
  const nx = gx + lw + (logo ? 4 : 0);
  text(name, nx, 23, 19, true, TEAL);
  if (co.reg_no) text(`Co.Regn.no:${co.reg_no}`, nx + nameW, 29, 9, false, 40, 'right');
  pdf.setDrawColor(...TEAL); pdf.setLineWidth(0.6); pdf.line(M, 35, R, 35);

  // ---- date, carrier, attn, re
  let y = 50;
  text('Date:', M, y, 11); text(dmy(loa.letter_date), M + 12, y, 11, true);
  y += 16;
  const head: [string, string, boolean][] = [['Carrier:', String(loa.carrier ?? ''), true], ['Attn:', String(loa.attn ?? ''), false], ['RE:', String(loa.subject ?? 'AUTHORISATION LETTER'), false]];
  for (const [k, v, b] of head) { text(k, M, y, 11); text(v, M + 28, y, 11, b); y += 7; }

  // ---- shipment details
  y += 14;
  const cons = containersOf(loa.container_no);
  const rows: [string, string[]][] = [
    ['VESSEL NAME & VOYAGE NO', [String(loa.vessel_voyage ?? '')]],
    ['BL NO', [String(loa.bl_no ?? '')]],
    [cons.length > 1 ? 'CONTAINER NOS' : 'CONTAINER NO', cons.length ? cons : ['']],
  ];
  for (const [k, vals] of rows) {
    text(k, M, y, 11, true);
    vals.forEach((v, i) => { text(i === 0 ? ':' : '', M + 70, y + i * 6.5, 11, true); text(v, M + 74, y + i * 6.5, 11); });
    y += 9 + (vals.length - 1) * 6.5;
  }

  // ---- release request
  y += 8;
  const body = pdf.splitTextToSize(String(loa.body || DEFAULT_BODY), R - M) as string[];
  body.forEach((l) => { text(l, M, y, 11.5); y += 6; });
  text(`NAME: ${String(loa.hauler_name ?? '').toUpperCase()}`, M, y, 11.5, true); y += 6;
  if (loa.hauler_uen) { text(`UEN: ${String(loa.hauler_uen).toUpperCase()}`, M, y, 11.5, true); y += 6; }

  // ---- sign-off
  y += 16;
  text('Yours Truly,', M, y, 10.5);
  y += 16;
  text('For ', M, y, 10.5);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10.5);
  text(name, M + pdf.getTextWidth('For '), y, 10.5, true);
  y += 3;
  if (sign) {
    const h = 30, w = Math.min(75, (sign.w / sign.h) * h);
    pdf.addImage(sign.data, fmt(sign), M, y, w, h);
    y += h + 2;
  } else y += 24;
  pdf.setDrawColor(120); pdf.setLineWidth(0.2); pdf.line(M, y, M + 60, y);
  if (co.signatory_name) { text(String(co.signatory_name), M, y + 5, 10, true); text('Authorized Signature', M, y + 10, 9.5, false, 60); }
  else text('Authorized Signature', M, y + 5, 9.5, false, 60);

  // ---- footer: address, phone, web
  const addr = String(co.address ?? '').split('\n').map((s) => s.trim()).filter(Boolean).join(', ');
  const contact = [co.phone && `Phone: ${co.phone}`, co.email && `Email: ${co.email}`, co.website && `Web: ${co.website}`].filter(Boolean).join('   ');
  pdf.setDrawColor(...TEAL); pdf.setLineWidth(0.4); pdf.line(M, 276, R, 276);
  if (addr) text(addr, CX, 282, 9.5, false, 40, 'center');
  if (contact) text(contact, CX, 287.5, 9.5, false, 40, 'center');
  return pdf;
}

const fileName = (loa: Row) => `LOA_${String(containersOf(loa.container_no)[0] || loa.doc_no).replace(/[^A-Za-z0-9-]+/g, '_')}.pdf`;
export async function downloadLoa(loa: Row, co: Row) { (await build(loa, co)).save(fileName(loa)); }
export async function printLoa(loa: Row, co: Row) {
  const pdf = await build(loa, co);
  pdf.autoPrint();
  const url = URL.createObjectURL(pdf.output('blob'));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
}
export async function loaPdfBytes(loa: Row, co: Row) { return (await build(loa, co)).output('arraybuffer'); }
