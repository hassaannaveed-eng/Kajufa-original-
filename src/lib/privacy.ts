/**
 * Privacy & PII redaction helpers for Kajufa.
 * Ensures customer phones, emails, payout numbers, CNICs, and street addresses
 * are masked before logging, UI rendering, or reseller order-share responses.
 */

export function maskPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.length < 7) return '•••••••';
  return `${digits.slice(0, 4)}••••${digits.slice(-3)}`;
}

export function maskAccountNumber(raw?: string | null): string {
  const clean = String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length <= 4) return '••••';
  if (/^03\d{9}$/.test(clean)) {
    return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
  }
  if (/^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(clean)) {
    return `${clean.slice(0, 6)}${'•'.repeat(12)}${clean.slice(-4)}`;
  }
  const hiddenLen = Math.max(2, clean.length - 5);
  return `${clean.slice(0, 2)}${'•'.repeat(hiddenLen)}${clean.slice(-3)}`;
}

export function maskEmail(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  const at = trimmed.indexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return '•••@•••';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskAddress(raw?: string | null, city?: string | null): string {
  const safeCity = (city || '').trim();
  if (safeCity) return `Hidden for privacy · ${safeCity}`;
  const clean = String(raw || '').trim();
  if (!clean) return 'Hidden for privacy';
  return 'Hidden for privacy';
}

export function maskCnic(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '•••••-•••••••-•';
  return `${digits.slice(0, 5)}-•••••••-${digits.slice(-1)}`;
}

const SENSITIVE_KEY_RE =
  /^(phone|mobile|streetaddress|street_address|address|landmark|email|cnic|accountnumber|account_number|iban|markazurl|suppliersku|basepricepkr)$/i;

/** Recursively redacts sensitive PII & supplier fields before writing logs or share payloads. */
export function redactForLog<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => redactForLog(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      if (k.toLowerCase().includes('email')) out[k] = maskEmail(String(v ?? ''));
      else if (k.toLowerCase().includes('phone') || k.toLowerCase().includes('mobile'))
        out[k] = maskPhone(String(v ?? ''));
      else if (k.toLowerCase().includes('account') || k.toLowerCase().includes('iban'))
        out[k] = maskAccountNumber(String(v ?? ''));
      else out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redactForLog(v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

/** Builds a PII-free, Markaz-SKU-free summary suitable for reseller order-share links. */
export function stripOrderPiiForReseller<
  T extends {
    id: string;
    orderNumber: string;
    status: string;
    city: string;
    subtotalPkr: number;
    resellerProfitPkr?: number;
    resellerProfitStatus?: string;
    createdAt?: string;
  },
>(order: T) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    city: order.city,
    subtotalPkr: order.subtotalPkr,
    resellerProfitPkr: order.resellerProfitPkr ?? 0,
    resellerProfitStatus: order.resellerProfitStatus ?? 'none',
    createdAt: order.createdAt,
  };
}
