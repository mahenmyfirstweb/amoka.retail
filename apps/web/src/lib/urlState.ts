import { useSearchParams } from 'react-router';

/**
 * A list filter kept in the page address (?q=…&status=…), so the back arrow returns to the same filtered list.
 * Changing any filter other than "page" starts again from page 1.
 */
export function useUrlState(key: string, def = ''): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(key) ?? def;
  const set = (v: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (v && v !== def) n.set(key, v); else n.delete(key);
    if (key !== 'page') n.delete('page');
    return n;
  }, { replace: true });
  return [value, set];
}

/** Page number variant of useUrlState. */
export function useUrlPage(): [number, (n: number) => void] {
  const [v, set] = useUrlState('page');
  return [Number(v) || 1, (n: number) => set(n > 1 ? String(n) : '')];
}
