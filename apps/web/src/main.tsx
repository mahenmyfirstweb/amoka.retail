import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import { applySun } from './lib/sun';

applySun();
import { AuthProvider, useAuth } from './lib/auth';
import { Loading, ToastProvider } from './components/ui';
import { Layout } from './components/Layout';
import Login from './pages/Login';
import RolesAccess from './pages/RolesAccess';
import ResetPassword from './pages/ResetPassword';
import Dashboard from './pages/Dashboard';
import MasterPage from './pages/MasterPage';
import Products, { PriceChanges, ProductStock, StockMovements } from './pages/Products';
import ProductBulk from './pages/ProductBulk';
import CartonSizes from './pages/CartonSizes';
import Categories from './pages/Categories';
import ProductForm from './pages/ProductForm';
import Rewards from './pages/Rewards';
import UserGroups from './pages/UserGroups';
import UserRoles from './pages/UserRoles';
import MobileRoles from './pages/MobileRoles';
import { ReportManagement, ReportRun } from './pages/ReportCenter';
import { LoaEdit, LoaList, LoaView } from './pages/sg/Loa';
import { ShippingInstructionEdit, ShippingInstructionList, ShippingInstructionView } from './pages/ShippingInstruction';
import { ExportInvoiceEdit, ExportInvoiceList, ExportInvoiceView } from './pages/ExportInvoice';
import { EwbSettings } from './pages/EwayBill';
import { EwayInvoiceEdit, EwayInvoiceList, EwayInvoiceView } from './pages/EwayInvoice';
import { IndiaAdjustList, IndiaAdjustNew, IndiaAdjustView } from './pages/IndiaAdjust';
import { IndiaLedger, IndiaPurchaseList, IndiaPurchaseNew, IndiaReleaseList, IndiaReleaseNew, IndiaStockBalance } from './pages/IndiaStock';
import { IndiaHome, IndiaItemsPage, OldStockPage } from './pages/IndiaItems';
import { PackingRegister } from './pages/PackingRegister';
import { PackingDocView, PackingList } from './pages/PackingDocs';
import { GstDashboard, GstSettingsPage, Gstr1Page, Gstr2bPage, Gstr3bPage, PurchaseRegister, RefundPage, SalesRegister } from './pages/gst/GstReturns';
import { IndiaSaleNew, IndiaSalesList } from './pages/gst/IndiaSales';
import { SgAging, SgBalanceSheet, SgFinanceDashboard, SgJournals, SgLedger, SgProfitLoss, SgTrialBalance } from './pages/sg/SgReports';
import { SgBankRec, SgBills, SgChart, SgCorporateTax, SgGstF5, SgSettingsPage } from './pages/sg/SgOps';
import { SlCustomers, SlInternalInvoices, SlInvoiceEdit, SlInvoiceList, SlInvoiceView } from './pages/sg/SlInvoices';
import { SlReceiptList } from './pages/sg/SlReceipts';
import { BankBookPage, ExpensesPage, LedgersPage, PaymentsPage, ProfitLossPage } from './pages/gst/Money';
import DocList from './pages/docs/DocList';
import DocEditor from './pages/docs/DocEditor';
import DocView from './pages/docs/DocView';
import { PaymentList, PaymentNew, PaymentView } from './pages/Payments';
import { StockAdjustNew, StockList, StockNew, StockView } from './pages/Stock';
import { IntakeEdit, IntakeList, IntakeView } from './pages/Intake';
import LiveMap from './pages/LiveMap';
import Pos from './pages/Pos';
import { AgingReport, CustomerStatement, SalesReport } from './pages/Reports';
import { CustomerOutstandingReport, ReceiptReport } from './pages/Reports2';
import { ExpenseClaims, FuelReport } from './pages/Claims';
import {
  Account, DataImport, OpeningBalances, PosSessions, PriceList, Roles, Settings, Users, VoucherList, VoucherNew, VoucherView,
} from './pages/Admin';

