/**
 * Thermal receipt printing.
 *  - Bluetooth (BLE) ESC/POS printers through Web Bluetooth (Chrome on Android / desktop).
 *  - Fallback: normal print dialog (Android print service, AirPrint, RawBT, etc.).
 */

// Common BLE "serial" services used by 58/80mm thermal printers.
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

let device: BluetoothDevice | null = null;
let characteristic: BluetoothRemoteGATTCharacteristic | null = null;

export const bluetoothSupported = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;
export const printerName = () => device?.name ?? localStorage.getItem('amoka.sales.printerName');
/** 80mm is the default; 58mm can be chosen in More. */
export const paperWidth = (): Paper => (localStorage.getItem('amoka.sales.paper') === '58' ? 58 : 80);
export const setPaperWidth = (w: Paper) => localStorage.setItem('amoka.sales.paper', String(w));

async function findWritable(server: BluetoothRemoteGATTServer) {
  for (const uuid of SERVICES) {
    try {
      const svc = await server.getPrimaryService(uuid);
      for (const ch of await svc.getCharacteristics()) {
        if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
      }
    } catch {
      /* service not on this printer */
    }
  }
  throw new Error('This printer does not expose a BLE print service. Use "System print" instead.');
}

/** Forget the paired printer: printing then uses the phone's print screen (e.g. RawBT / Android print). */
export function forgetPrinter() {
  try { device?.gatt?.disconnect(); } catch { /* ignore */ }
  device = null;
  characteristic = null;
  localStorage.removeItem('amoka.sales.printerName');
}

export async function connectPrinter() {
  if (!bluetoothSupported()) throw new Error('NO_WEB_BLUETOOTH');
  if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) throw new Error('BLUETOOTH_OFF');
  device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
  const server = await device.gatt!.connect();
  characteristic = await findWritable(server);
  localStorage.setItem('amoka.sales.printerName', device.name ?? 'Printer');
  return device.name ?? 'Printer';
}

async function ensureConnected() {
  if (characteristic && device?.gatt?.connected) return;
  if (device?.gatt) {
    const server = await device.gatt.connect();
    characteristic = await findWritable(server);
    return;
  }
  await connectPrinter();
}

// ---------- printing / PDF / WhatsApp (layouts are shared with the admin portal) ----------
import { supabase } from './supabase';
import {
  invoiceLayout, paymentLayout, statementLayout, toEscPos, toHtml, printHtml, toPdf, downloadBlob, shareToWhatsApp, shareMessage,
  type InvoiceData, type PaymentReceiptData, type StatementData, type PLine, type Paper, type Row,
} from '../../../../packages/shared/receipts';
export { printDate, printDateTime, loadPaymentReceipt, invoiceDataFromDoc } from '../../../../packages/shared/receipts';
export type { InvoiceData, PaymentReceiptData, StatementData };
/** @deprecated name kept for older screens */
export type ReceiptData = InvoiceData;

const logoOf = (s: Row | null) => s?.logo_url || `${location.origin}/logo.png`;

