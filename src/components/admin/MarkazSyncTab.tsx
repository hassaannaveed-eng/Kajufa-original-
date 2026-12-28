import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { formatPkr } from '../../lib/commerce';
import type { CatalogProduct, ProductInternalCost } from '../../types/kajufa';

export interface MarkazSyncPrefs {
  autoCheckOnOpen: boolean;
  intervalMinutes: number; // 0 = off, else auto-check timer while admin tab stays open
  outOfStockAction: 'zero_stock' | 'hide_product';
  autoRestock: boolean;
  restockQty: number;
  autoUpdatePrice: boolean;
}

export interface MarkazSyncRowResult {
  productId: string;
  title: string;
  sku: string;
  url: string;
  status: 'in_stock' | 'out_of_stock' | 'not_found' | 'error';
  previousCostPkr: number;
  markazPricePkr: number | null;
  actionTaken: string;
  reason?: string;
  checkedAt: string;
}

interface MarkazSyncTabProps {
  products: CatalogProduct[];
  internalsMap: Record<string, ProductInternalCost>;
  prefs: MarkazSyncPrefs;
  onUpdatePrefs: (next: MarkazSyncPrefs) => void;
  syncing: boolean;
  lastSyncAt: string | null;
  lastResults: MarkazSyncRowResult[];
  onRunSync: () => Promise<void>;
}

