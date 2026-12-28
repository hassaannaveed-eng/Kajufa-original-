import React, { Suspense, useState } from 'react';
import { AdMobBridge } from './components/AdMobBridge';
import { AppErrorBoundary, OfflineBanner, SplashLoader } from './components/BrandUI';
import { MobileBottomNav, StoreFooter, StoreHeader } from './components/LayoutChrome';
import { SocialCardProvider } from './components/SocialCardStudioModal';
import { TryOnProvider } from './components/WearOnYouModal';
import { StoreProvider, useStore } from './context/StoreContext';
import { AccountPage, AuthPage } from './pages/AuthAccountPages';
import { CartPage, CheckoutPage, OrderConfirmationPage } from './pages/CartCheckoutPages';
import { CatalogPage } from './pages/CatalogPage';
import { HomePage } from './pages/HomePage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { ResellModePage } from './pages/ResellModePage';
import { WalletPage } from './pages/WalletPage';
import type { OrderItemRecord, OrderRecord } from './types/kajufa';

const ADMIN_RELOAD_KEY = 'kajufa_admin_chunk_reload_v1';

const AdminDashboard = React.lazy(async () => {
  try {
    const mod = await import('./pages/AdminDashboard');
    try {
      sessionStorage.removeItem(ADMIN_RELOAD_KEY);
    } catch {
      // ignore storage errors
    }
    return mod;
  } catch (err) {
    let alreadyRetried = false;
    try {
      alreadyRetried = sessionStorage.getItem(ADMIN_RELOAD_KEY) === '1';
      if (!alreadyRetried) sessionStorage.setItem(ADMIN_RELOAD_KEY, '1');
    } catch {
      alreadyRetried = true;
    }
    if (!alreadyRetried && typeof window !== 'undefined') {
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
    throw err;
  }
});

const KajufaRouter: React.FC = () => {
  const { route, bootLoading, settings, isAdmin } = useStore();
  const [receiptOrder, setReceiptOrder] = useState<OrderRecord | null>(null);
  const [receiptItems, setReceiptItems] = useState<OrderItemRecord[]>([]);

  const handleOrderReceipt = (order: OrderRecord, items: OrderItemRecord[]) => {
    setReceiptOrder(order);
    setReceiptItems(items);
  };

  // Owner-only control center: never render or lazy-load for non-admins
  const content =
    route === 'admin' && isAdmin ? (
      <Suspense
        fallback={
          <div className="min-h-screen flex flex-col items-center justify-center bg-[#02233E] text-white">
            <img
              src="/kajufa-app-icon.png"
              alt="Kajufa"
              className="h-14 w-14 rounded-2xl border border-white/15 object-cover shadow-xl"
            />
            <div className="mt-4 w-36 h-[3px] overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full w-[42%] rounded-full animate-kjf-progress-sweep"
                style={{
                  background: 'linear-gradient(90deg, transparent 0%, #24B4C2 30%, #F85606 85%)',
                }}
              />
            </div>
          </div>
        }
      >
        <AdminDashboard />
      </Suspense>
    ) : (
      <div className="min-h-screen flex flex-col bg-[#F5F6F8]">
        <SplashLoader visible={bootLoading} logoUrl="/kajufa-app-icon.png" />
        <StoreHeader />

        <div className="flex-1">
          {(route === 'home' || route === 'admin') && <HomePage />}
          {(route === 'categories' || route === 'search') && <CatalogPage />}
          {route === 'product' && <ProductDetailPage />}
          {route === 'cart' && <CartPage />}
          {route === 'checkout' && <CheckoutPage onOrderComplete={handleOrderReceipt} />}
          {route === 'order-confirmation' && (
            <OrderConfirmationPage order={receiptOrder} items={receiptItems} />
          )}
          {route === 'auth' && <AuthPage />}
          {route === 'account' && <AccountPage onViewReceipt={handleOrderReceipt} />}
          {route === 'resell' && <ResellModePage onOrderBooked={handleOrderReceipt} />}
          {route === 'wallet' && <WalletPage />}
        </div>

        <StoreFooter />
        <MobileBottomNav />
        <OfflineBanner />
      </div>
    );

  return (
    <>
      <AdMobBridge route={route} isAdmin={isAdmin} />
      {content}
    </>
  );
};

export default function App() {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <TryOnProvider>
          <SocialCardProvider>
            <KajufaRouter />
          </SocialCardProvider>
        </TryOnProvider>
      </StoreProvider>
    </AppErrorBoundary>
  );
}
