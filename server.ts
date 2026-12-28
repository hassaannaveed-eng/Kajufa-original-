import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';

const PORT = Number(process.env.PORT || 3000);
const OWNER_EMAIL = (process.env.ADMIN_EMAIL || 'onlyforwork6040@gmail.com').toLowerCase();
const IS_PROD = process.env.NODE_ENV === 'production';

function loadFirebaseProjectInfo(): { apiKey: string; projectId: string; databaseId: string } {
  try {
    const cfgPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      return {
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        projectId: typeof parsed.projectId === 'string' ? parsed.projectId : '',
        databaseId: typeof parsed.firestoreDatabaseId === 'string' ? parsed.firestoreDatabaseId : '(default)',
      };
    }
  } catch {
    // ignore read error
  }
  return {
    apiKey: process.env.FIREBASE_WEB_API_KEY || '',
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    databaseId: process.env.FIREBASE_DATABASE_ID || '(default)',
  };
}

const FIREBASE_CFG = loadFirebaseProjectInfo();
const FIREBASE_API_KEY = FIREBASE_CFG.apiKey;

let cachedOwnerEmail: { email: string; expiresAt: number } | null = null;

async function resolveActiveOwnerEmail(idToken: string): Promise<string> {
  if (cachedOwnerEmail && Date.now() < cachedOwnerEmail.expiresAt) {
    return cachedOwnerEmail.email;
  }
  if (FIREBASE_CFG.projectId) {
    try {
      const dbSegment = encodeURIComponent(FIREBASE_CFG.databaseId || '(default)');
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_CFG.projectId)}/databases/${dbSegment}/documents/store_settings/main`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const doc = (await resp.json()) as {
          fields?: { ownerEmail?: { stringValue?: string } };
        };
        const remoteEmail = doc.fields?.ownerEmail?.stringValue?.trim().toLowerCase();
        if (remoteEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(remoteEmail)) {
          cachedOwnerEmail = { email: remoteEmail, expiresAt: Date.now() + 30_000 };
          return remoteEmail;
        }
      }
    } catch {
      // fall back to configured OWNER_EMAIL
    }
  }
  return OWNER_EMAIL;
}

const ALLOWED_HOSTS = new Set(['www.markaz.app', 'markaz.app']);

function sanitizeMarkazProductUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    if (!parsed.pathname.startsWith('/shop/product/')) return null;
    // Strip tracking query parameters so requests are clean & deterministic
    return `https://www.markaz.app${parsed.pathname}`;
  } catch {
    return null;
  }
}

interface MarkazCheckResult {
  productId: string;
  url: string;
  status: 'in_stock' | 'out_of_stock' | 'not_found' | 'error';
  markazPricePkr: number | null;
  sku: string | null;
  checkedAt: string;
  reason?: string;
}

const CheckRequestSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(128),
        url: z.string().min(1).max(512),
      })
    )
    .min(1)
    .max(60),
});

async function verifyAdminBearerToken(req: express.Request): Promise<{ ok: boolean; email?: string; reason?: string }> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, reason: 'Missing authorization token.' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) {
    return { ok: false, reason: 'Invalid authorization token.' };
  }
  if (!FIREBASE_API_KEY) {
    return { ok: false, reason: 'Server verification key not configured.' };
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!resp.ok) {
      return { ok: false, reason: 'Could not verify session token.' };
    }
    const data = (await resp.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user || !user.email) {
      return { ok: false, reason: 'Session user not found.' };
    }
    const activeOwnerEmail = await resolveActiveOwnerEmail(idToken);
    if (user.email.toLowerCase() !== activeOwnerEmail || user.emailVerified !== true) {
      return { ok: false, reason: 'Owner access required.' };
    }
    return { ok: true, email: user.email };
  } catch {
    return { ok: false, reason: 'Token verification timed out.' };
  }
}