/** Shows the error instead of a blank page if any screen crashes. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="font-display text-2xl text-ink-900">Something went wrong on this screen</h1>
        <pre className="max-w-2xl whitespace-pre-wrap rounded-lg bg-rose-50 p-4 text-left text-xs text-rose-700">{this.state.error.message}</pre>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => history.back()}>Go back</button>
          <button className="btn-primary" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 10_000 } },
});

/** Exporters land on the India warehouse home (low stock alerts); everyone else on the dashboard. */
function HomeOrIntake() {
  const { profile } = useAuth();
  if (profile?.role === 'FINANCE') return <GstDashboard />;
  return profile?.role === 'EXPORTER' || profile?.role === 'OPERATIONS' ? <IndiaHome /> : <Dashboard />;
}

function RequireAuth() {
  const { loading, session, profile, can, signOut } = useAuth();
  if (loading) return <div className="flex h-screen items-center justify-center"><Loading /></div>;
  if (!session || !profile?.is_active) return <Navigate to="/login" replace />;
  if (!can('web_portal')) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-display text-2xl">Please use the amoka.retail mobile app</h1>
        <p className="max-w-md text-sm text-ink-500">Your role ({profile.role}) does not have access to the web portal.</p>
        <button className="btn-secondary" onClick={signOut}>Sign out</button>
      </div>
    );
  }
  return <Outlet />;
}

