/**
 * Thermal receipt printing — three ways, chosen in More → Printer:
 *  - 'ble'    Bluetooth Low Energy ESC/POS printers, directly through Web Bluetooth (Chrome on Android).
 *  - 'rawbt'  Any printer (classic Bluetooth, BLE, USB, Wi-Fi) through the free RawBT app: the app sends the
 *             ESC/POS bytes to RawBT, which prints at once without a print screen.
 *  - 'system' The phone's print screen (Android print service, AirPrint, …).
 */

// BLE "serial" services used by 58/80mm thermal printers (Xprinter, Goojprt, MTP, Rongta, Zjiang, PeriPage, …).
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
];

let device: BluetoothDevice | null = null;
let characteristic: BluetoothRemoteGATTCharacteristic | null = null;
let chunkSize = 180;

export type PrintMode = 'ble' | 'serial' | 'rawbt' | 'system';
export const bluetoothSupported = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;
export const printMode = (): PrintMode => {
  const m = localStorage.getItem('amoka.sales.printMode') as PrintMode | null;
  if (m) return m;
  return localStorage.getItem('amoka.sales.printerName') ? 'ble' : 'system';
};
export const setPrintMode = (m: PrintMode) => localStorage.setItem('amoka.sales.printMode', m);
export const printerName = () => device?.name ?? localStorage.getItem('amoka.sales.printerName');
/** 80mm is the default; 58mm can be chosen in More. */
export const paperWidth = (): Paper => (localStorage.getItem('amoka.sales.paper') === '58' ? 58 : 80);
export const setPaperWidth = (w: Paper) => localStorage.setItem('amoka.sales.paper', String(w));

/** Any writable channel on the printer (known print services first, then whatever else it offers). */
async function findWritable(server: BluetoothRemoteGATTServer) {
  let services: BluetoothRemoteGATTService[] = [];
  try { services = await server.getPrimaryServices(); } catch { /* some phones only allow one-by-one */ }
  if (!services.length) {
    for (const uuid of SERVICES) { try { services.push(await server.getPrimaryService(uuid)); } catch { /* not on this printer */ } }
  }
  let withResponse: BluetoothRemoteGATTCharacteristic | null = null;
  for (const svc of services) {
    let chars: BluetoothRemoteGATTCharacteristic[] = [];
    try { chars = await svc.getCharacteristics(); } catch { continue; }
    for (const ch of chars) {
      if (ch.properties.writeWithoutResponse) return ch; // fastest
      if (ch.properties.write && !withResponse) withResponse = ch;
    }
  }
  if (withResponse) return withResponse;
  throw new Error('NO_BLE_SERVICE');
}

/** Forget the paired printer. */
export function forgetPrinter() {
  try { device?.gatt?.disconnect(); } catch { /* ignore */ }
  device = null;
  characteristic = null;
  localStorage.removeItem('amoka.sales.printerName');
  localStorage.removeItem('amoka.sales.printerId');
}

export async function connectPrinter() {
  if (!bluetoothSupported()) throw new Error('NO_WEB_BLUETOOTH');
  if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) throw new Error('BLUETOOTH_OFF');
  device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
  const server = await device.gatt!.connect();
  characteristic = await findWritable(server);
  chunkSize = 180;
  localStorage.setItem('amoka.sales.printerName', device.name ?? 'Printer');
  localStorage.setItem('amoka.sales.printerId', device.id);
  setPrintMode('ble');
  return device.name ?? 'Printer';
}

async function ensureConnected() {
  if (characteristic && device?.gatt?.connected) return;
  // After the app was reopened: find the printer paired before without asking again (where Chrome allows it).
  if (!device) {
    const id = localStorage.getItem('amoka.sales.printerId');
    const bt = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> };
    if (id && bt.getDevices) { try { device = (await bt.getDevices()).find((d) => d.id === id) ?? null; } catch { /* not allowed */ } }
  }
  if (device?.gatt) {
    try {
      characteristic = await findWritable(await device.gatt.connect());
      return;
    } catch { device = null; }
  }
  await connectPrinter();
}

async function writeChunk(part: Uint8Array) {
  if (characteristic!.properties.writeWithoutResponse) await characteristic!.writeValueWithoutResponse(part as BufferSource);
  else await characteristic!.writeValue(part as BufferSource);
}

// ---------- Classic Bluetooth printers (Serial Port Profile) through Web Serial — Chrome 137+ on Android ----------
const SPP = '00001101-0000-1000-8000-00805f9b34fb';
interface SerialPortLike { open(o: { baudRate: number }): Promise<void>; writable: WritableStream<Uint8Array> | null }
interface SerialLike {
  requestPort(o: { filters?: { bluetoothServiceClassId: string }[]; allowedBluetoothServiceClassIds?: string[] }): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}
const serialApi = () => (navigator as Navigator & { serial?: SerialLike }).serial;
let port: SerialPortLike | null = null;
export const serialSupported = () => typeof navigator !== 'undefined' && !!serialApi();

