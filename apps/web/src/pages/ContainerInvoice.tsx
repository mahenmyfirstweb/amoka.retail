/**
 * Star Lucents Pte Ltd -> Amoka: invoice a received container at cost + transfer % (typed per product, remembered on the product).
 * Creates the seller's tax invoice (9% GST) and the buyer's goods receipt in one step.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { supabase, rpc } from '../lib/supabase';
import type { Row } from '../lib/data';
import { isoDate, money, round2 } from '../lib/format';
import { ErrorBox, Field, Modal, useToast } from '../components/ui';
import { useCompanies, useLocationsWithCompany } from '../lib/company';

export function ContainerInvoiceButton({ intake }: { intake: Row }) {
  const [open, setOpen] = useState(false);
  const companies = useCompanies();
  const seller = (companies.data ?? []).find((c) => !c.is_default);
  const buyer = (companies.data ?? []).find((c) => c.is_default);
  const sold = useQuery({
    queryKey: ['intake-sold', intake.sold_invoice_id],
    enabled: !!intake.sold_invoice_id,
    queryFn: async () => ((await supabase.from('sales_docs').select('id, doc_no, status').eq('id', intake.sold_invoice_id).maybeSingle()).data ?? null) as Row | null,
  });
  const nav = useNavigate();
  if (intake.status !== 'APPROVED' || !seller || !buyer) return null;
  if (sold.data && sold.data.status !== 'VOID') {
    return <button className="btn-secondary" onClick={() => nav(`/sales/INVOICE/${sold.data!.id}`)}><Receipt size={15} /> Invoiced: {sold.data.doc_no}</button>;
  }
  return (
    <>
      <button className="btn-gold" onClick={() => setOpen(true)}><Receipt size={15} /> Invoice container to {shortName(buyer.name)}</button>
      {open && <ContainerInvoiceModal intake={intake} seller={seller} buyer={buyer} onClose={() => setOpen(false)} />}
    </>
  );
}
const shortName = (n: string) => String(n).replace(/\s*PTE\.?\s*LTD\.?$/i, '');

function ContainerInvoiceModal({ intake, seller, buyer, onClose }: { intake: Row; seller: Row; buyer: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const locations = useLocationsWithCompany();
  const buyerLocs = (locations.data ?? []).filter((l) => l.company_id === buyer.id);
  const products = useQuery({
    queryKey: ['container-products', intake.id],
    queryFn: async () => {
      const ids = (intake.lines as Row[]).map((l) => l.product_id);
      return ((await supabase.from('products').select('id, code, name, cost_price, import_cost, transfer_pct, uom:uoms!uom_id(code)').in('id', ids)).data ?? []) as Row[];
    },
  });
  const [date, setDate] = useState(isoDate());
  const [loc, setLoc] = useState<number | ''>(buyer.default_location_id ?? '');
  const [costs, setCosts] = useState<Record<number, string>>({});
  const [pcts, setPcts] = useState<Record<number, string>>({});
  const [allPct, setAllPct] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Quantity actually put into stock on arrival
  const lines = useMemo(() => {
    const m = new Map<number, number>();
    const uc = new Map<number, number>();   // cost per unit from the commercial invoice (SGD)
    for (const l of intake.lines as Row[]) {
      m.set(l.product_id, (m.get(l.product_id) ?? 0) + Number(l.added_qty ?? l.qty ?? 0));
      if (Number(l.unit_cost) > 0) uc.set(l.product_id, Number(l.unit_cost));
    }
    return [...m.entries()].filter(([, q]) => q > 0).map(([pid, q]) => {
      const p = (products.data ?? []).find((x) => x.id === pid);
      const def = uc.get(pid) || Number(p?.import_cost) || 0;
      const defPct = p?.transfer_pct;
      return { pid, p, qty: q, cost: costs[pid] ?? (def ? String(def) : ''), pct: pcts[pid] ?? (defPct != null ? String(Number(defPct)) : '') };
    });
  }, [intake.lines, products.data, costs, pcts]);
  const rate = seller.gst_registered ? Number(seller.tax_rate) || 0 : 0;
  const rows = lines.map((l) => { const price = round2((Number(l.cost) || 0) * (1 + (Number(l.pct) || 0) / 100)); return { ...l, price, amount: round2(price * l.qty) }; });
  const sub = round2(rows.reduce((s, r) => s + r.amount, 0));
  const gst = round2((sub * rate) / 100);
  const missing = rows.filter((r) => !(Number(r.cost) > 0)).length;
  const noPct = rows.filter((r) => r.pct.trim() === '').length;

  async function save() {
    setError(null);
    if (missing) return setError(`Enter the cost for ${missing} product(s)`);
    if (noPct) return setError(`Enter the transfer % for ${noPct} product(s) (0 is allowed)`);
    if (!loc) return setError(`Choose the ${shortName(buyer.name)} warehouse`);
    setBusy(true);
    try {
      const r = await rpc<Row>('invoice_container_to_company', { p: { seller_company_id: seller.id, buyer_company_id: buyer.id, buyer_location_id: loc, intake_id: intake.id, invoice_date: date,
        lines: rows.map((x) => ({ product_id: x.pid, qty: x.qty, cost: Number(x.cost), pct: Number(x.pct) || 0 })) } });
      qc.invalidateQueries();
      toast('ok', `Invoice ${r.sale.doc_no} and goods receipt ${r.grn.doc_no} created`);
      onClose();
      nav(`/sales/INVOICE/${r.sale.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} size="xl" title={`Invoice container ${intake.container_no ?? intake.intake_no} — ${seller.name} → ${buyer.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-gold" disabled={busy} onClick={save}>{busy ? 'Creating…' : `Create invoice ${money(sub + gst)}`}</button></>}>
      <div className="space-y-4">
        <ErrorBox error={error} />
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Invoice date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Same % for all (optional)">
            <div className="flex gap-1">
              <input className="input" inputMode="decimal" value={allPct} placeholder="e.g. 10" onChange={(e) => setAllPct(e.target.value.replace(/[^0-9.]/g, ''))} />
              <button type="button" className="btn-secondary px-2" disabled={allPct === ''} onClick={() => setPcts(Object.fromEntries(rows.map((r) => [r.pid, allPct])))}>Apply</button>
            </div>
          </Field>
          <Field label={`Into ${shortName(buyer.name)} warehouse`}>
            <select className="input" value={loc} onChange={(e) => setLoc(Number(e.target.value) || '')}>{buyerLocs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          </Field>
          <div className="self-end pb-2 text-xs text-ink-500">GST {rate}% · {seller.gst_registered ? 'added on top' : 'not registered'}</div>
        </div>
        <div className="max-h-[50vh] overflow-auto rounded-xl ring-1 ring-ink-100">
          <table className="table">
            <thead><tr><th>Product</th><th className="num">Qty received</th><th className="num">Cost / unit (SGD)</th><th className="num">Transfer %</th><th className="num">Price / unit</th><th className="num">Amount</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.pid}>
                <td><div className="font-medium text-ink-900">{r.p?.name ?? r.pid}</div><div className="text-xs text-ink-400">{r.p?.code}</div></td>
                <td className="num">{r.qty} {r.p?.uom?.code}</td>
                <td className="px-1 py-1"><input className={`input num w-28 py-1.5 ${!(Number(r.cost) > 0) ? 'border-rose-300' : ''}`} inputMode="decimal" value={r.cost}
                  onChange={(e) => setCosts((c) => ({ ...c, [r.pid]: e.target.value.replace(/[^0-9.]/g, '') }))} /></td>
                <td className="px-1 py-1"><input className={`input num w-20 py-1.5 ${r.pct.trim() === '' ? 'border-rose-300' : ''}`} inputMode="decimal" value={r.pct} placeholder="%"
                  onChange={(e) => setPcts((c) => ({ ...c, [r.pid]: e.target.value.replace(/[^0-9.]/g, '') }))} /></td>
                <td className="num">{money(r.price)}</td>
                <td className="num font-medium">{money(r.amount)}</td>
              </tr>
            ))}</tbody>
            <tfoot>
              <tr><td colSpan={5} className="text-right">Subtotal</td><td className="num">{money(sub)}</td></tr>
              <tr><td colSpan={5} className="text-right">GST {rate}%</td><td className="num">{money(gst)}</td></tr>
              <tr className="font-semibold"><td colSpan={5} className="text-right">Total</td><td className="num">{money(sub + gst)}</td></tr>
            </tfoot>
          </table>
        </div>
        <p className="text-xs text-ink-500">Cost = cost per unit for {shortName(seller.name)} (from the commercial invoice, no freight). Price = cost + transfer %. Cost and % are remembered per product for next time; only the quantity moves as stock. Saving creates the {shortName(seller.name)} tax invoice (stock leaves its warehouse) and the {shortName(buyer.name)} goods receipt (stock arrives, payable to {shortName(seller.name)} with the same total).</p>
      </div>
    </Modal>
  );
}