export const MarkazSyncTab: React.FC<MarkazSyncTabProps> = ({
  products,
  internalsMap,
  prefs,
  onUpdatePrefs,
  syncing,
  lastSyncAt,
  lastResults,
  onRunSync,
}) => {
  const linkedCount = products.filter((p) => {
    const u = internalsMap[p.id]?.markazUrl || '';
    return u.includes('markaz.app/shop/product/');
  }).length;

  const outOfStockCount = products.filter((p) => p.stockQty <= 0).length;
  const resultCounts = {
    inStock: lastResults.filter((r) => r.status === 'in_stock').length,
    outOfStock: lastResults.filter((r) => r.status === 'out_of_stock' || r.status === 'not_found').length,
    errors: lastResults.filter((r) => r.status === 'error').length,
    changed: lastResults.filter((r) => r.actionTaken !== 'No change' && r.actionTaken !== 'Skipped').length,
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Markaz Auto Stock Sync</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Checks every linked Markaz product page live and automatically marks out-of-stock items on Kajufa.
          </p>
        </div>
        <button
          type="button"
          disabled={syncing || linkedCount === 0}
          onClick={() => void onRunSync()}
          className="h-10 px-5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Checking Markaz...' : `Check All Stock Now (${linkedCount})`}
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Linked Products</div>
          <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">{linkedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Currently Out of Stock</div>
          <div className="mt-1 text-2xl font-extrabold text-[#DC2626] tabular-nums">{outOfStockCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Last Check Updated</div>
          <div className="mt-1 text-2xl font-extrabold text-[#16A34A] tabular-nums">
            {lastResults.length > 0 ? resultCounts.changed : '—'}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Last Synced</div>
          <div className="mt-1 text-sm font-bold text-[#0F172A] tabular-nums">
            {lastSyncAt ? new Date(lastSyncAt).toLocaleString() : 'Never'}
          </div>
        </div>
      </div>

      {/* Sync Rules */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
        <h2 className="text-sm font-extrabold text-[#0F172A]">Auto-Update Rules</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] cursor-pointer">
            <div>
              <div className="font-bold text-[#0F172A]">Auto-check when Owner opens Admin</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Automatically runs in the background if the last check is older than 60 minutes.
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.autoCheckOnOpen}
              onChange={(e) => onUpdatePrefs({ ...prefs, autoCheckOnOpen: e.target.checked })}
              className="h-4 w-4 mt-0.5 accent-[#F85606] shrink-0"
            />
          </label>

          <div className="p-3 rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] space-y-1.5">
            <div className="font-bold text-[#0F172A]">Auto-repeat while Admin stays open</div>
            <select
              value={prefs.intervalMinutes}
              onChange={(e) => onUpdatePrefs({ ...prefs, intervalMinutes: Number(e.target.value) })}
              className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
            >
              <option value={0}>Off (only on open / manual)</option>
              <option value={30}>Every 30 minutes</option>
              <option value={60}>Every 1 hour</option>
              <option value={180}>Every 3 hours</option>
            </select>
          </div>

          <div className="p-3 rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] space-y-1.5">
            <div className="font-bold text-[#0F172A]">When Out of Stock on Markaz</div>
            <select
              value={prefs.outOfStockAction}
              onChange={(e) =>
                onUpdatePrefs({
                  ...prefs,
                  outOfStockAction: e.target.value as 'zero_stock' | 'hide_product',
                })
              }
              className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
            >
              <option value="zero_stock">Set Stock = 0 (show Out of Stock badge)</option>
              <option value="hide_product">Set Stock = 0 &amp; hide from storefront</option>
            </select>
          </div>

          <div className="p-3 rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] space-y-2">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-bold text-[#0F172A]">Auto-restock when back on Markaz</span>
              <input
                type="checkbox"
                checked={prefs.autoRestock}
                onChange={(e) => onUpdatePrefs({ ...prefs, autoRestock: e.target.checked })}
                className="h-4 w-4 accent-[#16A34A]"
              />
            </label>
            <div className="flex items-center gap-2 text-[11px] text-slate-600">
              <span>Restore stock qty to:</span>
              <input
                type="number"
                min={1}
                max={500}
                value={prefs.restockQty}
                onChange={(e) =>
                  onUpdatePrefs({ ...prefs, restockQty: Math.max(1, Number(e.target.value) || 20) })
                }
                className="w-16 h-7 px-2 rounded border border-[#E2E8F0] bg-white font-mono text-xs"
              />
            </div>
          </div>

          <label className="sm:col-span-2 flex items-start justify-between gap-3 p-3 rounded-lg bg-amber-50/60 border border-amber-200 cursor-pointer">
            <div>
              <div className="font-bold text-[#0F172A]">
                Auto-update wholesale cost &amp; retail price when Markaz price changes
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                Recalculates selling price using each product&apos;s saved margin % and discount %. Off by default so manual prices aren&apos;t overwritten unexpectedly.
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.autoUpdatePrice}
              onChange={(e) => onUpdatePrefs({ ...prefs, autoUpdatePrice: e.target.checked })}
              className="h-4 w-4 mt-0.5 accent-[#F85606] shrink-0"
            />
          </label>
        </div>

        <p className="text-[11px] text-slate-500">
          Note: Sync runs securely through your Kajufa server whenever you click Check Now, open this Admin dashboard, or leave this tab open with a repeat timer enabled.
        </p>
      </section>

      {/* Results Table */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F5F6F8] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-extrabold text-[#0F172A]">
            Live Check Report ({lastResults.length} checked)
          </div>
          {lastResults.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 font-semibold">
              <span className="text-[#16A34A]">{resultCounts.inStock} In Stock</span>
              <span className="text-[#DC2626]">{resultCounts.outOfStock} Out / Removed</span>
              {resultCounts.errors > 0 && (
                <span className="text-[#D97706]">{resultCounts.errors} Unreadable</span>
              )}
            </div>
          )}
        </div>

        {lastResults.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Click <strong>Check All Stock Now</strong> above to scan all {linkedCount} linked Markaz products live.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="bg-white border-b border-[#E2E8F0] text-slate-500 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Product</th>
                  <th className="py-2.5 px-3 font-semibold">Markaz Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Prev Cost</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Live Markaz</th>
                  <th className="py-2.5 px-3 font-semibold">Action Taken</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lastResults.map((row) => {
                  const priceChanged =
                    row.markazPricePkr != null &&
                    row.previousCostPkr > 0 &&
                    row.markazPricePkr !== row.previousCostPkr;
                  return (
                    <tr key={row.productId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 max-w-xs">
                        <div className="font-semibold text-[#0F172A] truncate">{row.title}</div>
                        <div className="text-[11px] font-mono text-slate-400">{row.sku}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {row.status === 'in_stock' && (
                          <span className="inline-flex items-center gap-1 font-bold text-[#16A34A]">
                            <CheckCircle2 className="h-3.5 w-3.5" /> In Stock
                          </span>
                        )}
                        {(row.status === 'out_of_stock' || row.status === 'not_found') && (
                          <span className="inline-flex items-center gap-1 font-bold text-[#DC2626]">
                            <XCircle className="h-3.5 w-3.5" />
                            {row.status === 'not_found' ? 'Removed (404)' : 'Out of Stock'}
                          </span>
                        )}
                        {row.status === 'error' && (
                          <span
                            className="inline-flex items-center gap-1 font-semibold text-[#D97706]"
                            title={row.reason}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" /> {row.reason || 'Error'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatPkr(row.previousCostPkr)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${
                          priceChanged
                            ? row.markazPricePkr! > row.previousCostPkr
                              ? 'text-[#DC2626]'
                              : 'text-[#16A34A]'
                            : 'text-[#0F172A]'
                        }`}
                      >
                        {row.markazPricePkr != null ? formatPkr(row.markazPricePkr) : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{row.actionTaken}</td>
                      <td className="py-2.5 px-3 text-right">
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#F85606] hover:underline font-semibold"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
