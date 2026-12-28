import React, { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Upload } from 'lucide-react';
import { formatPkr } from '../../lib/commerce';
import {
  exportCouponsCsv,
  exportCustomersCsv,
  exportFullBackupJson,
  exportOrdersCsv,
  exportProductsCsv,
  exportReviewsCsv,
} from '../../lib/csvExporter';
import type { CsvImportPreviewRow } from '../../lib/csvImporter';
import type {
  CatalogProduct,
  CategoryRecord,
  CouponRecord,
  OrderInternalRecord,
  OrderRecord,
  ProductInternalCost,
  QuestionRecord,
  ReviewRecord,
  ShippingZone,
  StoreSettings,
  UserProfile,
} from '../../types/kajufa';

interface ImportExportTabProps {
  settings: StoreSettings;
  categories: CategoryRecord[];
  products: CatalogProduct[];
  internalsMap: Record<string, ProductInternalCost>;
  shippingZones: ShippingZone[];
  coupons: CouponRecord[];
  orders: OrderRecord[];
  orderInternalsMap: Record<string, OrderInternalRecord>;
  profiles: UserProfile[];
  reviews: ReviewRecord[];
  questions: QuestionRecord[];
  csvMarginPct: number;
  setCsvMarginPct: (v: number) => void;
  csvDiscountPct: number;
  setCsvDiscountPct: (v: number) => void;
  csvZeroProfit: boolean;
  setCsvZeroProfit: (v: boolean) => void;
  csvPreview: CsvImportPreviewRow[];
  importingCsv: boolean;
  skipDuplicates: boolean;
  setSkipDuplicates: (v: boolean) => void;
  onApplyHalfDiscount8: () => void;
  onApplyZeroProfit: () => void;
  onCsvUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onCommitCsvImport: () => Promise<void>;
  onClearPreview: () => void;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export const ImportExportTab: React.FC<ImportExportTabProps> = ({
  settings,
  categories,
  products,
  internalsMap,
  shippingZones,
  coupons,
  orders,
  orderInternalsMap,
  profiles,
  reviews,
  questions,
  csvMarginPct,
  setCsvMarginPct,
  csvDiscountPct,
  setCsvDiscountPct,
  csvZeroProfit,
  setCsvZeroProfit,
  csvPreview,
  importingCsv,
  skipDuplicates,
  setSkipDuplicates,
  onApplyHalfDiscount8,
  onApplyZeroProfit,
  onCsvUpload,
  onCommitCsvImport,
  onClearPreview,
  toast,
}) => {
  const [prodExportCat, setProdExportCat] = useState('all');
  const [prodExportOnlyActive, setProdExportOnlyActive] = useState(false);
  const [orderExportStatus, setOrderExportStatus] = useState('all');

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Bulk Export & Import Hub</h1>
        <p className="text-xs text-slate-500 mt-1">
          Download Excel-ready CSV backups of your store data, edit prices or discounts offline, and re-import in bulk.
        </p>
      </div>

      {/* BULK EXPORT SECTION */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-[#F85606]" />
            <h2 className="text-sm font-extrabold text-[#0F172A]">Bulk Export (CSV & Full Backup)</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              exportFullBackupJson({
                settings,
                categories,
                products,
                productInternals: internalsMap,
                shippingZones,
                coupons,
                orders,
                orderInternals: orderInternalsMap,
                profiles,
                reviews,
                questions,
              });
              toast('Full JSON store backup downloaded!', 'success');
            }}
            className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export Full Store Backup (.JSON)
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Products CSV */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F6F8] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold text-[#0F172A]">Products & Pricing CSV</div>
                <div className="text-[11px] text-slate-500">
                  {products.length} products · includes cost, margin, discount & stock (re-importable)
                </div>
              </div>
              <FileSpreadsheet className="h-4 w-4 text-[#16A34A]" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={prodExportCat}
                onChange={(e) => setProdExportCat(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs flex-1 min-w-[140px]"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodExportOnlyActive}
                  onChange={(e) => setProdExportOnlyActive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#F85606]"
                />
                Active only
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                const count = exportProductsCsv(products, internalsMap, {
                  onlyActive: prodExportOnlyActive,
                  categorySlug: prodExportCat,
                });
                toast(`Exported ${count} products to CSV`, 'success');
              }}
              className="w-full h-9 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download Products CSV
            </button>
          </div>

          {/* Orders CSV */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F6F8] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold text-[#0F172A]">Orders & Profit Sheet CSV</div>
                <div className="text-[11px] text-slate-500">
                  {orders.length} orders · includes COD totals, courier tracking & net profit
                </div>
              </div>
              <FileSpreadsheet className="h-4 w-4 text-[#0F172A]" />
            </div>
            <select
              value={orderExportStatus}
              onChange={(e) => setOrderExportStatus(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
            >
              <option value="all">All Order Statuses</option>
              <option value="pending_verification">Pending Verification</option>
              <option value="stock_checked">Stock Checked</option>
              <option value="ordered_from_supplier">Ordered on Markaz</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
              <option value="returned">Returned</option>
            </select>
            <button
              type="button"
              onClick={() => {
                const count = exportOrdersCsv(orders, orderInternalsMap, orderExportStatus);
                toast(`Exported ${count} orders to CSV`, 'success');
              }}
              className="w-full h-9 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download Orders CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              const n = exportCouponsCsv(coupons);
              toast(`Exported ${n} coupons to CSV`, 'success');
            }}
            className="h-10 px-3 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#F85606]" />
            Coupons CSV ({coupons.length})
          </button>
          <button
            type="button"
            onClick={() => {
              const n = exportCustomersCsv(profiles, orders);
              toast(`Exported ${n} customers to CSV`, 'success');
            }}
            className="h-10 px-3 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#F85606]" />
            Customers CSV ({profiles.length})
          </button>
          <button
            type="button"
            onClick={() => {
              const n = exportReviewsCsv(reviews, questions);
              toast(`Exported ${n} reviews & Q&A rows to CSV`, 'success');
            }}
            className="h-10 px-3 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#F85606]" />
            Reviews & Q&A CSV ({reviews.length + questions.length})
          </button>
        </div>
      </section>

      {/* BULK IMPORT SECTION */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-[#F85606]" />
          <h2 className="text-sm font-extrabold text-[#0F172A]">Bulk Import (Markaz / Shopify or Kajufa CSV)</h2>
        </div>
        <p className="text-xs text-slate-500">
          Duplicate SKUs automatically upsert with price & stock diff preview before saving.
        </p>

        <div className="space-y-3">
          <label
            className={`inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border cursor-pointer transition-colors ${
              csvZeroProfit
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-[#F5F6F8] border-[#E2E8F0] text-[#0F172A] hover:border-slate-300'
            }`}
          >
            <input
              type="checkbox"
              checked={csvZeroProfit}
              onChange={(e) => setCsvZeroProfit(e.target.checked)}
              className="h-4 w-4 accent-[#16A34A]"
            />
            <div>
              <div className="text-xs font-extrabold leading-tight">Add with Zero Profit</div>
              <div className="text-[11px] text-slate-600 leading-tight mt-0.5">
                All products import at exact base cost — Rs. 0 margin, 0% discount, no extra charges.
              </div>
            </div>
          </label>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Default Margin (%)</label>
              <input
                type="number"
                min={0}
                max={200}
                disabled={csvZeroProfit}
                value={csvZeroProfit ? 0 : csvMarginPct}
                onChange={(e) => setCsvMarginPct(Number(e.target.value))}
                className="w-28 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Default Discount (%)</label>
              <input
                type="number"
                min={0}
                max={80}
                disabled={csvZeroProfit}
                value={csvZeroProfit ? 0 : csvDiscountPct}
                onChange={(e) => setCsvDiscountPct(Number(e.target.value))}
                className="w-28 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Select CSV File
              <input type="file" accept=".csv,text/csv" onChange={onCsvUpload} className="hidden" />
            </label>
          </div>
        </div>

        {csvPreview.length > 0 && (() => {
          const newCount = csvPreview.filter((r) => r.status === 'new').length;
          const updateCount = csvPreview.filter((r) => r.status === 'update').length;
          const toCommitCount = skipDuplicates ? newCount : csvPreview.length;
          return (
          <div className="rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="p-3.5 bg-[#F5F6F8] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-xs font-bold text-[#0F172A]">
                  Diff Preview: {newCount} new · {updateCount} duplicates
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#F85606]"
                  />
                  Skip duplicates
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onApplyZeroProfit}
                  className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-700 cursor-pointer"
                >
                  Zero Profit
                </button>
                <button
                  type="button"
                  onClick={onApplyHalfDiscount8}
                  className="px-3 py-1.5 rounded-lg border border-[#F85606]/40 bg-orange-50 hover:bg-orange-100 text-xs font-bold text-[#F85606] cursor-pointer"
                >
                  8% Off on Half
                </button>
                <button
                  type="button"
                  onClick={onClearPreview}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={importingCsv || toCommitCount === 0}
                  onClick={onCommitCsvImport}
                  className="px-4 py-1.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {importingCsv
                    ? 'Importing...'
                    : toCommitCount === 0
                    ? '0 New to Import'
                    : `Commit ${toCommitCount} to Firestore`}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="bg-white border-b border-[#E2E8F0] text-slate-500 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Title</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3 text-right">Base Cost</th>
                    <th className="py-2 px-3 text-right">Retail</th>
                    <th className="py-2 px-3 text-right">Disc %</th>
                    <th className="py-2 px-3 text-right">Diff</th>
                    <th className="py-2 px-3 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {csvPreview.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3">
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            row.status === 'new' ? 'text-[#16A34A]' : 'text-[#D97706]'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 max-w-xs truncate font-medium">{row.title}</td>
                      <td className="py-2 px-3 font-mono text-slate-500">{row.sku}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatPkr(row.basePricePkr)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold tabular-nums">
                        {formatPkr(row.finalUnitPricePkr)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#F85606]">
                        {row.productDiscountPercent}%
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {row.priceDiffPkr === 0
                          ? '—'
                          : `${row.priceDiffPkr > 0 ? '+' : ''}${formatPkr(row.priceDiffPkr)}`}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{row.stockQty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          );
        })()}
      </section>
    </div>
  );
};
