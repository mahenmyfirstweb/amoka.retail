/** Singapore group companies: list, the active one (from the working location), and print settings per document. */
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './auth';
import { useSettings, type Row } from './data';
import { companySettings } from '../../../../packages/shared/company';

export { companySettings };

export function useCompanies() {
  return useQuery<Row[]>({
    queryKey: ['companies'],
    staleTime: 60_000,
    queryFn: async () => ((await supabase.from('companies').select('*').eq('is_active', true).order('id')).data ?? []) as Row[],
  });
}
export function useLocationsWithCompany() {
  return useQuery<Row[]>({
    queryKey: ['locations-company'],
    staleTime: 60_000,
    queryFn: async () => ((await supabase.from('locations').select('id, code, name, company_id, is_active').eq('is_active', true).order('name')).data ?? []) as Row[],
  });
}
/** Active Singapore company = owner of the working location (falls back to the default company). */
export function useActiveCompany() {
  const { locationId } = useAuth();
  const companies = useCompanies();
  const locations = useLocationsWithCompany();
  const loc = (locations.data ?? []).find((l) => l.id === locationId);
  const company = (companies.data ?? []).find((c) => c.id === loc?.company_id) ?? (companies.data ?? []).find((c) => c.is_default) ?? null;
  return { company, companyId: (company?.id as number | undefined) ?? null, companies: companies.data ?? [], locations: locations.data ?? [] };
}
/** Settings to print a document that belongs to `companyId`. */
export function useDocSettings(companyId?: number | null) {
  const { data: settings } = useSettings();
  const { data: companies } = useCompanies();
  return companySettings(settings, (companies ?? []).find((c) => c.id === companyId)) ?? undefined;
}
