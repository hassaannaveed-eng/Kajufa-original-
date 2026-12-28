import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Percent,
  Plus,
  Trash2,
} from 'lucide-react';
import { ProductImage } from '../BrandUI';
import { formatPkr } from '../../lib/commerce';
import { exportProductsCsv } from '../../lib/csvExporter';
import type { CatalogProduct, CategoryRecord, ProductInternalCost } from '../../types/kajufa';

interface CatalogManagerTabProps {
  products: CatalogProduct[];
  categories: CategoryRecord[];
  internalsMap: Record<string, ProductInternalCost>;
  onAddProduct: () => void;
  onEditProduct: (product: CatalogProduct) => void;
  onDuplicateProduct: (product: CatalogProduct) => void;
  onToggleActive: (product: CatalogProduct) => Promise<void>;
  onDeleteProduct: (product: CatalogProduct) => Promise<void>;
  onBulkApplyDiscount: (productIds: string[], discountPct: number) => Promise<void>;
  onBulkSetActive: (productIds: string[], isActive: boolean) => Promise<void>;
  onBulkAdjustMargin: (productIds: string[], marginPct: number) => Promise<void>;
  onBulkDelete: (productIds: string[]) => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

type CatalogFilter = 'all' | 'active' | 'hidden' | 'low_stock' | 'out_of_stock' | 'discounted';

export const CatalogManagerTab: React.FC<CatalogManagerTabProps> = ({
  products,
  categories,
  internalsMap,
  onAddProduct,
  onEditProduct,
  onDuplicateProduct,
  onToggleActive,
  onDeleteProduct,
  onBulkApplyDiscount,
  onBulkSetActive,
  onBulkAdjustMargin,
  onBulkDelete,
  toast,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<CatalogFilter>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDiscountVal, setBulkDiscountVal] = useState(15);
  const [bulkMarginVal, setBulkMarginVal] = useState(25);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.categorySlug !== catFilter) return false;
      if (statusFilter === 'active' && !p.isActive) return false;
      if (statusFilter === 'hidden' && p.isActive) return false;
      if (statusFilter === 'low_stock' && !(p.stockQty > 0 && p.stockQty <= p.lowStockThreshold)) return false;
      if (statusFilter === 'out_of_stock' && p.stockQty > 0) return false;
      if (statusFilter === 'discounted' && !(p.productDiscountPercent > 0)) return false;
      if (q && !`${p.title} ${p.sku} ${p.categoryName} ${p.subCategory}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, search, catFilter, statusFilter]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => selectedIds.includes(p.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filtered.some((p) => p.id === id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((p) => p.id)]);
      setSelectedIds([...merged]);
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runBulk = async (fn: () => Promise<void>) => {
    setBulkBusy(true);
    try {
      await fn();
      setSelectedIds([]);
      setConfirmBulkDelete(false);
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Products, Pricing & Discounts</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Edit any product individually, change prices or discounts manually, or apply bulk updates to selected items.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const count = exportProductsCsv(filtered, internalsMap);
              toast(`Exported ${count} visible products to CSV`, 'success');
            }}
            className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#F85606]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onAddProduct}
            className="h-9 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add New Product
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-3 flex flex-wrap items-center gap-2.5">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search title, SKU, category..."
          className="h-9 flex-1 min-w-[200px] px-3 rounded-lg border border-[#E2E8F0] text-xs"
        />
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as CatalogFilter)}
          className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
        >
          <option value="all">All Status ({products.length})</option>
          <option value="active">Active ({products.filter((p) => p.isActive).length})</option>
          <option value="hidden">Hidden ({products.filter((p) => !p.isActive).length})</option>
          <option value="discounted">
            Discounted ({products.filter((p) => p.productDiscountPercent > 0).length})
          </option>
          <option value="low_stock">
            Low Stock ({products.filter((p) => p.stockQty > 0 && p.stockQty <= p.lowStockThreshold).length})
          </option>
          <option value="out_of_stock">
            Out of Stock ({products.filter((p) => p.stockQty <= 0).length})
          </option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#0F172A] text-white rounded-xl p-3.5 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-extrabold text-[#F85606]">{selectedIds.length} selected</span>

          <div className="flex items-center gap-1.5">
            <Percent className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="number"
              min={0}
              max={90}
              value={bulkDiscountVal}
              onChange={(e) => setBulkDiscountVal(Number(e.target.value))}
              className="w-16 h-7 px-2 rounded bg-slate-800 border border-slate-700 text-white font-mono text-xs"
            />
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk(() => onBulkApplyDiscount(selectedIds, bulkDiscountVal))}
              className="h-7 px-2.5 rounded bg-[#F85606] hover:bg-[#EA580C] font-bold cursor-pointer"
            >
              Set Disc %
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk(() => onBulkApplyDiscount(selectedIds, 0))}
              className="h-7 px-2.5 rounded bg-slate-700 hover:bg-slate-600 font-semibold cursor-pointer"
            >
              Clear Disc
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Margin %:</span>
            <input
              type="number"
              min={0}
              max={200}
              value={bulkMarginVal}
              onChange={(e) => setBulkMarginVal(Number(e.target.value))}
              className="w-16 h-7 px-2 rounded bg-slate-800 border border-slate-700 text-white font-mono text-xs"
            />
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk(() => onBulkAdjustMargin(selectedIds, bulkMarginVal))}
              className="h-7 px-2.5 rounded bg-sky-600 hover:bg-sky-500 font-bold cursor-pointer"
            >
              Apply Margin
            </button>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk(() => onBulkSetActive(selectedIds, true))}
              className="h-7 px-2.5 rounded bg-[#16A34A] hover:bg-emerald-700 font-bold cursor-pointer"
            >
              Show
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk(() => onBulkSetActive(selectedIds, false))}
              className="h-7 px-2.5 rounded bg-slate-600 hover:bg-slate-500 font-bold cursor-pointer"
            >
              Hide
            </button>
            {!confirmBulkDelete ? (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmBulkDelete(true)}
                className="h-7 px-2.5 rounded bg-[#DC2626] hover:bg-rose-700 font-bold cursor-pointer"
              >
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => runBulk(() => onBulkDelete(selectedIds))}
                  className="h-7 px-2.5 rounded bg-[#DC2626] font-extrabold cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(false)}
                  className="h-7 px-2 rounded bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Products Table */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[860px]">
          <thead className="bg-[#F5F6F8] border-b border-[#E2E8F0] text-slate-500">
            <tr>
              <th className="py-2.5 px-3 w-10">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="h-4 w-4 accent-[#F85606] cursor-pointer"
                />
              </th>
              <th className="py-2.5 px-3 font-semibold">Product</th>
              <th className="py-2.5 px-3 font-semibold">SKU</th>
              <th className="py-2.5 px-3 font-semibold text-right">Cost</th>
              <th className="py-2.5 px-3 font-semibold text-right">Retail</th>
              <th className="py-2.5 px-3 font-semibold text-right">Disc %</th>
              <th className="py-2.5 px-3 font-semibold text-right">Profit</th>
              <th className="py-2.5 px-3 font-semibold text-right">Stock</th>
              <th className="py-2.5 px-3 font-semibold text-center">Status</th>
              <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((p) => {
              const info = internalsMap[p.id];
              const cost = info?.basePricePkr ?? 0;
              const profit = p.finalUnitPricePkr - cost;
              const isSelected = selectedIds.includes(p.id);
              return (
                <tr key={p.id} className={isSelected ? 'bg-orange-50/40' : 'hover:bg-slate-50'}>
                  <td className="py-2.5 px-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleOne(p.id)}
                      className="h-4 w-4 accent-[#F85606] cursor-pointer"
                    />
                  </td>
                  <td className="py-2.5 px-3 max-w-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="h-10 w-10 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0">
                        <ProductImage src={p.images[0]} alt={p.title} className="h-full w-full object-contain" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F172A] truncate">{p.title}</div>
                        <div className="text-[11px] text-slate-500 truncate">{p.categoryName}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-500">{p.sku}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatPkr(cost)}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    <div className="font-bold text-[#F85606]">{formatPkr(p.finalUnitPricePkr)}</div>
                    {p.compareAtPricePkr > p.finalUnitPricePkr && (
                      <div className="text-[10px] text-slate-400 line-through">
                        {formatPkr(p.compareAtPricePkr)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                    {p.productDiscountPercent > 0 ? `-${p.productDiscountPercent}%` : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${
                      profit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {formatPkr(profit)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${
                      p.stockQty <= 0
                        ? 'text-[#DC2626]'
                        : p.stockQty <= p.lowStockThreshold
                          ? 'text-[#D97706]'
                          : 'text-[#0F172A]'
                    }`}
                  >
                    {p.stockQty}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span
                      className={`text-[10px] font-bold uppercase ${
                        p.isActive ? 'text-[#16A34A]' : 'text-slate-400'
                      }`}
                    >
                      {p.isActive ? 'Active' : 'Hidden'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {confirmDeleteId === p.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteProduct(p);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 rounded bg-[#DC2626] text-white text-[10px] font-bold cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-slate-200 text-[10px] font-semibold cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditProduct(p)}
                          title="Edit product, price & discount"
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-[#0F172A] hover:text-white hover:border-[#0F172A] transition-colors cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateProduct(p)}
                          title="Duplicate product"
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleActive(p)}
                          title={p.isActive ? 'Hide from store' : 'Show on store'}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          {p.isActive ? (
                            <Eye className="h-3.5 w-3.5 text-[#16A34A]" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          title="Delete product"
                          className="p-1.5 rounded-lg border border-slate-200 text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} className="py-10 text-center text-xs text-slate-500">
                  No products match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
