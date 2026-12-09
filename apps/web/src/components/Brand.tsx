import { useState } from 'react';
import { useSettings } from '../lib/data';
import { useActiveCompany } from '../lib/company';

/**
 * Company logo. `src` = a document's own company logo; otherwise the active company
 * (Star Lucents Pte Ltd shows its logo), then Settings → logo, /logo.png, else a wordmark.
 */
export function BrandLogo({ className = 'h-12', light = false, src }: { className?: string; light?: boolean; src?: string | null }) {
  const { data: settings } = useSettings();
  const { company } = useActiveCompany();
  const [failed, setFailed] = useState<string[]>([]);
  const own = src ?? (company && !company.is_default ? (company.logo_url as string | null) : null);
  const candidates = [own, settings?.logo_url, '/logo.png'].filter((s): s is string => !!s && !failed.includes(s));
  const url = candidates[0];
  const name = (company && !company.is_default ? company.name : settings?.company_name) ?? 'Amoka';
  if (url) {
    return <img src={url} alt={String(name)} className={`${className} w-auto object-contain`} onError={() => setFailed((f) => [...f, url])} />;
  }
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="flex aspect-square h-full items-center justify-center rounded-2xl bg-gradient-to-br from-gold-300 to-gold-600 font-display text-xl font-bold text-ink-950 shadow-inner">A</span>
      <span className={`font-display text-2xl tracking-wide ${light ? 'text-white' : 'text-ink-900'}`}>Amoka</span>
    </span>
  );
}

/** Thin gold divider used on luxury headers. */
export function GoldRule({ className = '' }: { className?: string }) {
  return <div className={`h-px bg-gradient-to-r from-transparent via-gold-400/70 to-transparent ${className}`} />;
}
