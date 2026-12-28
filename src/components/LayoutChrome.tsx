import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Grid2X2,
  Home,
  Search,
  Shield,
  ShoppingCart,
  Store,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ACCOUNT_DELETION_URL, FLAT_DELIVERY_CHARGE_PKR, PRIVACY_POLICY_URL, formatPkr } from '../lib/commerce';
import { KajufaLogo, PWAInstallButton } from './BrandUI';
import { NotificationCenter } from './NotificationCenter';

export const StoreHeader: React.FC = () => {
  const {
    route,
    navigate,
    searchQuery,
    setSearchQuery,
    products,
    categories,
    cartCount,
    user,
    isAdmin,
    settings,
  } = useStore();
  const [draft, setDraft] = useState(searchQuery);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(-1);
  const desktopSearchRef = useRef<HTMLFormElement | null>(null);
  const mobileSearchRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setDraft(searchQuery);
  }, [searchQuery]);

  // Close suggestions on click outside either search bar
  useEffect(() => {
    if (!suggestOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (desktopSearchRef.current?.contains(target)) return;
      if (mobileSearchRef.current?.contains(target)) return;
      setSuggestOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [suggestOpen]);

  const trimmedDraft = draft.trim().toLowerCase();

  const suggestions = useMemo(() => {
    if (!trimmedDraft) {
      return {
        cats: [] as typeof categories,
        prods: [] as typeof products,
      };
    }

    // Categories: prefix matches first, then substring matches
    const catMatches = categories
      .map((c) => {
        const name = c.name.toLowerCase();
        const slug = c.slug.toLowerCase();
        let score = 0;
        if (name.startsWith(trimmedDraft) || slug.startsWith(trimmedDraft)) score = 3;
        else if (name.split(/\s+/).some((w) => w.startsWith(trimmedDraft))) score = 2;
        else if (name.includes(trimmedDraft) || slug.includes(trimmedDraft)) score = 1;
        return { c, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name))
      .slice(0, 3)
      .map((x) => x.c);

    // Products: prefix matches first, then word-start matches, then substring matches
    const prodMatches = products
      .filter((p) => p.isActive)
      .map((p) => {
        const title = p.title.toLowerCase();
        const cat = (p.categoryName || '').toLowerCase();
        const sub = (p.subCategory || '').toLowerCase();
        let score = 0;
        if (title.startsWith(trimmedDraft)) score = 5;
        else if (title.split(/\s+/).some((w) => w.startsWith(trimmedDraft))) score = 4;
        else if (sub.startsWith(trimmedDraft) || cat.startsWith(trimmedDraft)) score = 3;
        else if (title.includes(trimmedDraft)) score = 2;
        else if (sub.includes(trimmedDraft) || cat.includes(trimmedDraft)) score = 1;
        return { p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title))
      .slice(0, 6)
      .map((x) => x.p);

    return { cats: catMatches, prods: prodMatches };
  }, [categories, products, trimmedDraft]);

  const totalSuggestCount = suggestions.cats.length + suggestions.prods.length;

  useEffect(() => {
    setActiveSuggestIdx(-1);
  }, [trimmedDraft]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSuggestOpen(false);
    setSearchQuery(draft.trim());
    navigate('search', { query: draft.trim(), categorySlug: 'all' });
  };

  const handlePickCategory = (slug: string) => {
    setSuggestOpen(false);
    setSearchQuery('');
    setDraft('');
    navigate('categories', { categorySlug: slug, query: '' });
  };

  const handlePickProduct = (productId: string) => {
    setSuggestOpen(false);
    navigate('product', { productId });
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!suggestOpen || totalSuggestCount === 0) return;
    if (e.key === 'Escape') {
      setSuggestOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestIdx((i) => (i + 1) % totalSuggestCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestIdx((i) => (i <= 0 ? totalSuggestCount - 1 : i - 1));
    } else if (e.key === 'Enter' && activeSuggestIdx >= 0) {
      e.preventDefault();
      if (activeSuggestIdx < suggestions.cats.length) {
        handlePickCategory(suggestions.cats[activeSuggestIdx].slug);
      } else {
        const p = suggestions.prods[activeSuggestIdx - suggestions.cats.length];
        if (p) handlePickProduct(p.id);
      }
    }
  };

  const renderSuggestionsDropdown = () => {
    if (!suggestOpen || !trimmedDraft) return null;
    return (
      <div
        role="listbox"
        aria-label="Search suggestions"
        className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-xl border border-[#E2E8F0] shadow-2xl overflow-hidden max-h-[65vh] overflow-y-auto"
      >
        {totalSuggestCount === 0 ? (
          <div className="px-4 py-5 text-center text-xs text-slate-500">
            No matching products for &ldquo;{draft.trim()}&rdquo;
          </div>
        ) : (
          <>
            {suggestions.cats.length > 0 && (
              <div className="border-b border-slate-100 py-1.5">
                <div className="px-3.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Categories
                </div>
                {suggestions.cats.map((c, idx) => {
                  const active = idx === activeSuggestIdx;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handlePickCategory(c.slug)}
                      className={`w-full px-3.5 py-2 flex items-center justify-between text-left text-xs font-bold transition-colors cursor-pointer ${
                        active ? 'bg-orange-50 text-[#F85606]' : 'text-[#0F172A] hover:bg-slate-50'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}

            {suggestions.prods.length > 0 && (
              <div className="py-1.5">
                <div className="px-3.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Matching Products
                </div>
                {suggestions.prods.map((p, i) => {
                  const idx = suggestions.cats.length + i;
                  const active = idx === activeSuggestIdx;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handlePickProduct(p.id)}
                      className={`w-full px-3.5 py-2 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        active ? 'bg-orange-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="h-10 w-10 rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] overflow-hidden shrink-0">
                        {p.images[0] ? (
                          <img
                            src={p.images[0]}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-[10px] text-slate-400">
                            ?
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#0F172A] truncate">{p.title}</div>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                          <span className="font-extrabold text-[#F85606] tabular-nums">
                            {formatPkr(p.finalUnitPricePkr)}
                          </span>
                          <span className="text-slate-400 truncate">{p.categoryName}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSubmit}
              className="w-full px-3.5 py-2.5 bg-[#F5F6F8] hover:bg-orange-50 border-t border-[#E2E8F0] text-xs font-bold text-[#F85606] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              View all results for &ldquo;{draft.trim()}&rdquo;
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-[#E2E8F0] pt-safe no-print">
      {settings.announcementText?.trim() && (
        <div className="bg-[#0F172A] text-white text-[11px] sm:text-xs font-semibold px-4 py-1.5 text-center truncate">
          {settings.announcementText.trim()}
        </div>
      )}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Left: Kajufa Logo */}
        <button
          type="button"
          onClick={() => navigate('home')}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F85606] rounded-lg shrink-0"
          aria-label="Kajufa Home"
        >
          <KajufaLogo src={settings.logoUrl} size="md" showWordmark />
        </button>

        {/* Center: Search Bar with Live Suggestions */}
        <form
          ref={desktopSearchRef}
          onSubmit={handleSubmit}
          className="flex-1 max-w-2xl hidden sm:flex items-center"
        >
          <div className="relative w-full flex items-center">
            <input
              type="search"
              value={draft}
              onFocus={() => setSuggestOpen(true)}
              onKeyDown={handleInputKeyDown}
              onChange={(e) => {
                setDraft(e.target.value);
                setSuggestOpen(true);
              }}
              placeholder="Search power banks, tripods, ring lights, mobile covers..."
              className="w-full h-10 pl-4 pr-12 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#F85606] transition-colors"
            />
            <button
              type="submit"
              aria-label="Search Kajufa"
              className="absolute right-1 h-8 w-9 rounded-md bg-[#F85606] hover:bg-[#EA580C] text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>
            {renderSuggestionsDropdown()}
          </div>
        </form>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                route === 'admin'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#0F172A] hover:bg-slate-100'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Admin
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('resell')}
            aria-label="Resell Mode"
            className={`h-9 sm:h-10 px-2.5 sm:px-3 rounded-lg flex items-center gap-1.5 text-xs font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              route === 'resell'
                ? 'bg-[#F85606] text-white'
                : 'bg-orange-50 text-[#F85606] border border-orange-200 hover:bg-[#F85606] hover:text-white'
            }`}
          >
            <Store className="h-4 w-4" />
            <span className="hidden sm:inline">Resell Mode</span>
            <span className="sm:hidden">Resell</span>
          </button>

          {user && (
            <button
              type="button"
              onClick={() => navigate('wallet')}
              aria-label="Reseller Wallet"
              className={`h-10 px-2.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
                route === 'wallet' ? 'bg-orange-50 text-[#F85606]' : 'text-[#0F172A] hover:bg-slate-100'
              }`}
            >
              <Wallet className="h-5 w-5" />
              <span className="hidden lg:inline text-xs font-semibold whitespace-nowrap">Wallet</span>
            </button>
          )}

          <NotificationCenter />

          <button
            type="button"
            onClick={() => navigate('cart')}
            aria-label="Open Cart"
            className="relative h-10 px-2.5 rounded-lg flex items-center gap-1.5 text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ShoppingCart className="h-5 w-5" />
            <span className="hidden lg:inline text-xs font-semibold whitespace-nowrap">Cart</span>
            {cartCount > 0 && (
              <span className="absolute -top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F85606] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {cartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate(user ? 'account' : 'auth')}
            aria-label="Account"
            className="h-10 px-2.5 rounded-lg flex items-center gap-1.5 text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <UserIcon className="h-5 w-5" />
            <span className="hidden lg:inline text-xs font-semibold whitespace-nowrap max-w-[100px] truncate">
              {user ? user.displayName?.split(' ')[0] || 'Account' : 'Sign In'}
            </span>
          </button>

          <div className="hidden xl:block">
            <PWAInstallButton />
          </div>
        </div>
      </div>

      {/* Slim mobile search bar row only on small screens */}
      <form ref={mobileSearchRef} onSubmit={handleSubmit} className="sm:hidden px-4 pb-2.5">
        <div className="relative flex items-center">
          <input
            type="search"
            value={draft}
            onFocus={() => setSuggestOpen(true)}
            onKeyDown={handleInputKeyDown}
            onChange={(e) => {
              setDraft(e.target.value);
              setSuggestOpen(true);
            }}
            placeholder="Search Kajufa products..."
            className="w-full h-9 pl-3.5 pr-11 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] text-xs text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#F85606]"
          />
          <button
            type="submit"
            aria-label="Search"
            className="absolute right-1 h-7 w-8 rounded-md bg-[#F85606] text-white flex items-center justify-center"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          {renderSuggestionsDropdown()}
        </div>
      </form>
    </header>
  );
};

export const MobileBottomNav: React.FC = () => {
  const { route, navigate, cartCount, user } = useStore();
  const items: { id: 'home' | 'categories' | 'resell' | 'cart' | 'account'; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="h-5 w-5" /> },
    { id: 'categories', label: 'Categories', icon: <Grid2X2 className="h-5 w-5" /> },
    { id: 'resell', label: 'Resell', icon: <Store className="h-5 w-5" /> },
    {
      id: 'cart',
      label: 'Cart',
      icon: (
        <span className="relative inline-flex">
          <ShoppingCart className="h-5 w-5" />
          {cartCount > 0 && (
            <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#F85606] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
              {cartCount}
            </span>
          )}
        </span>
      ),
    },
    { id: 'account', label: 'Account', icon: <UserIcon className="h-5 w-5" /> },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] pb-safe no-print"
    >
      <div className="grid grid-cols-5 h-14 items-center">
        {items.map((it) => {
          const active =
            route === it.id ||
            (it.id === 'account' && (route === 'auth' || route === 'admin'));
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => navigate(it.id === 'account' && !user ? 'auth' : it.id)}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
                active ? 'text-[#F85606]' : 'text-slate-500'
              }`}
            >
              {it.icon}
              <span className="text-[10px] font-semibold mt-0.5 leading-none">{it.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export const StoreFooter: React.FC = () => {
  const { settings, categories, navigate, isAdmin } = useStore();
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  return (
    <footer className="bg-[#0F172A] text-slate-300 mt-12 pb-20 md:pb-8 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div>
          <KajufaLogo src={settings.logoUrl} size="lg" showWordmark tone="light" />
          <p className="mt-3 text-xs text-slate-400 leading-relaxed max-w-xs">
            Reliable everyday tech, creator gear, mobile protection, and curated gifts delivered across Pakistan with Cash on Delivery in PKR.
          </p>
          <div className="mt-4">
            <PWAInstallButton variant="light" />
          </div>
        </div>

        <div>
          <h4 className="text-sm font-bold text-white">Shop Categories</h4>
          <ul className="mt-3 space-y-2 text-xs">
            {categories.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => navigate('categories', { categorySlug: c.slug, query: '' })}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  {c.name}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-bold text-white">Customer Care</h4>
          <ul className="mt-3 space-y-2 text-xs text-slate-400">
            <li>
              <a
                href={`mailto:${settings.supportEmail || 'kajufaofficial@gmail.com'}`}
                className="text-orange-400 hover:text-orange-300 font-semibold transition-colors break-all"
              >
                Email: {settings.supportEmail || 'kajufaofficial@gmail.com'}
              </a>
            </li>
            <li>
              {settings.freeShippingThresholdPkr > 0
                ? `Free delivery over Rs. ${settings.freeShippingThresholdPkr.toLocaleString('en-PK')}`
                : `Flat Rs. ${FLAT_DELIVERY_CHARGE_PKR} delivery nationwide`}
            </li>
            <li>
              <button
                type="button"
                onClick={() => setPolicyModalOpen(true)}
                className="hover:text-white underline-offset-2 hover:underline cursor-pointer text-left"
              >
                Return & Refund Policy
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-bold text-white">Policies & Account</h4>
          <ul className="mt-3 space-y-2 text-xs">
            <li>
              <button type="button" onClick={() => navigate('account')} className="hover:text-white cursor-pointer">
                My Orders & Tracking
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('resell')} className="hover:text-white cursor-pointer">
                Resell Mode
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('wallet')} className="hover:text-white cursor-pointer">
                Reseller Wallet & Payouts
              </button>
            </li>
            <li>
              <a
                href={PRIVACY_POLICY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Privacy Policy
              </a>
            </li>
            <li>
              <a
                href={ACCOUNT_DELETION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-rose-300 text-slate-300 transition-colors"
              >
                Delete Account
              </a>
            </li>
            {isAdmin && (
              <li>
                <button type="button" onClick={() => navigate('admin')} className="text-[#F85606] hover:text-orange-400 font-semibold cursor-pointer">
                  Admin Fulfillment Console
                </button>
              </li>
            )}
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800 px-4 sm:px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>© {new Date().getFullYear()} {settings.brandName}. All rights reserved.</span>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" className="hover:text-slate-300">
              Privacy Policy
            </a>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => setPolicyModalOpen(true)} className="hover:text-slate-300 cursor-pointer">
              Returns
            </button>
            <span aria-hidden="true">·</span>
            <a href={ACCOUNT_DELETION_URL} target="_blank" rel="noopener noreferrer" className="hover:text-slate-300">
              Account Deletion
            </a>
          </div>
        </div>
      </div>

      {policyModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white text-[#0F172A] rounded-2xl border border-[#E2E8F0] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-extrabold">Return & Refund Policy</h3>
              <button
                type="button"
                onClick={() => setPolicyModalOpen(false)}
                aria-label="Close policy dialog"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
              <p>{settings.returnPolicySummary}</p>
              <p>
                To request a return or exchange on a delivered order, open{' '}
                <strong className="text-[#0F172A]">Account → My Orders</strong> and tap{' '}
                <strong className="text-[#0F172A]">Return / Exchange</strong>, or contact our WhatsApp support with your order number and unboxing video.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
              <a
                href={PRIVACY_POLICY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 text-xs font-bold text-[#0F172A]"
              >
                Privacy Policy
              </a>
              <a
                href={ACCOUNT_DELETION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg border border-rose-200 text-[#DC2626] hover:bg-rose-50 text-xs font-bold"
              >
                Delete Account
              </a>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
};