export async function printBluetooth(data: Uint8Array) {
  await ensureConnected();
  const chunk = 180;
  for (let i = 0; i < data.length; i += chunk) {
    const part = data.slice(i, i + chunk);
    if (characteristic!.properties.writeWithoutResponse) await characteristic!.writeValueWithoutResponse(part);
    else await characteristic!.writeValue(part);
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function output(lines: PLine[], settings: Row | null) {
  if (bluetoothSupported() && printerName()) return printBluetooth(toEscPos(lines, paperWidth()));
  printHtml(toHtml(lines, paperWidth(), logoOf(settings)));
}

export const printReceipt = (d: InvoiceData) => output(invoiceLayout(d, paperWidth()), d.settings);
export const printPaymentReceipt = (d: PaymentReceiptData) => output(paymentLayout(d, paperWidth()), d.settings);
export const printStatement = (d: StatementData) => output(statementLayout(d), d.settings);

// PDFs are always 80mm wide (looks right on phones and when printed later).
// Built PDFs are kept for a while: screens build them in advance (prepare*), so tapping WhatsApp
// opens the share menu instantly — the phone only allows it straight after the tap.
const pdfCache = new Map<string, Promise<Blob>>();
function cachedPdf(lines: PLine[], settings: Row | null) {
  const key = JSON.stringify(lines);
  let p = pdfCache.get(key);
  if (!p) {
    p = toPdf(lines, 80, logoOf(settings));
    p.catch(() => pdfCache.delete(key));
    pdfCache.set(key, p);
    if (pdfCache.size > 20) pdfCache.delete(pdfCache.keys().next().value!);
  }
  return p;
}
export const invoicePdf = (d: InvoiceData) => cachedPdf(invoiceLayout(d, 80), d.settings);
export const receiptPdf = (d: PaymentReceiptData) => cachedPdf(paymentLayout(d, 80), d.settings);
export const statementPdf = (d: StatementData) => cachedPdf(statementLayout(d), d.settings);
/** Build the PDF in the background so WhatsApp / PDF buttons respond at once. */
export const preparePdf = (p: Promise<Blob>) => { p.catch(() => undefined); };
// Load the PDF tool early.
setTimeout(() => { import('jspdf').catch(() => undefined); }, 3000);

const safe = (s: string) => s.replace(/[^\w-]+/g, '_');

export async function downloadInvoicePdf(d: InvoiceData) {
  downloadBlob(await invoicePdf(d), `${safe(d.doc.doc_no)}.pdf`);
}
export async function downloadReceiptPdf(d: PaymentReceiptData) {
  downloadBlob(await receiptPdf(d), `${safe(d.receipt.receipt_no)}.pdf`);
}
export async function downloadStatementPdf(d: StatementData) {
  downloadBlob(await statementPdf(d), `Statement_${safe(d.customer.name)}.pdf`);
}

/** Saves the PDF (private, own folder) and returns a 60-day link for the customer. */
async function uploadPdf(blob: Blob, fileName: string): Promise<string | null> {
  if (!navigator.onLine) return null;
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) return null;
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}/${fileName}`;
  const up = await supabase.storage.from('shared-pdfs').upload(path, blob, { contentType: 'application/pdf' });
  if (up.error) return null;
  const { data } = await supabase.storage.from('shared-pdfs').createSignedUrl(path, 60 * 24 * 3600);
  return data?.signedUrl ?? null;
}

export async function whatsappInvoice(d: InvoiceData) {
  const extra = d.outstanding !== undefined ? `Total outstanding: ${d.settings?.currency ?? 'SGD'} ${d.outstanding.toFixed(2)}` : undefined;
  return shareToWhatsApp(await invoicePdf(d), `${safe(d.doc.doc_no)}.pdf`, shareMessage('invoice', d.settings, d.doc.doc_no, Number(d.doc.total), extra), d.customer?.phone, uploadPdf);
}
export async function whatsappReceipt(d: PaymentReceiptData) {
  return shareToWhatsApp(await receiptPdf(d), `${safe(d.receipt.receipt_no)}.pdf`, shareMessage('receipt', d.settings, d.receipt.receipt_no, Number(d.receipt.amount)), d.customer?.phone, uploadPdf);
}
export async function whatsappStatement(d: StatementData) {
  const closing = d.rows.length ? Number(d.rows[d.rows.length - 1].balance) : 0;
  return shareToWhatsApp(await statementPdf(d), `Statement_${safe(d.customer.name)}.pdf`, shareMessage('statement', d.settings, d.customer.name, closing, 'Balance due'), d.customer?.phone, uploadPdf);
}

// ---------- on-screen print preview (same HTML that is printed) ----------
export { overdueAge, daysSince } from '../../../../packages/shared/receipts';
export const invoiceHtml = (d: InvoiceData) => toHtml(invoiceLayout(d, paperWidth()), paperWidth());
export const receiptHtml = (d: PaymentReceiptData) => toHtml(paymentLayout(d, paperWidth()), paperWidth());
export const statementHtml = (d: StatementData) => toHtml(statementLayout(d), paperWidth());
