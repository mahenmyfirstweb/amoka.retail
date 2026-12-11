import { useState } from 'react';
import { Sun, SunDim } from 'lucide-react';

// Sunlight mode (for outdoors): pure white and black, thick borders, bigger and bolder letters. Normal mode is the soft look.
const KEY = 'amoka.sun';
const DEFAULT_ON = false;

export function sunOn(): boolean {
  try { const v = localStorage.getItem(KEY); return v === null ? DEFAULT_ON : v === '1'; } catch { return DEFAULT_ON; }
}
export function applySun(on = sunOn()) {
  document.documentElement.classList.toggle('sun', on);
}

/** Sun button: switches sunlight mode on / off (remembered on this device). */
export function SunToggle({ className = '' }: { className?: string }) {
  const [on, setOn] = useState(sunOn);
  const flip = () => {
    const v = !on;
    setOn(v);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ }
    applySun(v);
  };
  return (
    <button type="button" onClick={flip} aria-pressed={on} title={on ? 'Sunlight mode is on (tap for normal)' : 'Sunlight mode: easier to read outdoors'}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold transition ${on ? 'bg-gold-400 text-ink-950' : 'bg-white/10 ring-1 ring-current/20'} ${className}`}>
      {on ? <Sun size={16} strokeWidth={2.4} /> : <SunDim size={16} />}<span>{on ? 'Sun on' : 'Sun off'}</span>
    </button>
  );
}
