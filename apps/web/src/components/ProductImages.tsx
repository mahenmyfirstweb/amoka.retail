import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ImagePlus, Loader2, Star, Trash2 } from 'lucide-react';
import { supabase, errorMessage } from '../lib/supabase';
import type { Row } from '../lib/data';
import { useToast } from './ui';

const BUCKET = 'product-images';

/**
 * Makes every product photo look the same: cuts away the empty white / transparent border around the product,
 * then centres it on a square white picture (max 1000px, WebP) so the product fills its box everywhere.
 */
export async function tidyImage(src: Blob): Promise<Blob> {
  const img = await createImageBitmap(src);
  const s0 = Math.min(1, 1600 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s0)), h = Math.max(1, Math.round(img.height * s0));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] > 20 && !(d[i] > 238 && d[i + 1] > 238 && d[i + 2] > 238)) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const side = Math.max(cw, ch) * 1.08;            // small even margin around the product
  const out = Math.min(1000, Math.round(side));
  const k = out / side;
  const o = document.createElement('canvas');
  o.width = out; o.height = out;
  const octx = o.getContext('2d')!;
  octx.fillStyle = '#fff';
  octx.fillRect(0, 0, out, out);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(c, x0, y0, cw, ch, (out - cw * k) / 2, (out - ch * k) / 2, cw * k, ch * k);
  return new Promise((res) => o.toBlob((b) => res(b ?? src), 'image/webp', 0.9));
}

async function uploadBlob(productCode: string, blob: Blob) {
  const path = `${productCode.replace(/[^A-Za-z0-9_-]/g, '_')}/tidy-${Date.now()}.webp`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/webp', upsert: false });
  if (error) throw new Error(error.message.includes('Bucket not found') ? 'Run supabase/migrations/…09_product_images_storage.sql first' : error.message);
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function upload(productCode: string, file: File) {
  return uploadBlob(productCode, await tidyImage(file));
}

/** One-time clean-up: tidies every photo already uploaded (main + gallery). Photos done before are skipped. */
export async function tidyAllPhotos(onProgress: (done: number, total: number, failed: number) => void) {
  const { data: prods } = await supabase.from('products').select('id, code, image_url').not('image_url', 'is', null).limit(5000);
  const { data: gal } = await supabase.from('product_images').select('id, url, product:products(code)').limit(10000);
  const jobs: { code: string; url: string; save: (u: string) => PromiseLike<unknown> }[] = [];
  for (const p of prods ?? []) if (p.image_url && !p.image_url.includes('/tidy-')) jobs.push({ code: p.code, url: p.image_url, save: (u) => supabase.from('products').update({ image_url: u }).eq('id', p.id) });
  for (const g of (gal ?? []) as Row[]) if (g.url && !g.url.includes('/tidy-')) jobs.push({ code: g.product?.code ?? 'gallery', url: g.url, save: (u) => supabase.from('product_images').update({ url: u }).eq('id', g.id) });
  let done = 0, failed = 0;
  onProgress(0, jobs.length, 0);
  for (const j of jobs) {
    try {
      const r = await fetch(j.url, { mode: 'cors' });
      if (!r.ok) throw new Error(String(r.status));
      const url = await uploadBlob(j.code, await tidyImage(await r.blob()));
      await j.save(url);
    } catch { failed++; }
    done++;
    onProgress(done, jobs.length, failed);
  }
  return { total: jobs.length, failed };
}

/**
 * Main photo + gallery for a product. Main photo is products.image_url; extra photos go to product_images.
 * `onMainChange` updates the form value; it is saved with the product.
 */
export function ProductImages({ product, editable, onMainChange, large, autoSave }: { product: Row; editable: boolean; onMainChange: (url: string | null) => void; large?: boolean; autoSave?: boolean }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { data: gallery = [], refetch } = useQuery({
    queryKey: ['product-images', product.id],
    enabled: !!product.id,
    queryFn: async () => (await supabase.from('product_images').select('*').eq('product_id', product.id).order('sort_order')).data ?? [],
  });

  async function onFiles(files: FileList | null, asMain: boolean) {
    if (!files?.length) return;
    if (!product.code) return toast('err', 'Enter the product code first');
    setBusy(true);
    try {
      for (const [i, f] of [...files].entries()) {
        const url = await upload(product.code, f);
        if (asMain && i === 0) onMainChange(url);
        else if (product.id) {
          const { error } = await supabase.from('product_images').insert({ product_id: product.id, url, sort_order: gallery.length + i });
          if (error) throw new Error(errorMessage(error));
        }
      }
      refetch();
      toast('ok', asMain ? (autoSave ? 'Photo saved' : 'Photo uploaded — click Save') : 'Photos added');
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-5 flex flex-wrap items-start gap-3">
      <label className={`relative flex ${large ? 'h-56 w-56' : 'h-40 w-40'} shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-white ${editable ? 'cursor-pointer border-2 border-dashed border-ink-200 hover:border-gold-400' : 'border-ink-100'}`}
        onClick={(e) => { if (!editable && product.image_url) { e.preventDefault(); setZoom(product.image_url); } }}>
        {product.image_url ? <img src={product.image_url} alt={product.name ?? ''} className={`h-full w-full object-contain p-2 ${!editable ? 'cursor-zoom-in' : ''}`} /> : (
          <span className="flex flex-col items-center gap-1 text-xs text-ink-400"><ImagePlus size={22} /> Main photo</span>
        )}
        {busy && <span className="absolute inset-0 flex items-center justify-center bg-white/70"><Loader2 className="animate-spin" /></span>}
        {editable && <input type="file" accept="image/*" className="hidden" onChange={(e) => onFiles(e.target.files, true)} />}
      </label>
      {gallery.map((g: Row) => (
        <div key={g.id} className="group relative h-20 w-20 overflow-hidden rounded-xl border border-ink-100 bg-white">
          <img src={g.url} alt="" className={`h-full w-full object-contain p-1 ${!editable ? 'cursor-zoom-in' : ''}`} onClick={() => !editable && setZoom(g.url)} />
          {editable && (
            <div className="absolute inset-0 hidden items-center justify-center gap-1 bg-ink-950/50 group-hover:flex">
              <button type="button" title="Make main photo" className="rounded-md bg-white p-1" onClick={() => onMainChange(g.url)}><Star size={13} /></button>
              <button type="button" title="Remove" className="rounded-md bg-white p-1 text-rose-600" onClick={async () => { await supabase.from('product_images').delete().eq('id', g.id); refetch(); }}><Trash2 size={13} /></button>
            </div>
          )}
        </div>
      ))}
      {editable && product.id && (
        <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-ink-200 text-[11px] text-ink-400 hover:border-gold-400">
          <ImagePlus size={18} /> More
          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files, false)} />
        </label>
      )}
      {editable && !product.id && <p className="self-center text-xs text-ink-400">Save the product to add more gallery photos.</p>}
      {editable && <p className="basis-full text-xs text-ink-400">Best look: square photo, plain white background, product in the middle, at least 800 × 800 px. Click the box to upload.</p>}
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/70 p-6" onClick={() => setZoom(null)}>
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-2xl bg-white object-contain p-4 shadow-2xl" />
        </div>
      )}
    </div>
  );
}
