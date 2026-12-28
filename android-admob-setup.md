# Kajufa Native Android AdMob Setup (Amazon Appstore & AdMob Policy-Safe)

Your AdMob IDs are already wired into `src/lib/admobConfig.ts`, `src/components/AdMobBridge.tsx`, and `public/app-ads.txt`:

- **App ID:** `ca-app-pub-4728107696043060~7557421079`
- **Publisher ID:** `pub-4728107696043060`
- **App Open Ad Unit ID:** `ca-app-pub-4728107696043060/5304305595`
- **Banner Ad Unit ID:** `ca-app-pub-4728107696043060/3015540839`
- **Interstitial Ad Unit ID:** `ca-app-pub-4728107696043060/3426604372`

> Note: Google AdMob serves real ads **inside the native Android/iOS APK**, not in standard web browsers. The web app cleanly skips AdMob calls when opened in a browser and automatically enables them when packaged with Capacitor or an Android `JavascriptInterface` (`window.KajufaAdBridge`).

## 1. Capacitor Android Integration

```bash
npm install @capacitor/core @capacitor/android @capacitor-community/admob
npx cap add android
npm run build
npx cap sync android
```

## 2. Add App ID to `android/app/src/main/AndroidManifest.xml`

Inside `<application ...>`:

```xml
<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="ca-app-pub-4728107696043060~7557421079" />
```

## 3. Built-In Amazon Appstore & AdMob Policy Safeguards

- **Safe Routes Only:** Adaptive Banner shows only on `home`, `categories`, `search`, and `resell` — **strictly hidden** on `product`, `cart`, `checkout`, `order-confirmation`, `auth`, `account`, `wallet`, and `admin`.
- **No Overlapping Clicks:** Banner uses `margin: 68` above the mobile bottom navigation bar so it never blocks navigation or Buy Now / Add to Cart controls.
- **App Open Frequency Cap:** Limited to **at most once every 4 hours**, and only when returning after 30+ seconds in the background (never on checkout, auth, wallet, or admin).
- **No Incentivized Ad Clicks:** Daily coins and reseller rewards are never tied to viewing or clicking ads.
- **`app-ads.txt` Included:** Hosted automatically at `/app-ads.txt` for AdMob domain verification.
- **Testing Reminder:** Enable AdMob test mode / register your test device ID before clicking ads during QA so your publisher account stays safe from invalid traffic flags.
