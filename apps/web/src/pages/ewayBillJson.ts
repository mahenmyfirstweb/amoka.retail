/**
 * GST e-way bill JSON for the portal's bulk generation (ewaybillgst.gov.in → e-Waybill → Generate Bulk).
 * Export under LUT: supply type Outward, sub type Export, bill-to = foreign consignee (URP, state 99),
 * ship-to = place of delivery (port / agent) in India. Values in INR (prices are typed in INR), IGST 0%.
 * The same data will feed the direct API later.
 */
import type { Row } from '../lib/data';
import { round2 } from '../lib/format';
import { byPackage, lineAmount, num, toLines, type Basis, type ExLine } from './ExportInvoice';

const UQC: Record<Basis, string> = { KG: 'KGS', BOX: 'BOX', CTN: 'CTN', BAG: 'BAG', PCS: 'PCS' };
const qtyOf = (l: ExLine) => (byPackage(l.basis) ? num(l.boxes) : l.basis === 'PCS' ? num(l.pcs) : num(l.net_kg));

/** First 6-digit number in a text (pincode inside an address). */
export const findPincode = (s: unknown) => (String(s ?? '').match(/(?<!\d)\d{6}(?!\d)/) ?? [])[0] ?? '';

/** GST state code from a pincode (first digits). Falls back to null when unknown. */
function stateFromPincode(pin: string): number | null {
  const p2 = Number(pin.slice(0, 2));
  const p3 = Number(pin.slice(0, 3));
  if (p3 === 403) return 30;                      // Goa
  if (p3 === 605 || p3 === 609) return 34;        // Puducherry
  const ranges: [number, number, number][] = [
    [11, 11, 7], [12, 13, 6], [14, 16, 3], [17, 17, 2], [18, 19, 1], [20, 28, 9], [30, 34, 8], [36, 39, 24], [40, 44, 27],
    [45, 48, 23], [49, 49, 22], [50, 50, 36], [51, 53, 37], [56, 59, 29], [60, 66, 33], [67, 69, 32], [70, 74, 19], [75, 77, 21],
    [78, 78, 18], [79, 79, 16], [80, 82, 10], [83, 85, 20],
  ];
  const hit = ranges.find(([a, b]) => p2 >= a && p2 <= b);
  return hit ? hit[2] : null;
}

