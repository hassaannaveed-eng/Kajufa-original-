import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Plus,
  Save,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_COUPONS, formatPkr, stripNullish } from '../../lib/commerce';
import { exportCouponsCsv } from '../../lib/csvExporter';
import type { CategoryRecord, CouponDiscountType, CouponRecord } from '../../types/kajufa';

interface CouponsManagerTabProps {
  coupons: CouponRecord[];
  categories: CategoryRecord[];
  onSaveCoupon: (docId: string, payload: Record<string, unknown>, record: CouponRecord) => Promise<void>;
  onToggleCouponActive: (coupon: CouponRecord) => Promise<void>;
  onDeleteCoupon: (coupon: CouponRecord) => Promise<void>;
  onRestoreDefaultCoupons?: () => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export const CouponsManagerTab: React.FC<CouponsManagerTabProps> = ({
  coupons,
  categories,
  onSaveCoupon,
  onToggleCouponActive,
  onDeleteCoupon,
  onRestoreDefaultCoupons,
  toast,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<CouponDiscountType>('percent');
  const [discountValue, setDiscountValue] = useState<string>('10');
  const [minSubtotalPkr, setMinSubtotalPkr] = useState<string>('1500');
  const [maxDiscountPkr, setMaxDiscountPkr] = useState<string>('500');
  const [eligibleCategorySlug, setEligibleCategorySlug] = useState<string>('');
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [usageLimitTotal, setUsageLimitTotal] = useState<string>('500');
  const [usageLimitPerUser, setUsageLimitPerUser] = useState<string>('2');
  const [startsAt, setStartsAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiresAt, setExpiresAt] = useState('2028-12-31');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [restoringDefaults, setRestoringDefaults] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const missingDefaultsCount = DEFAULT_COUPONS.filter(
    (d) => !coupons.some((c) => c.code.toUpperCase() === d.code.toUpperCase())
  ).length;

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setDescription('');
    setDiscountType('percent');
    setDiscountValue('10');
    setMinSubtotalPkr('1500');
    setMaxDiscountPkr('500');
    setEligibleCategorySlug('');
    setFirstOrderOnly(false);
    setUsageLimitTotal('500');
    setUsageLimitPerUser('2');
    setStartsAt(new Date().toISOString().slice(0, 10));
    setExpiresAt('2028-12-31');
    setIsActive(true);
    setFormError('');
  };

  const loadForEdit = (c: CouponRecord) => {
    setEditingId(c.id);
    setCode(c.code);
    setDescription(c.description || '');
    setDiscountType(c.discountType);
    setDiscountValue(String(c.discountValue));
    setMinSubtotalPkr(String(c.minSubtotalPkr ?? 0));
    setMaxDiscountPkr(c.maxDiscountPkr != null ? String(c.maxDiscountPkr) : '');
    setEligibleCategorySlug(c.eligibleCategorySlug || '');
    setFirstOrderOnly(Boolean(c.firstOrderOnly));
    setUsageLimitTotal(c.usageLimitTotal != null ? String(c.usageLimitTotal) : '');
    setUsageLimitPerUser(String(c.usageLimitPerUser ?? 1));
    setStartsAt((c.startsAt || new Date().toISOString()).slice(0, 10));
    setExpiresAt(c.expiresAt ? c.expiresAt.slice(0, 10) : '');
    setIsActive(c.isActive);
    setFormError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 2 || cleanCode.length > 40) {
      setFormError('Coupon code must be 2–40 characters (letters, numbers, dash, underscore).');
      return;
    }

    const val = Number(discountValue);
    if (!Number.isFinite(val) || val <= 0) {
      setFormError('Discount value must be greater than 0.');
      return;
    }
    if (discountType === 'percent' && val > 100) {
      setFormError('Percentage discount cannot exceed 100%.');
      return;
    }

    const minSub = Math.max(0, Number(minSubtotalPkr) || 0);
    const maxDiscRaw = maxDiscountPkr.trim();
    const maxDiscNum = maxDiscRaw !== '' ? Number(maxDiscRaw) : undefined;
    if (maxDiscNum !== undefined && (!Number.isFinite(maxDiscNum) || maxDiscNum < 0)) {
      setFormError('Max discount must be a valid non-negative number.');
      return;
    }

    const totalLimitRaw = usageLimitTotal.trim();
    const totalLimitNum = totalLimitRaw !== '' ? Math.max(0, Math.round(Number(totalLimitRaw))) : undefined;
    const perUserNum = Math.max(1, Math.round(Number(usageLimitPerUser) || 1));

    const startsIso = startsAt ? `${startsAt}T00:00:00.000Z` : new Date().toISOString();
    const expiresIso = expiresAt ? `${expiresAt}T23:59:59.000Z` : undefined;
    const existing = coupons.find((c) => c.id === (editingId || cleanCode));
    const nowIso = new Date().toISOString();

    const record: CouponRecord = {
      id: cleanCode,
      code: cleanCode,
      description: (
        description.trim() ||
        `${discountType === 'percent' ? `${val}%` : formatPkr(val)} off${minSub > 0 ? ` above ${formatPkr(minSub)}` : ''}`
      ).slice(0, 200),
      discountType,
      discountValue: val,
      ...(maxDiscNum !== undefined && maxDiscNum > 0 ? { maxDiscountPkr: Math.round(maxDiscNum) } : {}),
      minSubtotalPkr: Math.round(minSub),
      firstOrderOnly,
      ...(eligibleCategorySlug ? { eligibleCategorySlug } : {}),
      ...(totalLimitNum !== undefined && totalLimitNum > 0 ? { usageLimitTotal: totalLimitNum } : {}),
      usageCountTotal: existing?.usageCountTotal ?? 0,
      usageLimitPerUser: perUserNum,
      startsAt: startsIso,
      ...(expiresIso ? { expiresAt: expiresIso } : {}),
      isActive,
    };

    // Strip any null/undefined keys so Firestore rules `isOptNumber`/`isOptString` pass 100%
    const firestorePayload = stripNullish({
      id: record.id,
      code: record.code,
      description: record.description,
      discountType: record.discountType,
      discountValue: record.discountValue,
      maxDiscountPkr: record.maxDiscountPkr,
      minSubtotalPkr: record.minSubtotalPkr,
      firstOrderOnly: record.firstOrderOnly,
      eligibleCategorySlug: record.eligibleCategorySlug,
      usageLimitTotal: record.usageLimitTotal,
      usageCountTotal: record.usageCountTotal,
      usageLimitPerUser: record.usageLimitPerUser,
      startsAt: record.startsAt,
      expiresAt: record.expiresAt,
      isActive: record.isActive,
      updatedAt: nowIso,
    });

    setSaving(true);
    try {
      await onSaveCoupon(cleanCode, firestorePayload, record);
      resetForm();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save coupon.';
      setFormError(msg);
      toast(`Coupon failed: ${msg}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Coupons & Discount Codes</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Create, edit, pause, or delete percentage and flat PKR promo codes. Leave Max Discount blank for no cap.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {missingDefaultsCount > 0 && onRestoreDefaultCoupons && (
            <button
              type="button"
              disabled={restoringDefaults}
              onClick={async () => {
                setRestoringDefaults(true);
                try {
                  await onRestoreDefaultCoupons();
                } finally {
                  setRestoringDefaults(false);
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-amber-300" />
              {restoringDefaults ? 'Adding...' : `Add Default Vouchers (${missingDefaultsCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const n = exportCouponsCsv(coupons);
              toast(`Exported ${n} coupons to CSV`, 'success');
            }}
            className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#F85606]" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Create / Edit Form */}
      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[#0F172A]">
            {editingId ? `Editing Coupon: ${editingId}` : 'Create New Coupon'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 hover:text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" /> Cancel Edit
            </button>
          )}
        </div>

        {formError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-[#DC2626] flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Coupon Code *</label>
            <input
              required
              disabled={Boolean(editingId)}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
              placeholder="e.g. EID15"
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] disabled:bg-slate-100 text-xs font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount Type</label>
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as CouponDiscountType)}
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs bg-white"
            >
              <option value="percent">Percentage (%)</option>
              <option value="fixed_pkr">Flat PKR (Rs.)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Discount Value ({discountType === 'percent' ? '%' : 'Rs.'}) *
            </label>
            <input
              required
              type="number"
              min={1}
              max={discountType === 'percent' ? 100 : 500000}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Min Subtotal (PKR)</label>
            <input
              type="number"
              min={0}
              value={minSubtotalPkr}
              onChange={(e) => setMinSubtotalPkr(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Max Discount Cap (PKR, optional)
            </label>
            <input
              type="number"
              min={0}
              value={maxDiscountPkr}
              onChange={(e) => setMaxDiscountPkr(e.target.value)}
              placeholder="Leave blank for no cap"
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Category Scope</label>
            <select
              value={eligibleCategorySlug}
              onChange={(e) => setEligibleCategorySlug(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs bg-white"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Total Usage Limit</label>
            <input
              type="number"
              min={1}
              value={usageLimitTotal}
              onChange={(e) => setUsageLimitTotal(e.target.value)}
              placeholder="e.g. 500"
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Limit Per Customer</label>
            <input
              type="number"
              min={1}
              value={usageLimitPerUser}
              onChange={(e) => setUsageLimitPerUser(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Starts</label>
              <input
                type="date"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Expires</label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short promo note (e.g. Eid Sale 15% off on orders above Rs. 2,000)"
              className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
            <input
              type="checkbox"
              checked={firstOrderOnly}
              onChange={(e) => setFirstOrderOnly(e.target.checked)}
              className="h-4 w-4 accent-[#F85606]"
            />
            First-order customers only
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#16A34A]"
            />
            Active (usable at checkout)
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="h-9 px-5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {saving ? 'Saving...' : editingId ? 'Update Coupon' : 'Create Coupon'}
        </button>
      </form>

      {/* Existing Coupons List */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] divide-y divide-slate-100">
        {coupons.map((c) => (
          <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono font-extrabold text-sm text-[#0F172A]">{c.code}</span>
                <span
                  className={`text-[10px] font-bold uppercase ${
                    c.isActive ? 'text-[#16A34A]' : 'text-slate-400'
                  }`}
                >
                  {c.isActive ? 'Active' : 'Paused'}
                </span>
                {c.firstOrderOnly && (
                  <span className="text-[10px] font-semibold text-amber-700">1st Order</span>
                )}
                {c.eligibleCategorySlug && (
                  <span className="text-[10px] font-semibold text-sky-700">
                    {c.eligibleCategorySlug}
                  </span>
                )}
              </div>
              <div className="text-slate-600">{c.description}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                Min {formatPkr(c.minSubtotalPkr)}
                {c.maxDiscountPkr != null ? ` · Cap ${formatPkr(c.maxDiscountPkr)}` : ' · No cap'}
                {' · '}Used {c.usageCountTotal ?? 0}
                {c.usageLimitTotal ? `/${c.usageLimitTotal}` : ''}
                {c.expiresAt ? ` · Exp ${c.expiresAt.slice(0, 10)}` : ''}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm text-[#F85606] tabular-nums mr-1">
                {c.discountType === 'percent' ? `${c.discountValue}%` : formatPkr(c.discountValue)}
              </span>
              <button
                type="button"
                onClick={() => onToggleCouponActive(c)}
                title={c.isActive ? 'Pause coupon' : 'Activate coupon'}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                {c.isActive ? (
                  <ToggleRight className="h-4 w-4 text-[#16A34A]" />
                ) : (
                  <ToggleLeft className="h-4 w-4 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => loadForEdit(c)}
                title="Edit coupon"
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-[#0F172A] hover:text-white cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
              {confirmDeleteId === c.id ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteCoupon(c);
                      setConfirmDeleteId(null);
                    }}
                    className="px-2 py-1 rounded bg-[#DC2626] text-white text-[10px] font-bold cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-2 py-1 rounded border border-slate-200 text-[10px] cursor-pointer"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(c.id)}
                  title="Delete coupon"
                  className="p-1.5 rounded-lg border border-slate-200 text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
        {coupons.length === 0 && (
          <p className="p-6 text-center text-xs text-slate-500">
            No Firestore coupons yet. Use the form above to create your first coupon or click &ldquo;Add Default Vouchers&rdquo;.
          </p>
        )}
      </div>
    </div>
  );
};
