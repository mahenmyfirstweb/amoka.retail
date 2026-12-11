import { logEvent } from '../lib/location';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { newClientRef, useStore, type Row } from '../lib/store';
import { rpc } from '../lib/supabase';
import { computeTotals, price } from '../lib/format';
import { CreditBlockSheet, CustomerBar, Empty, ProductImage, Sheet, Stepper, TopBar, isCreditBlock, useToast, CompanyPicker, NumInput, CtnPcs , useCan } from '../ui';

export default function Cart() {
  const can = useCan();
  const s = useStore();
  const { cart, customer, setCustomer, settings, setQty, updateLine, clearCart, paymodes, profile, online, queueOrder, permissions, products } = s;
  // Carton size of a cart line (older carts saved before this: look it up from the product list).
  const perFor = (l: { product_id: number; per?: number }) => {
    const n = l.per ?? Number(products.find((p) => p.id === l.product_id)?.pcs_per_carton);
    return n > 1 ? n : 0;
  };
  const nav = useNavigate();
  const toast = useToast();
  // Invoice now is the default (sales are invoiced on the spot); Sales order stays as an option
  const [type, setType] = useState<'ORDER' | 'INVOICE'>(() => (s.permissions.has('sales_invoice') ? 'INVOICE' : 'ORDER'));
  const [notes, setNotes] = useState('');
  const [refNo, setRefNo] = useState('');
  const [discount, setDiscount] = useState(0);
  const [collect, setCollect] = useState(0);
  const [paymodeId, setPaymodeId] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const tax = { taxRate: Number(settings?.tax_rate ?? 0), taxInclusive: !!settings?.tax_inclusive };
  const totals = computeTotals(cart, discount, tax);
  const canInvoice = permissions.has('sales_invoice');
  // permissions arrive after the first paint on a fresh login: switch to invoice once known (only if still untouched)
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (!touched) setType(canInvoice ? 'INVOICE' : 'ORDER'); }, [canInvoice, touched]);
  const canPrice = can('m_edit_price');
  // Default = first paymode in Master → Paymode order (Bill to Bill).
  const cash = paymodes[0];

  // Live credit position for invoices on credit (amount not collected now).
  const creditAmount = Math.max(totals.total - (collect || 0), 0);
  const { data: credit } = useQuery({
    queryKey: ['credit-status', customer?.id, creditAmount],
    enabled: !!customer && online && type === 'INVOICE',
    queryFn: () => rpc<Row>('customer_credit_status', { p_customer: customer!.id, p_new_amount: creditAmount }),
  });
  const [creditBlock, setCreditBlock] = useState<string | null>(null);
  const canOverride = permissions.has('credit_override');

  async function submit(forceType?: 'ORDER') {
    const docType = forceType ?? type;
    if (!customer) return toast('err', 'Select the retail shop first');
    if (!cart.length) return;
    if (docType === 'INVOICE' && !online) return toast('err', 'Invoices need internet. Save as an order now, or wait for signal.');
    if (docType === 'INVOICE' && creditAmount > 0.004 && credit?.blocked && !canOverride) return setCreditBlock(`CREDIT_BLOCK: ${credit.message}`);
    setBusy(true);
    const payload: Row = {
      type: docType,
      customer_id: customer.id,
      location_id: profile?.location_id ?? null,
      client_ref: newClientRef(),
      ref_no: refNo || null,
      notes: notes || null,
      discount,
      lines: cart.map((l) => ({ product_id: l.product_id, qty: l.qty, price: l.price, discount: l.discount })),
    };
    if (docType === 'INVOICE' && collect > 0) payload.payments = [{ paymode_id: paymodeId ?? cash?.id, amount: Math.min(collect, totals.total) }];

    try {
      if (!online) {
        queueOrder({ client_ref: payload.client_ref, created_at: new Date().toISOString(), customer, payload });
        toast('ok', 'Saved offline — will be sent when online');
        clearCart();
        setCustomer(null); // next order starts with no shop
        nav('/orders');
        return;
      }
      const doc = await rpc<Row>('create_sales_document', { p: payload });
      logEvent(docType);
      toast('ok', `${doc.doc_no} saved`);
      clearCart();
      setCustomer(null); // next order starts with no shop
      setNotes(''); setRefNo(''); setDiscount(0); setCollect(0);
      nav(`/orders/${doc.id}?new=1`);
    } catch (e) {
      const msg = (e as Error).message;
      if (/fetch|network/i.test(msg) && docType === 'ORDER') {
        queueOrder({ client_ref: payload.client_ref, created_at: new Date().toISOString(), customer, payload });
        toast('ok', 'No connection — order saved offline');
        clearCart();
        setCustomer(null); // next order starts with no shop
        nav('/orders');
      } else if (isCreditBlock(msg)) setCreditBlock(msg);
      else toast('err', msg);
    } finally {
      setBusy(false);
    }
  }

  const line = editing !== null ? cart.find((l) => l.product_id === editing) : null;

  return (
    <div className="pb-6">
      <TopBar title="Cart" back right={cart.length > 0 && <button className="rounded-full p-2 active:bg-white/10" onClick={() => confirm('Remove all items?') && clearCart()}><Trash2 size={19} /></button>} />
      <CustomerBar />
      <div className="px-4 pt-3"><CompanyPicker /></div>
      {!cart.length ? (
        <Empty icon={<ShoppingCart size={44} />} title="Cart is empty">
          <button className="btn-primary mt-4" onClick={() => nav('/catalog')}>Open catalog</button>
        </Empty>
      ) : (
        <div className="space-y-3 p-3">
          <div className="card divide-y divide-ink-100">
            {cart.map((l, i) => (
              <div key={l.product_id} className="flex items-center gap-3 p-3">
                <ProductImage p={{ name: l.name, image_url: l.image_url }} className="h-14 w-14 shrink-0 rounded-xl" />
                <button className="min-w-0 flex-1 text-left" onClick={() => setEditing(l.product_id)}>
                  <div className="line-clamp-2 text-sm font-medium text-ink-900">{l.name}</div>
                  <div className="text-xs text-ink-400">
                    {price(l.price)}{l.uom ? ` / ${l.uom}` : ''}{l.discount ? ` · disc ${price(l.discount)}` : ''}
                    {l.price !== l.list_price && <span className="ml-1 text-emerald-600">customer price</span>}
                  </div>
                  <div className="text-sm font-semibold tabular-nums">{price(totals.lineTotals[i])}</div>
                </button>
                {perFor(l) ? <div className="w-36 shrink-0"><CtnPcs per={perFor(l)} unit={l.uom ?? 'PCS'} value={l.qty} onChange={(v) => setQty(l.product_id, v)} /></div>
                  : <Stepper size="sm" value={l.qty} onChange={(v) => setQty(l.product_id, v)} />}
              </div>
            ))}
          </div>

          <div className="card space-y-3 p-4">
            {canInvoice && can('sales_order') && (
              <div className="grid grid-cols-2 rounded-xl bg-ink-50 p-1 text-sm font-semibold">
                {(['INVOICE', 'ORDER'] as const).map((t) => (
                  <button key={t} className={`rounded-lg py-2 ${type === t ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-400'}`} onClick={() => { setType(t); setTouched(true); }}>
                    {t === 'ORDER' ? 'Sales order' : 'Invoice now'}
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-ink-400">
              {type === 'ORDER' ? 'The office / warehouse will deliver and invoice this order.' : 'Goods handed over now (van sales). Stock is deducted from your location and an invoice is printed.'}
            </p>
            <label className="block"><span className="label">Shop's PO / reference</span><input className="input" value={refNo} onChange={(e) => setRefNo(e.target.value)} /></label>
            <label className="block"><span className="label">Notes / delivery instructions</span><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            {canPrice && <label className="block"><span className="label">Bill discount</span><NumInput className="input" value={discount} onValue={(v) => setDiscount(v)} /></label>}
            {type === 'INVOICE' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="label">Collect now</span><NumInput className="input" value={collect} placeholder="0.00" onValue={(v) => setCollect(v)} /></label>
                <label className="block"><span className="label">Paymode</span>
                  <select className="input" value={paymodeId ?? cash?.id ?? ''} onChange={(e) => setPaymodeId(Number(e.target.value))}>
                    {paymodes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <button className="col-span-2 text-left text-xs font-semibold text-gold-600" onClick={() => setCollect(totals.total)}>Collect full amount {price(totals.total)}</button>
              </div>
            )}
          </div>

          <div className="card space-y-1.5 p-4 text-sm">
            <Row2 l="Items" r={`${cart.length} · qty ${cart.reduce((a, l) => a + l.qty, 0)}`} />
            {settings?.show_tax && (
              <>
                <Row2 l="Subtotal" r={price(totals.subtotal)} />
                <Row2 l={`${settings?.tax_name ?? 'Tax'} ${Number(settings?.tax_rate ?? 0)}%${tax.taxInclusive ? ' (incl.)' : ''}`} r={price(totals.tax)} />
              </>
            )}
            <div className="flex items-end justify-between border-t border-ink-100 pt-2">
              <span className="font-semibold">Total</span>
              <span className="text-2xl font-bold tracking-tight tabular-nums">{price(totals.total)}</span>
            </div>
          </div>

          {type === 'INVOICE' && credit && (
            <div className={`rounded-2xl p-4 text-sm ring-1 ${credit.blocked && creditAmount > 0.004 ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-white text-ink-600 ring-ink-100'}`}>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div><div className="text-[11px] text-ink-400">Outstanding</div><div className="font-semibold tabular-nums">{price(credit.outstanding)}</div></div>
                <div><div className="text-[11px] text-ink-400">Credit limit</div><div className="font-semibold tabular-nums">{Number(credit.credit_limit) > 0 ? price(credit.credit_limit) : 'No limit'}</div></div>
                <div><div className="text-[11px] text-ink-400">Overdue</div><div className={`font-semibold tabular-nums ${Number(credit.overdue_amount) > 0 ? 'text-rose-600' : ''}`}>{price(credit.overdue_amount)}</div></div>
              </div>
              {credit.blocked && creditAmount > 0.004 && (
                <p className="mt-3 text-xs leading-relaxed">
                  {credit.message}
                  {canOverride && <b> (You can override as {profile?.role}.)</b>}
                </p>
              )}
            </div>
          )}

          <button className="btn-gold w-full py-4 text-base" disabled={busy || !customer} onClick={() => submit()}>
            {busy ? 'Saving…' : !customer ? 'Select a shop first' : type === 'ORDER' ? `Place order · ${price(totals.total)}` : `Create invoice · ${price(totals.total)}`}
          </button>
        </div>
      )}

      <Sheet open={!!line} onClose={() => setEditing(null)} title={line?.name} footer={<button className="btn-primary w-full" onClick={() => setEditing(null)}>Done</button>}>
        {line && (
          <div className="grid grid-cols-3 gap-3">
            {perFor(line) ? (<>
              <label className="block"><span className="label">CTN</span><NumInput showZero className="input" value={Math.floor(line.qty / perFor(line) + 1e-9)} onValue={(v) => setQty(line.product_id, Math.max(0, Math.floor(v)) * perFor(line) + (line.qty - Math.floor(line.qty / perFor(line) + 1e-9) * perFor(line)))} /></label>
              <label className="block"><span className="label">{line.uom ?? 'PCS'}</span><NumInput showZero className="input" value={Math.round((line.qty - Math.floor(line.qty / perFor(line) + 1e-9) * perFor(line)) * 1000) / 1000} onValue={(v) => setQty(line.product_id, Math.floor(line.qty / perFor(line) + 1e-9) * perFor(line) + Math.max(0, v))} /></label>
              <div className="flex items-end pb-2 text-xs text-ink-500">1 CTN = {perFor(line)} · total {line.qty}</div>
            </>) : (
            <label className="block"><span className="label">Qty</span><NumInput showZero className="input" value={line.qty} onValue={(v) => setQty(line.product_id, v)} /></label>)}
            {canPrice && <label className="block"><span className="label">Price</span><NumInput showZero className="input" value={line.price} onValue={(v) => updateLine(line.product_id, { price: v })} /></label>}
            {canPrice && <label className="block"><span className="label">Discount</span><NumInput className="input" value={line.discount} onValue={(v) => updateLine(line.product_id, { discount: v })} /></label>}
            <button className="btn-secondary col-span-3 text-rose-600" onClick={() => { setQty(line.product_id, 0); setEditing(null); }}>Remove item</button>
          </div>
        )}
      </Sheet>

      <CreditBlockSheet
        message={creditBlock}
        customerId={customer?.id}
        onClose={() => setCreditBlock(null)}
        onSaveAsOrder={() => submit('ORDER')}
      />
    </div>
  );
}

const Row2 = ({ l, r }: { l: string; r: string }) => (
  <div className="flex justify-between"><span className="text-ink-500">{l}</span><span className="tabular-nums">{r}</span></div>
);