function parseMarkazHtml(html: string): {
  status: 'in_stock' | 'out_of_stock' | 'unknown';
  pricePkr: number | null;
  sku: string | null;
} {
  // 1. Parse Schema.org Product JSON-LD blocks (most reliable source on Markaz SSR pages)
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = ldRegex.exec(html)) !== null) {
    const rawJson = match[1]?.trim();
    if (!rawJson || !rawJson.includes('Product')) continue;
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const candidates: Array<Record<string, unknown>> = [];
      if (parsed['@type'] === 'Product') {
        candidates.push(parsed);
      } else if (Array.isArray(parsed['@graph'])) {
        for (const node of parsed['@graph']) {
          if (node && typeof node === 'object' && (node as Record<string, unknown>)['@type'] === 'Product') {
            candidates.push(node as Record<string, unknown>);
          }
        }
      }

      for (const product of candidates) {
        const offersRaw = product.offers;
        const offers = Array.isArray(offersRaw)
          ? (offersRaw[0] as Record<string, unknown> | undefined)
          : (offersRaw as Record<string, unknown> | undefined);

        const priceNum = offers?.price !== undefined ? Number(offers.price) : NaN;
        const pricePkr = Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum) : null;
        const sku = typeof product.sku === 'string' ? product.sku.slice(0, 100) : null;
        const avail = typeof offers?.availability === 'string' ? offers.availability.toLowerCase() : '';

        if (avail.includes('outofstock') || avail.includes('discontinued') || avail.includes('soldout')) {
          return { status: 'out_of_stock', pricePkr, sku };
        }
        if (avail.includes('instock') || avail.includes('limitedavailability') || avail.includes('preorder')) {
          return { status: 'in_stock', pricePkr, sku };
        }
      }
    } catch {
      // Ignore malformed JSON-LD block and continue checking
    }
  }

  // 2. Fallback regex checks against SSR payload
  const lower = html.toLowerCase();
  if (
    lower.includes('schema.org/outofstock') ||
    lower.includes('"isoutofstock":true') ||
    lower.includes('"instock":false') ||
    lower.includes('"stock":0,')
  ) {
    return { status: 'out_of_stock', pricePkr: null, sku: null };
  }
  if (
    lower.includes('schema.org/instock') ||
    lower.includes('"isoutofstock":false') ||
    lower.includes('"instock":true')
  ) {
    return { status: 'in_stock', pricePkr: null, sku: null };
  }

  return { status: 'unknown', pricePkr: null, sku: null };
}

async function fetchMarkazPageSafe(initialUrl: string): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < 3; hop++) {
    const resp = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; KajufaStockSync/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        return resp;
      }
      const nextAbsolute = new URL(location, currentUrl).toString();
      const safeNext = sanitizeMarkazProductUrl(nextAbsolute);
      if (!safeNext) {
        throw new Error('Redirect left allowed Markaz product domain.');
      }
      currentUrl = safeNext;
      continue;
    }

    return resp;
  }
  throw new Error('Too many redirects from Markaz.');
}