/** Address text -> two lines of at most 120 characters. */
function addr(s: unknown): [string, string] {
  const parts = String(s ?? '').split(/\n|,(?=\s)/).map((x) => x.trim()).filter(Boolean);
  const half = Math.ceil(parts.length / 2);
  return [parts.slice(0, half).join(', ').slice(0, 120), parts.slice(half).join(', ').slice(0, 120)];
}
const ddmmyyyy = (iso: unknown) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[^\w\s\-/,.&()#:@']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function buildEwayBillJson(inv: Row): { json: object | null; errors: string[]; fileName: string } {
  const errors: string[] = [];
  const lines = toLines(inv.lines).filter((l) => l.description.trim());
  const gstin = String(inv.gst_no ?? '').trim().toUpperCase();
  if (!/^\d{2}[A-Z0-9]{13}$/.test(gstin)) errors.push('Exporter GST no must be a valid 15-character GSTIN');
  const docNo = String(inv.invoice_no ?? '').trim();
  if (!docNo || docNo.length > 16) errors.push('Invoice no must be 1–16 characters for the e-way bill');
  if (!lines.length) errors.push('Add the goods lines');

  const fromPin = String(inv.from_pincode || findPincode(inv.dispatch_from)).trim();
  const toPin = String(inv.to_pincode || findPincode(inv.deliver_to)).trim();
  if (!/^\d{6}$/.test(fromPin)) errors.push('Enter the dispatch pincode (6 digits)');
  if (!/^\d{6}$/.test(toPin)) errors.push('Enter the delivery pincode (6 digits)');
  const distance = Number(inv.trans_distance) || 0;
  if (distance <= 0 || distance > 4000) errors.push('Enter the distance in km (1–4000)');

  const mode = Number(inv.trans_mode || 1);
  const vehicle = String(inv.vehicle_no ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const transporterId = String(inv.transporter_id ?? '').trim().toUpperCase();
  if (!vehicle && !transporterId) errors.push('Enter the vehicle no (or the transporter ID)');
  if (mode !== 1 && !inv.trans_doc_no) errors.push('Enter the transport document no (needed for rail / air / ship)');

  lines.forEach((l, i) => {
    if (!/^(\d{4}|\d{6}|\d{8})$/.test(l.hsn ?? '')) errors.push(`Line ${i + 1} (${l.description}): HSN code must be 4, 6 or 8 digits (now: ${l.hsn || 'empty'})`);
    if (qtyOf(l) <= 0) errors.push(`Line ${i + 1} (${l.description}): quantity is 0`);
  });

  const fileName = `EWB_${docNo.replace(/[^\w-]+/g, '_') || 'invoice'}.json`;
  if (errors.length) return { json: null, errors, fileName };

  const fromState = Number(gstin.slice(0, 2));
  const items = lines.map((l, i) => ({
    itemNo: i + 1,
    productName: clean(l.description, 100),
    productDesc: clean([l.brand, l.description].filter(Boolean).join(' - '), 100),
    hsnCode: String(l.hsn), // text: keeps the leading 0 (08028090 must stay 8 digits)
    quantity: round2(qtyOf(l)),
    qtyUnit: UQC[l.basis],
    taxableAmount: lineAmount(l, 1),   // INR
    sgstRate: 0, cgstRate: 0, igstRate: 0, cessRate: 0, cessNonAdvol: 0,
  }));
  const total = round2(items.reduce((s, it) => s + it.taxableAmount, 0));
  const main = items.reduce((a, b) => (b.taxableAmount > a.taxableAmount ? b : a), items[0]);
  const [fa1, fa2] = addr(inv.dispatch_from);
  const [ta1, ta2] = addr(inv.deliver_to);

  const bill = {
    userGstin: gstin,
    supplyType: 'O',
    subSupplyType: 3,            // Export
    subSupplyDesc: '',
    docType: 'INV',
    docNo,
    docDate: ddmmyyyy(inv.invoice_date),
    transType: Number(inv.trans_type || 1),
    fromGstin: gstin,
    fromTrdName: clean(inv.exporter_name, 100),
    fromAddr1: fa1,
    fromAddr2: fa2,
    fromPlace: clean(inv.ew_loading, 50),
    fromPincode: Number(fromPin),
    fromStateCode: fromState,
    actualFromStateCode: stateFromPincode(fromPin) ?? fromState,
    toGstin: 'URP',
    toTrdName: clean(inv.consignee_name, 100),
    toAddr1: ta1,
    toAddr2: ta2,
    toPlace: clean(inv.ew_destination || inv.ew_discharge, 50),
    toPincode: Number(toPin),
    toStateCode: 99,             // Other country (export)
    actualToStateCode: stateFromPincode(toPin) ?? fromState,
    totalValue: total,
    cgstValue: 0, sgstValue: 0, igstValue: 0, cessValue: 0, TotNonAdvolVal: 0, OthValue: 0,
    totInvValue: total,
    transMode: mode,
    transDistance: distance,
    transporterName: clean(inv.transporter_name, 100),
    transporterId,
    transDocNo: clean(inv.trans_doc_no, 15),
    transDocDate: ddmmyyyy(inv.trans_doc_date),
    vehicleNo: vehicle,
    vehicleType: String(inv.vehicle_type || 'R'),
    mainHsnCode: main.hsnCode,
    itemList: items,
  };
  return { json: { version: '1.0.0621', billLists: [bill] }, errors: [], fileName };
}

export function downloadEwayBillJson(inv: Row): string[] {
  const { json, errors, fileName } = buildEwayBillJson(inv);
  if (!json) return errors;
  const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return [];
}
