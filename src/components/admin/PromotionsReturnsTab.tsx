import React, { useMemo, useState } from 'react';
import {
  Gift,
  Megaphone,
  MessageCircle,
  RotateCcw,
  Save,
  Search,
  Zap,
} from 'lucide-react';
import { formatPkr } from '../../lib/commerce';
import type {
  CatalogProduct,
  CategoryRecord,
  ReferralClaimRecord,
  ReturnRequestRecord,
  ReturnRequestStatus,
  StoreSettings,
} from '../../types/kajufa';

interface PromotionsReturnsTabProps {
  mode: 'promotions' | 'returns';
  settingsDraft: StoreSettings;
  setSettingsDraft: React.Dispatch<React.SetStateAction<StoreSettings>>;
  products: CatalogProduct[];
  categories: CategoryRecord[];
  onSaveSettings: (e: React.FormEvent) => Promise<void>;
  returnRequests: ReturnRequestRecord[];
  referralClaims: ReferralClaimRecord[];
  onUpdateReturnStatus: (req: ReturnRequestRecord, status: ReturnRequestStatus, adminNote: string) => Promise<void>;
  onUpdateReferralStatus: (claim: ReferralClaimRecord, status: ReferralClaimRecord['status']) => Promise<void>;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const PromotionsReturnsTab: React.FC<PromotionsReturnsTabProps> = ({
  mode,
  settingsDraft,
  setSettingsDraft,
  products,
  categories,
  onSaveSettings,
  returnRequests,
  referralClaims,
  onUpdateReturnStatus,
  onUpdateReferralStatus,
}) => {
  const [prodQuery, setProdQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [slide2Failed, setSlide2Failed] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const selectedIds = useMemo(
    () => (Array.isArray(settingsDraft.flashSaleProductIds) ? settingsDraft.flashSaleProductIds : []),
    [settingsDraft.flashSaleProductIds]
  );

  const filteredProducts = useMemo(() => {
    const q = prodQuery.trim().toLowerCase();
    return products
      .filter((p) => p.isActive)
      .filter((p) => !q || `${p.title} ${p.sku} ${p.categoryName}`.toLowerCase().includes(q))
      .slice(0, 30);
  }, [prodQuery, products]);

  const toggleFlashProduct = (id: string) => {
    setSettingsDraft((prev) => {
      const current = Array.isArray(prev.flashSaleProductIds) ? prev.flashSaleProductIds : [];
      if (current.includes(id)) {
        return { ...prev, flashSaleProductIds: current.filter((x) => x !== id) };
      }
      if (current.length >= 20) return prev;
      return { ...prev, flashSaleProductIds: [...current, id] };
    });
  };

  if (mode === 'promotions') {
    return (
      <form
        onSubmit={async (e) => {
          setSaving(true);
          try {
            await onSaveSettings(e);
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-6 max-w-4xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#0F172A]">Flash Sale & Storefront Banners</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Amazon-safe native promotions managed live from Kajufa Admin — zero third-party ad SDKs.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save & Publish Live'}
          </button>
        </div>

        {/* 1. Daraz-Style Flash Sale Countdown */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-[#F85606]" />
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Flash Sale Countdown Section</h2>
                <p className="text-[11px] text-slate-500">Auto-hides gracefully when disabled or after the end time passes.</p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settingsDraft.flashSaleEnabled)}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, flashSaleEnabled: e.target.checked }))}
                className="h-5 w-5 accent-[#F85606]"
              />
              Active
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sale Title</label>
              <input
                value={settingsDraft.flashSaleTitle || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, flashSaleTitle: e.target.value }))}
                placeholder="e.g. Flash Sale"
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sale Ends At</label>
              <input
                type="datetime-local"
                value={toDatetimeLocalValue(settingsDraft.flashSaleEndsAt)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSettingsDraft((s) => ({
                    ...s,
                    flashSaleEndsAt: val ? new Date(val).toISOString() : '',
                  }));
                }}
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Featured Products ({selectedIds.length}/20 selected — leave empty to auto-pick top discounts)
              </span>
              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  value={prodQuery}
                  onChange={(e) => setProdQuery(e.target.value)}
                  placeholder="Search product or SKU..."
                  className="w-full h-8 pl-8 pr-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
              {filteredProducts.map((p) => {
                const checked = selectedIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleFlashProduct(p.id)}
                    className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      checked
                        ? 'border-[#F85606] bg-orange-50'
                        : 'border-[#E2E8F0] bg-white hover:border-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      readOnly
                      checked={checked}
                      className="h-4 w-4 accent-[#F85606] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0F172A] truncate">{p.title}</div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        {formatPkr(p.finalUnitPricePkr)}
                        {p.productDiscountPercent > 0 ? ` · -${Math.round(p.productDiscountPercent)}%` : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Editable Announcement, Hero & Featured Promo Banner */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Megaphone className="h-5 w-5 text-[#0F172A]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#0F172A]">Storefront Banners & Top Announcement</h2>
              <p className="text-[11px] text-slate-500">Update promos live without touching code or adding ad SDKs.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Top Announcement Bar Text (leave blank to hide)
              </label>
              <input
                value={settingsDraft.announcementText || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, announcementText: e.target.value }))}
                placeholder="e.g. Free Delivery across Pakistan on orders above Rs. 3,500!"
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Extra / Flash Sale Hero Banner Image URL (adds as Slide 2 — your original Kajufa banner stays safe as Slide 1)
              </label>
              <div className="flex gap-2">
                <input
                  value={settingsDraft.heroBannerUrl || ''}
                  onChange={(e) => {
                    setSlide2Failed(false);
                    setSettingsDraft((s) => ({ ...s, heroBannerUrl: e.target.value }));
                  }}
                  placeholder="https://example.com/flash-sale-banner.jpg (direct image URL)"
                  className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
                {settingsDraft.heroBannerUrl?.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setSlide2Failed(false);
                      setSettingsDraft((s) => ({ ...s, heroBannerUrl: '' }));
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="rounded-lg border border-[#E2E8F0] overflow-hidden bg-slate-50">
                  <div className="aspect-[16/7] w-full overflow-hidden bg-[#0F172A]">
                    <img
                      src="/assets/aistudio/1797150525844_4072a58a.jpg"
                      alt="Slide 1 Original Kajufa Banner"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="px-2 py-1 text-[10px] font-bold text-[#0F172A]">
                    Slide 1 · Original Banner (Always Kept)
                  </div>
                </div>
                {settingsDraft.heroBannerUrl?.trim() ? (
                  <div
                    className={`rounded-lg border overflow-hidden ${
                      slide2Failed ? 'border-rose-300 bg-rose-50' : 'border-orange-200 bg-orange-50/40'
                    }`}
                  >
                    <div className="aspect-[16/7] w-full overflow-hidden bg-[#0F172A] flex items-center justify-center">
                      {slide2Failed ? (
                        <span className="px-3 text-center text-[10px] font-semibold text-rose-200">
                          Image failed to load — use a direct .jpg / .png / .webp image URL (not a webpage link)
                        </span>
                      ) : (
                        <img
                          src={settingsDraft.heroBannerUrl.trim()}
                          alt="Slide 2 Extra Flash Sale Banner"
                          referrerPolicy="no-referrer"
                          onError={() => setSlide2Failed(true)}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div
                      className={`px-2 py-1 text-[10px] font-bold ${
                        slide2Failed ? 'text-[#DC2626]' : 'text-[#F85606]'
                      }`}
                    >
                      {slide2Failed
                        ? 'Broken URL · Hidden on Home until fixed'
                        : 'Slide 2 · Extra / Flash Sale Banner'}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center p-2 text-center text-[10px] text-slate-500">
                    Paste a direct image URL (.jpg / .png / .webp) to add Slide 2
                  </div>
                )}
              </div>
            </div>

            <div className="sm:col-span-2 pt-2 border-t border-slate-100 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-[#0F172A]">Featured / Sponsored Promo Card on Home</div>
                <div className="text-[11px] text-slate-500">100% Amazon-safe internal banner for partner deals or sales</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settingsDraft.promoBannerEnabled)}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, promoBannerEnabled: e.target.checked }))}
                className="h-5 w-5 accent-[#F85606]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Promo Title</label>
              <input
                value={settingsDraft.promoBannerTitle || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, promoBannerTitle: e.target.value }))}
                placeholder="e.g. Mega Tech Clearance — Up to 35% Off"
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Button Label</label>
              <input
                value={settingsDraft.promoBannerCtaLabel || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, promoBannerCtaLabel: e.target.value }))}
                placeholder="Shop Offer"
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Subtitle</label>
              <input
                value={settingsDraft.promoBannerSubtitle || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, promoBannerSubtitle: e.target.value }))}
                placeholder="Limited-time deals with Cash on Delivery"
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Target Category</label>
              <select
                value={settingsDraft.promoBannerCategorySlug || 'all'}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, promoBannerCategorySlug: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      </form>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">Return Requests & Referrals</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Review customer return/exchange requests and verify friend invite codes.
        </p>
      </div>

      {/* Return Requests */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <RotateCcw className="h-4 w-4 text-[#F85606]" />
          <h2 className="text-sm font-extrabold text-[#0F172A]">
            Return / Exchange Requests ({returnRequests.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-100">
          {returnRequests.map((req) => {
            const waDigits = (req.phone || '').replace(/\D/g, '').replace(/^0/, '92');
            const noteVal = noteDrafts[req.id] ?? req.adminNote ?? '';
            return (
              <div key={req.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-[#0F172A]">{req.orderNumber}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-[#0F172A]">{req.customerName}</span>
                    <span className="font-mono text-slate-500">{req.phone}</span>
                  </div>
                  <div className="font-bold text-amber-800">{req.reason}</div>
                  {req.details && <p className="text-slate-600">{req.details}</p>}
                  <input
                    value={noteVal}
                    onChange={(e) => setNoteDrafts((d) => ({ ...d, [req.id]: e.target.value }))}
                    placeholder="Admin note (e.g. Approved — pickup booked)"
                    className="mt-1 h-8 w-full max-w-md px-2.5 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={req.status}
                    onChange={(e) =>
                      void onUpdateReturnStatus(req, e.target.value as ReturnRequestStatus, noteVal)
                    }
                    className="h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold capitalize"
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="resolved">Resolved</option>
                  </select>
                  {waDigits && (
                    <a
                      href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Assalam-o-Alaikum ${req.customerName}, regarding your return request for Order ${req.orderNumber} on Kajufa:`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  )}
                </div>
              </div>
            );
          })}
          {returnRequests.length === 0 && (
            <p className="p-6 text-center text-xs text-slate-500">No return or exchange requests yet.</p>
          )}
        </div>
      </section>

      {/* Referral Claims */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <Gift className="h-4 w-4 text-[#F85606]" />
          <h2 className="text-sm font-extrabold text-[#0F172A]">
            Referral Invite Claims ({referralClaims.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-100">
          {referralClaims.map((claim) => (
            <div key={claim.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-[#0F172A]">{claim.claimantName}</div>
                <div className="text-slate-500 mt-0.5">
                  Invited by <span className="font-mono font-bold text-[#0F172A]">{claim.referredByCode}</span>
                  {' · '}{(claim.createdAt || '').slice(0, 10)}
                </div>
              </div>
              <select
                value={claim.status}
                onChange={(e) =>
                  void onUpdateReferralStatus(claim, e.target.value as ReferralClaimRecord['status'])
                }
                className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold capitalize"
              >
                <option value="pending">Pending</option>
                <option value="rewarded">Rewarded</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          ))}
          {referralClaims.length === 0 && (
            <p className="p-6 text-center text-xs text-slate-500">No referral code claims yet.</p>
          )}
        </div>
      </section>
    </div>
  );
};
