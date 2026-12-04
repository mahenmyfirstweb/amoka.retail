/**
 * Group companies (Singapore): AMOKA TRADING PTE LTD (default, details in Company settings)
 * and STAR LUCENTS PTE LTD. Printouts use the header of the company that owns the document.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/** Settings to print a document of `company` (the default company keeps Company settings as they are). */
export function companySettings(settings: Row | null | undefined, company: Row | null | undefined): Row | null {
  if (!settings) return settings ?? null;
  if (!company || company.is_default) return settings;
  return {
    ...settings,
    company_name: company.name,
    address: company.address ?? '',
    phone: company.phone ?? '',
    email: company.email ?? '',
    website: company.website ?? '',
    reg_no: company.reg_no ?? '',
    tax_reg_no: company.gst_reg_no ?? '',
    show_tax: !!company.show_tax && !!company.gst_registered,
    tax_rate: company.tax_rate,
    tax_inclusive: !!company.tax_inclusive,
    logo_url: company.logo_url || settings.logo_url,
    invoice_terms: company.invoice_terms ?? settings.invoice_terms,
    receipt_footer: company.receipt_footer ?? settings.receipt_footer,
    company_id: company.id,
  };
}