// A new version was published while this page was open, so its old code files are gone: reload once to get the new version.
window.addEventListener('vite:preloadError', (e) => {
  const k = 'amoka.reloadedAt';
  if (Date.now() - Number(sessionStorage.getItem(k) || 0) > 30_000) { sessionStorage.setItem(k, String(Date.now())); e.preventDefault(); location.reload(); }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route element={<RequireAuth />}>
                <Route path="/pos" element={<Pos />} />
                <Route element={<Layout />}>
                  <Route index element={<HomeOrIntake />} />
                  <Route path="intake" element={<IntakeList />} />
                  <Route path="export-invoices" element={<ExportInvoiceList />} />
                  <Route path="export-invoices/new" element={<ExportInvoiceEdit />} />
                  <Route path="export-invoices/:id" element={<ExportInvoiceView />} />
                  <Route path="export-invoices/:id/edit" element={<ExportInvoiceEdit />} />
                  <Route path="sl/loa" element={<LoaList />} />
                  <Route path="sl/loa/new" element={<LoaEdit />} />
                  <Route path="sl/loa/:id" element={<LoaView />} />
                  <Route path="sl/loa/:id/edit" element={<LoaEdit />} />
                  <Route path="shipping-instructions" element={<ShippingInstructionList />} />
                  <Route path="shipping-instructions/new" element={<ShippingInstructionEdit />} />
                  <Route path="shipping-instructions/:id" element={<ShippingInstructionView />} />
                  <Route path="shipping-instructions/:id/edit" element={<ShippingInstructionEdit />} />
                  <Route path="eway-invoices" element={<EwayInvoiceList />} />
                  <Route path="eway-invoices/:id" element={<EwayInvoiceView />} />
                  <Route path="eway-invoices/:id/edit" element={<EwayInvoiceEdit />} />
                  <Route path="india/stock" element={<IndiaStockBalance />} />
                  <Route path="india/purchases" element={<IndiaPurchaseList />} />
                  <Route path="india/purchases/new" element={<IndiaPurchaseNew />} />
                  <Route path="india/purchases/:id/edit" element={<IndiaPurchaseNew />} />
                  <Route path="india/releases" element={<IndiaReleaseList />} />
                  <Route path="india/releases/new" element={<IndiaReleaseNew />} />
                  <Route path="india/releases/:id/edit" element={<IndiaReleaseNew />} />
                  <Route path="india/adjustments" element={<IndiaAdjustList />} />
                  <Route path="india/adjustments/new" element={<IndiaAdjustNew />} />
                  <Route path="india/adjustments/:id" element={<IndiaAdjustView />} />
                  <Route path="india/ledger" element={<IndiaLedger />} />
                  <Route path="india/items/:cat" element={<IndiaItemsPage />} />
                  <Route path="india/master/:cat" element={<IndiaItemsPage master />} />
                  <Route path="india/home" element={<IndiaHome />} />
                  <Route path="india/old-stock" element={<OldStockPage />} />
                  <Route path="india/:kind/:dir" element={<PackingList />} />
                  <Route path="india/:kind/:dir/new" element={<PackingRegister />} />
                  <Route path="india/:kind/:dir/:docId" element={<PackingDocView />} />
                  <Route path="india/:kind/:dir/:docId/edit" element={<PackingRegister />} />
                  <Route path="gst" element={<GstDashboard />} />
                  <Route path="gst/sales" element={<IndiaSalesList />} />
                  <Route path="gst/sales/new" element={<IndiaSaleNew />} />
                  <Route path="gst/expenses" element={<ExpensesPage />} />
                  <Route path="gst/payments" element={<PaymentsPage />} />
                  <Route path="gst/bank-book" element={<BankBookPage />} />
                  <Route path="gst/ledgers" element={<LedgersPage />} />
                  <Route path="gst/sales-register" element={<SalesRegister />} />
                  <Route path="gst/purchase-register" element={<PurchaseRegister />} />
                  <Route path="gst/gstr1" element={<Gstr1Page />} />
                  <Route path="gst/gstr3b" element={<Gstr3bPage />} />
                  <Route path="gst/gstr2b" element={<Gstr2bPage />} />
                  <Route path="gst/refund" element={<RefundPage />} />
                  <Route path="gst/pl" element={<ProfitLossPage />} />
                  <Route path="gst/settings" element={<GstSettingsPage />} />
                  <Route path="sg" element={<SgFinanceDashboard />} />
                  <Route path="sg/bills" element={<SgBills />} />
                  <Route path="sg/journals" element={<SgJournals />} />
                  <Route path="sg/ledger" element={<SgLedger />} />
                  <Route path="sg/trial-balance" element={<SgTrialBalance />} />
                  <Route path="sg/pl" element={<SgProfitLoss />} />
                  <Route path="sg/balance-sheet" element={<SgBalanceSheet />} />
                  <Route path="sg/aging" element={<SgAging />} />
                  <Route path="sg/bank-rec" element={<SgBankRec />} />
                  <Route path="sg/gst-f5" element={<SgGstF5 />} />
                  <Route path="sg/corporate-tax" element={<SgCorporateTax />} />
                  <Route path="sg/accounts" element={<SgChart />} />
                  <Route path="sg/settings" element={<SgSettingsPage />} />
                  <Route path="sl/invoices" element={<SlInvoiceList />} />
                  <Route path="sl/receipts" element={<SlReceiptList />} />
                  <Route path="sl/invoices/new" element={<SlInvoiceEdit />} />
                  <Route path="sl/invoices/:id" element={<SlInvoiceView />} />
                  <Route path="sl/invoices/:id/edit" element={<SlInvoiceEdit />} />
                  <Route path="sl/customers" element={<SlCustomers />} />
                  <Route path="sl/internal-invoices" element={<SlInternalInvoices />} />
                  <Route path="intake/new" element={<IntakeEdit />} />
                  <Route path="intake/:id" element={<IntakeView />} />
                  <Route path="intake/:id/edit" element={<IntakeEdit />} />
                  <Route path="live-map" element={<LiveMap />} />
                  <Route path="m/:entity" element={<MasterPage />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="account" element={<Account />} />
                  <Route path="users" element={<Users />} />
                  <Route path="roles" element={<RolesAccess />} />
                  <Route path="user-groups" element={<UserGroups />} />
                  <Route path="user-roles" element={<UserRoles />} />
                  <Route path="mobile-roles" element={<MobileRoles />} />

                  <Route path="products" element={<Products />} />
                  <Route path="products/bulk" element={<ProductBulk />} />
                  <Route path="products/cartons" element={<CartonSizes />} />
                  <Route path="categories" element={<Categories />} />
                  <Route path="m/categories" element={<Navigate to="/categories" replace />} />
                  <Route path="products/new" element={<ProductForm />} />
                  <Route path="products/edit/:id" element={<ProductForm key="edit" />} />
                  <Route path="products/view/:id" element={<ProductForm key="view" view />} />
                  <Route path="products/stock" element={<ProductStock />} />
                  <Route path="products/price-changes" element={<PriceChanges />} />
                  <Route path="prices/customer" element={<PriceList kind="customer" />} />
                  <Route path="prices/supplier" element={<PriceList kind="supplier" />} />

                  <Route path="sales/new/:type" element={<DocEditor kind="sales" />} />
                  <Route path="sales/edit/:id" element={<DocEditor kind="sales" />} />
                  <Route path="sales/doc/:id" element={<DocView kind="sales" />} />
                  <Route path="sales/:type" element={<DocList kind="sales" />} />
                  <Route path="deleted" element={<DocList kind="sales" voidOnly />} />
                  <Route path="receipts" element={<PaymentList kind="receipt" />} />
                  <Route path="receipts/new" element={<PaymentNew kind="receipt" />} />
                  <Route path="receipts/:id" element={<PaymentView kind="receipt" />} />
                  <Route path="receipts/:id/edit" element={<PaymentNew kind="receipt" />} />
                  <Route path="statement" element={<CustomerStatement />} />

                  <Route path="purchase/new/:type" element={<DocEditor kind="purchase" />} />
                  <Route path="purchase/edit/:id" element={<DocEditor kind="purchase" />} />
                  <Route path="purchase/doc/:id" element={<DocView kind="purchase" />} />
                  <Route path="purchase/:type" element={<DocList kind="purchase" />} />
                  <Route path="payments" element={<PaymentList kind="payment" />} />
                  <Route path="payments/new" element={<PaymentNew kind="payment" />} />
                  <Route path="payments/:id" element={<PaymentView kind="payment" />} />

                  <Route path="stock/movements" element={<StockMovements />} />
                  <Route path="stock/ADJUST" element={<StockList kind="ADJUST" />} />
                  <Route path="stock/ADJUST/new" element={<StockAdjustNew />} />
                  <Route path="stock/ADJUST/:id" element={<StockView kind="ADJUST" />} />
                  <Route path="stock/STOCKTAKE" element={<StockList kind="STOCKTAKE" />} />
                  <Route path="stock/STOCKTAKE/new" element={<StockNew kind="STOCKTAKE" />} />
                  <Route path="stock/STOCKTAKE/:id" element={<StockView kind="STOCKTAKE" />} />
                  <Route path="stock/transfers" element={<StockList kind="TRANSFER" />} />
                  <Route path="stock/transfers/new" element={<StockNew kind="TRANSFER" />} />
                  <Route path="stock/transfers/:id" element={<StockView kind="TRANSFER" />} />
                  <Route path="stock/requests" element={<StockList kind="REQUEST" />} />
                  <Route path="stock/requests/new" element={<StockNew kind="REQUEST" />} />
                  <Route path="stock/requests/:id" element={<StockView kind="REQUEST" />} />

                  <Route path="vouchers/:type" element={<VoucherList />} />
                  <Route path="vouchers/new/:type" element={<VoucherNew />} />
                  <Route path="vouchers/view/:id" element={<VoucherView />} />

                  <Route path="import" element={<DataImport />} />
                  <Route path="settings/ewaybill" element={<EwbSettings />} />
                  <Route path="opening-balances" element={<OpeningBalances />} />
                  <Route path="pos/sessions" element={<PosSessions />} />

                  <Route path="reports" element={<ReportManagement />} />
                  <Route path="rewards" element={<Rewards />} />
                  <Route path="reports/run/:id" element={<ReportRun />} />
                  <Route path="reports/customer-outstanding" element={<CustomerOutstandingReport />} />
                  <Route path="reports/receipts" element={<ReceiptReport />} />
                  <Route path="reports/fuel" element={<FuelReport />} />
                  <Route path="claims" element={<ExpenseClaims />} />
                  <Route path="reports/sales" element={<SalesReport />} />
                  <Route path="reports/profit" element={<SalesReport profit />} />
                  <Route path="reports/receivable" element={<AgingReport kind="CUSTOMER" />} />
                  <Route path="reports/payable" element={<AgingReport kind="SUPPLIER" />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