async function checkSingleMarkazProduct(productId: string, rawUrl: string): Promise<MarkazCheckResult> {
  const checkedAt = new Date().toISOString();
  const safeUrl = sanitizeMarkazProductUrl(rawUrl);
  if (!safeUrl) {
    return {
      productId,
      url: rawUrl,
      status: 'error',
      markazPricePkr: null,
      sku: null,
      checkedAt,
      reason: 'Invalid or non-Markaz product URL.',
    };
  }

  try {
    const resp = await fetchMarkazPageSafe(safeUrl);
    if (resp.status === 404 || resp.status === 410) {
      return {
        productId,
        url: safeUrl,
        status: 'not_found',
        markazPricePkr: null,
        sku: null,
        checkedAt,
        reason: `Removed on Markaz (HTTP ${resp.status})`,
      };
    }
    if (!resp.ok) {
      return {
        productId,
        url: safeUrl,
        status: 'error',
        markazPricePkr: null,
        sku: null,
        checkedAt,
        reason: `Markaz returned HTTP ${resp.status}`,
      };
    }

    const html = await resp.text();
    const parsed = parseMarkazHtml(html);

    if (parsed.status === 'unknown') {
      return {
        productId,
        url: safeUrl,
        status: 'error',
        markazPricePkr: parsed.pricePkr,
        sku: parsed.sku,
        checkedAt,
        reason: 'Could not read stock status from page.',
      };
    }

    return {
      productId,
      url: safeUrl,
      status: parsed.status,
      markazPricePkr: parsed.pricePkr,
      sku: parsed.sku,
      checkedAt,
    };
  } catch (err) {
    return {
      productId,
      url: safeUrl,
      status: 'error',
      markazPricePkr: null,
      sku: null,
      checkedAt,
      reason: err instanceof Error ? err.message.slice(0, 120) : 'Network error',
    };
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'kajufa-server' });
  });

  const ALLOWED_IMAGE_HOSTS = new Set([
    'static.markaz.app',
    'www.markaz.app',
    'firebasestorage.googleapis.com',
  ]);

  function sanitizeAllowedImageUrl(rawUrl: string): string | null {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') return null;
      if (!ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  app.get('/api/product-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const safeUrl = sanitizeAllowedImageUrl(rawUrl);
    if (!safeUrl) {
      res.status(400).json({ error: 'Image URL is not allowed.' });
      return;
    }

    try {
      let currentUrl = safeUrl;
      let upstream: Response | null = null;
      for (let hop = 0; hop < 3; hop++) {
        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; KajufaImagePreview/1.0)',
            Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            res.status(502).json({ error: 'Invalid redirect from image host.' });
            return;
          }
          const nextSafe = sanitizeAllowedImageUrl(new URL(location, currentUrl).toString());
          if (!nextSafe) {
            res.status(400).json({ error: 'Image redirect left allowed host.' });
            return;
          }
          currentUrl = nextSafe;
          continue;
        }
        upstream = resp;
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(upstream?.status === 404 ? 404 : 502).json({ error: 'Could not load product image.' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'Upstream resource is not an image.' });
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || '0');
      if (contentLength > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Product image is too large.' });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Product image is too large.' });
        return;
      }

      res.setHeader('Content-Type', contentType.split(';')[0] || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).json({ error: 'Product image request timed out.' });
    }
  });

  app.post('/api/markaz/check-stock', async (req, res) => {
    const authCheck = await verifyAdminBearerToken(req);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.reason || 'Unauthorized' });
      return;
    }

    const parsedBody = CheckRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid request body. Expected 1–60 Markaz items.' });
      return;
    }

    const results = await runWithConcurrency(parsedBody.data.items, 5, (item) =>
      checkSingleMarkazProduct(item.productId, item.url)
    );

    res.json({
      checkedAt: new Date().toISOString(),
      total: results.length,
      results,
    });
  });

  const WalletVerifySchema = z.object({
    payoutMethod: z.enum(['easypaisa', 'jazzcash']),
    cnicFullName: z.string().trim().min(4).max(80),
    accountHolderName: z.string().trim().min(4).max(80),
    accountNumber: z.string().trim().min(10).max(20),
  });

  function normalizePakMobile(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (digits.startsWith('92') && digits.length === 12) return `0${digits.slice(2)}`;
    if (digits.startsWith('0092') && digits.length === 14) return `0${digits.slice(4)}`;
    return digits;
  }

  function normalizeTitleForCompare(raw: string): string {
    return raw.toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim();
  }

  const DUMMY_PATTERNS = [
    /^03(\d)\1{8}$/,
    /^03001234567$/,
    /^03123456789$/,
    /^03011234567$/,
    /^03331234567$/,
    /^03451234567$/,
  ];

  async function verifySignedInBearerToken(req: express.Request): Promise<{ ok: boolean; uid?: string; email?: string; reason?: string }> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return { ok: false, reason: 'Please sign in first.' };
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 4096 || !FIREBASE_API_KEY) {
      return { ok: false, reason: 'Session verification unavailable.' };
    }
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(6000),
        }
      );
      if (!resp.ok) return { ok: false, reason: 'Invalid session token.' };
      const data = (await resp.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
      };
      const user = data.users?.[0];
      if (!user?.localId || user.emailVerified !== true) {
        return { ok: false, reason: 'A verified account is required.' };
      }
      return { ok: true, uid: user.localId, email: user.email };
    } catch {
      return { ok: false, reason: 'Session verification timed out.' };
    }
  }

  const walletVerifyHits = new Map<string, { count: number; resetAt: number }>();

  app.post('/api/wallet/verify-account', async (req, res) => {
    const authCheck = await verifySignedInBearerToken(req);
    if (!authCheck.ok || !authCheck.uid) {
      res.status(401).json({ ok: false, status: 'rejected', error: authCheck.reason || 'Unauthorized' });
      return;
    }

    // Simple per-user rate limit: max 6 verification attempts per 10 minutes
    const now = Date.now();
    const entry = walletVerifyHits.get(authCheck.uid);
    if (entry && now < entry.resetAt) {
      if (entry.count >= 6) {
        res.status(429).json({
          ok: false,
          status: 'rejected',
          error: 'Too many wallet verification attempts. Please wait a few minutes and try again.',
        });
        return;
      }
      entry.count += 1;
    } else {
      walletVerifyHits.set(authCheck.uid, { count: 1, resetAt: now + 10 * 60 * 1000 });
    }

    const parsed = WalletVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        status: 'rejected',
        error: 'Enter valid CNIC full name, account holder name, EasyPaisa/JazzCash choice, and 11-digit mobile number.',
      });
      return;
    }

    const { payoutMethod, cnicFullName, accountHolderName } = parsed.data;
    const mobile = normalizePakMobile(parsed.data.accountNumber);

    if (!/^03\d{9}$/.test(mobile)) {
      res.status(400).json({
        ok: false,
        status: 'rejected',
        error: 'Account number must be a valid 11-digit Pakistani mobile number starting with 03.',
      });
      return;
    }

    if (DUMMY_PATTERNS.some((re) => re.test(mobile))) {
      res.status(400).json({
        ok: false,
        status: 'rejected',
        error: 'Rejected: This number appears to be an invalid or placeholder number.',
      });
      return;
    }

    const normCnic = normalizeTitleForCompare(cnicFullName);
    const normHolder = normalizeTitleForCompare(accountHolderName);
    const cnicWords = normCnic.split(' ').filter((w) => w.length >= 2);
    const holderWords = normHolder.split(' ').filter((w) => w.length >= 2);

    if (cnicWords.length < 2 || holderWords.length < 2) {
      res.status(400).json({
        ok: false,
        status: 'rejected',
        error: 'Please enter your complete full name (at least first and last name) exactly as on your CNIC and bank account.',
      });
      return;
    }

    // Require CNIC name and Account Holder Name to match consistently
    const isExactMatch = normCnic === normHolder;
    const isTokenMatch =
      cnicWords.every((w) => holderWords.includes(w)) &&
      holderWords.every((w) => cnicWords.includes(w));

    if (!isExactMatch && !isTokenMatch) {
      res.status(400).json({
        ok: false,
        status: 'rejected',
        error: 'Rejected: Account holder name must match your full name as on CNIC.',
      });
      return;
    }

    const bankLabel = payoutMethod === 'easypaisa' ? 'EasyPaisa' : 'JazzCash';

    // Optional live corporate IBFT / title-inquiry provider (configured strictly via server env vars)
    const verifyApiUrl = process.env.PAYOUT_VERIFY_API_URL || '';
    const verifyApiKey = process.env.PAYOUT_VERIFY_API_KEY || '';

    if (verifyApiUrl && verifyApiKey) {
      try {
        const providerResp = await fetch(verifyApiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${verifyApiKey}`,
          },
          body: JSON.stringify({
            bank: payoutMethod,
            accountNumber: mobile,
            expectedTitle: accountHolderName,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!providerResp.ok) {
          res.status(502).json({
            ok: false,
            status: 'rejected',
            error: `Could not reach ${bankLabel} verification service. Please try again shortly.`,
          });
          return;
        }
        const result = (await providerResp.json()) as {
          exists?: boolean;
          accountTitle?: string;
          titleMatched?: boolean;
        };
        if (!result.exists) {
          res.status(400).json({
            ok: false,
            status: 'rejected',
            error: `Rejected: No active ${bankLabel} account was found for this mobile number.`,
          });
          return;
        }
        const providerTitleNorm = normalizeTitleForCompare(result.accountTitle || '');
        const matched =
          result.titleMatched === true ||
          (providerTitleNorm.length > 0 && providerTitleNorm === normHolder);
        if (!matched) {
          res.status(400).json({
            ok: false,
            status: 'rejected',
            error: `Rejected: The ${bankLabel} account title does not match "${accountHolderName}".`,
          });
          return;
        }
        res.json({
          ok: true,
          status: 'verified',
          liveCheckAvailable: true,
          normalizedNumber: mobile,
          summary: `Live ${bankLabel} account & CNIC name verified.`,
        });
        return;
      } catch {
        res.status(502).json({
          ok: false,
          status: 'rejected',
          error: `${bankLabel} account verification timed out. Please try again.`,
        });
        return;
      }
    }

    // Honest fallback when no live bank title-inquiry API key is configured:
    // format + CNIC/holder match passed -> queued for owner/admin title verification before activation.
    res.json({
      ok: true,
      status: 'pending_verification',
      liveCheckAvailable: false,
      normalizedNumber: mobile,
      summary: `Format & CNIC name consistency passed (${bankLabel}). Live title inquiry is pending admin verification because no merchant IBFT API key is connected yet.`,
    });
  });

  // ---------------------------------------------------------------------------
  // Firebase Cloud Messaging (FCM HTTP v1) Background Push Endpoints (Admin-Only)
  // ---------------------------------------------------------------------------
  interface ServiceAccountCreds {
    project_id: string;
    client_email: string;
    private_key: string;
    token_uri?: string;
  }

  let cachedFcmOAuthToken: { token: string; expiresAt: number } | null = null;

  function loadFcmServiceAccount(): ServiceAccountCreds | null {
    const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
      if (
        typeof parsed.client_email === 'string' &&
        parsed.client_email.includes('@') &&
        typeof parsed.private_key === 'string' &&
        parsed.private_key.includes('BEGIN PRIVATE KEY')
      ) {
        return {
          project_id:
            (typeof parsed.project_id === 'string' && parsed.project_id.trim()) ||
            FIREBASE_CFG.projectId,
          client_email: parsed.client_email.trim(),
          private_key: parsed.private_key.replace(/\\n/g, '\n'),
          token_uri:
            typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
              ? parsed.token_uri
              : 'https://oauth2.googleapis.com/token',
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  async function getFcmAccessToken(sa: ServiceAccountCreds): Promise<string> {
    if (cachedFcmOAuthToken && Date.now() < cachedFcmOAuthToken.expiresAt) {
      return cachedFcmOAuthToken.token;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claimSet = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(sa.private_key, 'base64url');
    const assertion = `${unsigned}.${signature}`;

    const resp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      throw new Error(`OAuth token exchange failed (${resp.status})`);
    }
    const data = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      throw new Error('Missing access_token from Google OAuth');
    }
    const ttlMs = Math.max(60, Number(data.expires_in || 3600) - 60) * 1000;
    cachedFcmOAuthToken = {
      token: data.access_token,
      expiresAt: Date.now() + ttlMs,
    };
    return data.access_token;
  }

  async function verifyAdminBearerRequest(req: express.Request): Promise<{ ok: boolean; error?: string; status?: number }> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return { ok: false, status: 401, error: 'Admin sign-in required.' };
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    const verified = await verifySignedInBearerToken(req);
    if (!verified.ok || !verified.email) {
      return { ok: false, status: 401, error: verified.reason || 'Unauthorized.' };
    }
    const activeOwner = await resolveActiveOwnerEmail(idToken);
    if (verified.email.toLowerCase() !== activeOwner.toLowerCase()) {
      return { ok: false, status: 403, error: 'Admin access required.' };
    }
    return { ok: true };
  }

  const SendFcmSchema = z.object({
    alertId: z.string().min(1).max(128).optional().default(''),
    type: z
      .enum(['new_stock', 'sale', 'discount', 'coupon_expiring', 'announcement'])
      .optional()
      .default('announcement'),
    title: z.string().trim().min(2).max(100),
    body: z.string().trim().min(2).max(280),
    targetRoute: z
      .enum(['home', 'categories', 'search', 'product', 'resell'])
      .optional()
      .default('home'),
    targetId: z.string().max(128).optional().default(''),
    tokens: z.array(z.string().min(20).max(512)).min(1).max(500),
  });

  app.get('/api/push/fcm-status', async (req, res) => {
    const adminCheck = await verifyAdminBearerRequest(req);
    if (!adminCheck.ok) {
      res.status(adminCheck.status || 401).json({ ok: false, error: adminCheck.error });
      return;
    }
    const sa = loadFcmServiceAccount();
    res.json({
      ok: true,
      configured: Boolean(sa && sa.project_id),
    });
  });

  app.post('/api/push/send-fcm', async (req, res) => {
    const adminCheck = await verifyAdminBearerRequest(req);
    if (!adminCheck.ok) {
      res.status(adminCheck.status || 401).json({ ok: false, configured: false, error: adminCheck.error });
      return;
    }

    const sa = loadFcmServiceAccount();
    if (!sa || !sa.project_id) {
      res.status(503).json({
        ok: false,
        configured: false,
        sent: 0,
        failed: 0,
        invalidTokens: [],
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON secret is not configured on the server yet.',
      });
      return;
    }

    const parsed = SendFcmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        configured: true,
        sent: 0,
        failed: 0,
        invalidTokens: [],
        error: 'Invalid push notification payload.',
      });
      return;
    }

    const { alertId, type, title, body, targetRoute, targetId, tokens } = parsed.data;
    const uniqueTokens = Array.from(new Set(tokens));

    let accessToken = '';
    try {
      accessToken = await getFcmAccessToken(sa);
    } catch {
      res.status(502).json({
        ok: false,
        configured: true,
        sent: 0,
        failed: uniqueTokens.length,
        invalidTokens: [],
        error: 'Could not authenticate with Firebase Cloud Messaging. Check FIREBASE_SERVICE_ACCOUNT_JSON.',
      });
      return;
    }

    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
    let sent = 0;
    let failed = 0;
    const invalidTokens: string[] = [];

    const chunkSize = 15;
    for (let i = 0; i < uniqueTokens.length; i += chunkSize) {
      const chunk = uniqueTokens.slice(i, i + chunkSize);
      const results = await Promise.all(
        chunk.map(async (token) => {
          try {
            const resp = await fetch(fcmEndpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token,
                  notification: {
                    title,
                    body,
                  },
                  data: {
                    alertId: alertId || `alert-${Date.now()}`,
                    type,
                    title,
                    body,
                    targetRoute,
                    targetId,
                    url: '/',
                  },
                  android: {
                    priority: 'HIGH',
                    notification: {
                      sound: 'default',
                      channel_id: 'kajufa_alerts',
                      icon: 'ic_notification',
                    },
                  },
                  webpush: {
                    headers: { Urgency: 'high' },
                    notification: {
                      title,
                      body,
                      icon: '/pwa-192x192.png',
                      badge: '/favicon.png',
                      tag: alertId ? `kajufa-${alertId}` : `kajufa-${Date.now()}`,
                    },
                    fcm_options: {
                      link: '/',
                    },
                  },
                },
              }),
              signal: AbortSignal.timeout(8000),
            });
            if (resp.ok) return { status: 'sent' as const };
            const errBody = await resp.text().catch(() => '');
            if (
              resp.status === 404 ||
              errBody.includes('UNREGISTERED') ||
              errBody.includes('NotRegistered')
            ) {
              return { status: 'invalid' as const, token };
            }
            return { status: 'failed' as const };
          } catch {
            return { status: 'failed' as const };
          }
        })
      );

      for (const r of results) {
        if (r.status === 'sent') sent += 1;
        else if (r.status === 'invalid') {
          failed += 1;
          invalidTokens.push(r.token);
        } else {
          failed += 1;
        }
      }
    }

    res.json({
      ok: true,
      configured: true,
      sent,
      failed,
      invalidTokens,
    });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kajufa server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Kajufa server:', err);
  process.exit(1);
});
