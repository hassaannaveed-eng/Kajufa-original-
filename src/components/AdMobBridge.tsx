import React, { useEffect, useRef } from 'react';
import {
  ADMOB_CONFIG,
  canShowInterstitialOnRoute,
  initializeNativeAdMob,
  isNativeAdRuntime,
  maybeShowNativeAppOpen,
  maybeShowNativeInterstitial,
  syncNativeBannerForRoute,
} from '../lib/admobConfig';
import type { AppRoute } from '../types/kajufa';

interface AdMobBridgeProps {
  route: AppRoute;
  isAdmin: boolean;
}

/**
 * Headless policy-safe AdMob lifecycle controller.
 * - Never renders third-party web ad scripts or fake banners in browsers.
 * - Inside a native Capacitor/Android APK wrapper, initializes AdMob once,
 *   shows Adaptive Banner ONLY on safe browsing routes (above bottom nav),
 *   caps Interstitials to natural browsing transitions (3 min cooldown),
 *   and caps App Open ads to once per 4 hours on return from background.
 * - Never displays ads to admins or during Auth, Cart, Checkout, Wallet, or Product Buy flows.
 */
export const AdMobBridge: React.FC<AdMobBridgeProps> = ({ route, isAdmin }) => {
  const initializedRef = useRef(false);
  const routeRef = useRef<AppRoute>(route);
  const prevRouteRef = useRef<AppRoute>(route);
  const isAdminRef = useRef(isAdmin);
  const backgroundedAtRef = useRef<number | null>(null);
  const browseTransitionsRef = useRef(0);

  routeRef.current = route;
  isAdminRef.current = isAdmin;

  useEffect(() => {
    if (isAdmin || !isNativeAdRuntime() || initializedRef.current) return;
    initializedRef.current = true;
    void initializeNativeAdMob();
  }, [isAdmin]);

  useEffect(() => {
    if (!isNativeAdRuntime()) return;
    // Always hide banners on Admin route regardless of navigation state
    void syncNativeBannerForRoute(isAdmin && route === 'admin' ? 'admin' : route);

    if (prevRouteRef.current !== route) {
      prevRouteRef.current = route;
      if (!isAdmin && canShowInterstitialOnRoute(route)) {
        browseTransitionsRef.current += 1;
        if (browseTransitionsRef.current >= ADMOB_CONFIG.interstitialMinNavigations) {
          browseTransitionsRef.current = 0;
          void maybeShowNativeInterstitial(route);
        }
      }
    }
  }, [isAdmin, route]);

  useEffect(() => {
    if (!isNativeAdRuntime()) return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        backgroundedAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible' && backgroundedAtRef.current) {
        const awayMs = Date.now() - backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (awayMs >= ADMOB_CONFIG.appOpenMinAwayMs && !isAdminRef.current) {
          void maybeShowNativeAppOpen(routeRef.current);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return null;
};
