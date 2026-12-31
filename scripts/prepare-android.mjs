import fs from 'node:fs';
import path from 'node:path';

const APP_ID = 'com.kajufaorgbkgh.app';
const ADMOB_APP_ID = 'ca-app-pub-4728107696043060~7557421079';
const ICON_BG_HEX = '#091629';

const root = process.cwd();
const androidDir = path.join(root, 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const appGradlePath = path.join(androidDir, 'app', 'build.gradle');
const iconBgPath = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'res',
  'values',
  'ic_launcher_background.xml'
);

if (!fs.existsSync(manifestPath)) {
  console.error(`Missing AndroidManifest.xml at ${manifestPath}`);
  process.exit(1);
}

// 1. Patch AndroidManifest.xml safely & idempotently
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (!manifest.includes('android:usesCleartextTraffic=')) {
  manifest = manifest.replace(
    /<application\b/,
    '<application\n        android:usesCleartextTraffic="false"'
  );
}

if (!manifest.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  const metaData = `        <meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${ADMOB_APP_ID}" />\n`;
  manifest = manifest.replace('</application>', `${metaData}    </application>`);
}

const requiredPermissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.POST_NOTIFICATIONS',
];

for (const permission of requiredPermissions) {
  if (!manifest.includes(`android:name="${permission}"`)) {
    const tag = `    <uses-permission android:name="${permission}" />\n`;
    manifest = manifest.replace('</manifest>', `${tag}</manifest>`);
  }
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Patched AndroidManifest.xml (AdMob App ID, permissions, cleartext disabled).');

// 2. Patch android/app/build.gradle (package ID, version, optional release signing)
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');

  if (!gradle.includes(`applicationId "${APP_ID}"`)) {
    gradle = gradle.replace(/applicationId\s+"[^"]+"/, `applicationId "${APP_ID}"`);
  }

  const versionCode = Number(process.env.APP_VERSION_CODE || '1');
  if (Number.isInteger(versionCode) && versionCode > 0) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  }

  const versionName = (process.env.APP_VERSION_NAME || '1.0.0').replace(/[^0-9A-Za-z.-]/g, '');
  if (versionName) {
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
  }

  if (
    process.env.RELEASE_KEYSTORE_PATH &&
    !gradle.includes('signingConfigs {')
  ) {
    const signingBlock = `    def releaseKsPath = System.getenv("RELEASE_KEYSTORE_PATH")
    if (releaseKsPath) {
        signingConfigs {
            release {
                storeFile file(releaseKsPath)
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
                enableV1Signing true
                enableV2Signing true
            }
        }
    }
`;
    gradle = gradle.replace(/(\s*buildTypes\s*\{)/, `\n${signingBlock}$1`);
    gradle = gradle.replace(
      /(buildTypes\s*\{\s*release\s*\{)/,
      `$1\n            debuggable false\n            if (System.getenv("RELEASE_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`
    );
    console.log('Configured guarded V1+V2 release signing and debuggable=false in android/app/build.gradle.');
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(`Verified app/build.gradle (applicationId=${APP_ID}, versionCode=${versionCode}, versionName=${versionName}).`);
} else {
  console.error(`Missing app/build.gradle at ${appGradlePath}`);
  process.exit(1);
}

// 3. Brand adaptive launcher icon background color
if (fs.existsSync(iconBgPath)) {
  let iconBg = fs.readFileSync(iconBgPath, 'utf8');
  iconBg = iconBg.replace(
    /(<color name="ic_launcher_background">)[^<]+(<\/color>)/,
    `$1${ICON_BG_HEX}$2`
  );
  fs.writeFileSync(iconBgPath, iconBg, 'utf8');
  console.log(`Set ic_launcher_background to ${ICON_BG_HEX}.`);
}

// 4. Request native Android 13+ (API 33+) POST_NOTIFICATIONS permission on launch
const javaRoot = path.join(androidDir, 'app', 'src', 'main', 'java');
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(javaRoot);
if (mainActivityPath) {
  const existing = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = existing.match(/^\s*package\s+([A-Za-z0-9_.]+)\s*;/m);
  const pkgName = pkgMatch ? pkgMatch[1] : APP_ID;
  const patchedActivity = `package ${pkgName};

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 1001;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQ_POST_NOTIFICATIONS
                );
            }
        }
    }
}
`;
  if (!existing.includes('REQ_POST_NOTIFICATIONS')) {
    fs.writeFileSync(mainActivityPath, patchedActivity, 'utf8');
    console.log(`Patched MainActivity.java for Android 13+ POST_NOTIFICATIONS (${pkgName}).`);
  }
}

// 5. Configure @capgo/capacitor-social-login to include ONLY Google (zero Facebook/Apple/Twitter bloat)
const gradlePropsPath = path.join(androidDir, 'gradle.properties');
if (fs.existsSync(gradlePropsPath)) {
  let props = fs.readFileSync(gradlePropsPath, 'utf8');
  const flags = [
    ['socialLogin.google.include', 'true'],
    ['socialLogin.facebook.include', 'false'],
    ['socialLogin.apple.include', 'false'],
    ['socialLogin.twitter.include', 'false'],
  ];
  let changed = false;
  for (const [key, val] of flags) {
    if (!props.includes(`${key}=`)) {
      props += `\n${key}=${val}`;
      changed = true;
    }
  }
  if (changed) {
    fs.writeFileSync(gradlePropsPath, `${props.trimEnd()}\n`, 'utf8');
    console.log('Configured gradle.properties for Google-only native SocialLogin.');
  }
}