/** Shows the phone's list of paired Bluetooth printers and connects to the one picked. */
export async function connectSerialPrinter() {
  const api = serialApi();
  if (!api) throw new Error('NO_WEB_SERIAL');
  port = await api.requestPort({ filters: [{ bluetoothServiceClassId: SPP }], allowedBluetoothServiceClassIds: [SPP] });
  await openPort(port);
  localStorage.setItem('amoka.sales.printerName', 'Bluetooth printer');
  setPrintMode('serial');
  return 'Bluetooth printer';
}
async function openPort(p: SerialPortLike) {
  if (p.writable) return;
  try { await p.open({ baudRate: 9600 }); } catch (e) { if (!p.writable) throw e; }
}
async function printSerial(data: Uint8Array) {
  if (!port) port = (await serialApi()?.getPorts())?.[0] ?? null; // printer chosen before: no need to ask again
  if (!port) await connectSerialPrinter();
  try { await openPort(port!); } catch { port = null; await connectSerialPrinter(); }
  const w = port!.writable!.getWriter();
  try {
    for (let i = 0; i < data.length; i += 512) await w.write(data.slice(i, i + 512));
  } finally { w.releaseLock(); }
}

/** RawBT app: prints ESC/POS bytes on any printer it is set up with (opens Play Store if not installed). */
export function printRawBT(data: Uint8Array) {
  let bin = '';
  for (let i = 0; i < data.length; i++) bin += String.fromCharCode(data[i]);
  location.href = `intent:base64,${btoa(bin)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

// ---------- printing / PDF / WhatsApp (layouts are shared with the admin portal) ----------
import { supabase } from './supabase';
import {
  invoiceLayout, paymentLayout, statementLayout, toEscPos, toHtml, printHtml, toPdf, downloadBlob, shareToWhatsApp, shareMessage, invoiceCopies, joinHtml,
  type InvoiceData, type PaymentReceiptData, type StatementData, type PLine, type Paper, type Row,
} from '../../../../packages/shared/receipts';
export { printDate, printDateTime, loadPaymentReceipt, invoiceDataFromDoc } from '../../../../packages/shared/receipts';
export type { InvoiceData, PaymentReceiptData, StatementData };
/** @deprecated name kept for older screens */
export type ReceiptData = InvoiceData;

const logoOf = (s: Row | null) => s?.logo_url || `${location.origin}/logo.png`;

export async function printBluetooth(data: Uint8Array) {
  await ensureConnected();
  for (let i = 0; i < data.length; ) {
    const part = data.slice(i, i + chunkSize);
    try {
      await writeChunk(part);
    } catch (e) {
      // Older printers accept only small packets: retry this part with 20-byte chunks.
      if (chunkSize > 20) { chunkSize = 20; continue; }
      throw e;
    }
    i += part.length;
    await new Promise((r) => setTimeout(r, chunkSize <= 20 ? 8 : 20));
  }
}

/** Prints one or more printouts (copies) in a single job; thermal printers cut after each. */
async function output(lines: PLine[] | PLine[][], settings: Row | null) {
  const pages = (Array.isArray(lines[0]) ? lines : [lines]) as PLine[][];
  const mode = printMode();
  const esc = () => {
    const parts = pages.map((p) => toEscPos(p, paperWidth()));
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    return all;
  };
  if (mode === 'rawbt') return printRawBT(esc());
  if (mode === 'serial' && serialSupported()) return printSerial(esc());
  if (mode === 'ble' && bluetoothSupported() && printerName()) return printBluetooth(esc());
  printHtml(joinHtml(pages.map((p) => toHtml(p, paperWidth(), logoOf(settings)))));
}

/**
 * Copies for an invoice print. 'draft': 1 copy marked DRAFT - NOT FINAL (to load the goods; the invoice
 * may still change). 'final': 2 copies — CUSTOMER COPY and the company's copy (e.g. AMOKA COPY).
 */
export const printCopies = (d: InvoiceData, kind: 'draft' | 'final'): (string | undefined)[] =>
  d.doc.type !== 'INVOICE' ? [undefined] : kind === 'draft' ? ['DRAFT - NOT FINAL'] : invoiceCopies(d.settings);

export const printReceipt = (d: InvoiceData, copies: (string | undefined)[] = [undefined]) =>
  output(copies.map((copy) => invoiceLayout({ ...d, copy }, paperWidth())), d.settings);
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
export const invoiceHtml = (d: InvoiceData, copies: (string | undefined)[] = [undefined]) =>
  joinHtml(copies.map((copy) => toHtml(invoiceLayout({ ...d, copy }, paperWidth()), paperWidth())));
export const receiptHtml = (d: PaymentReceiptData) => toHtml(paymentLayout(d, paperWidth()), paperWidth());
export const statementHtml = (d: StatementData) => toHtml(statementLayout(d), paperWidth());

/** Short test slip used by the printer set-up wizard. */
export function printTestSlip() {
  const now = new Date().toLocaleString('en-SG');
  return output([
    { k: 'text', text: 'AMOKA', align: 'center', bold: true, big: true },
    { k: 'text', text: 'Printer connected', align: 'center', bold: true },
    { k: 'rule' },
    { k: 'text', text: `Paper: ${paperWidth()} mm` },
    { k: 'text', text: now },
    { k: 'rule', dashed: true },
    { k: 'text', text: 'If you can read this, printing works.', align: 'center' },
  ], null);
}
