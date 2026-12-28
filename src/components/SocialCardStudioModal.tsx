import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  Gift,
  Palette,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPkr } from '../lib/commerce';
import {
  ASK_FRIEND_QUICK_LINES,
  ORDERED_FLEX_QUICK_LINES,
  SOCIAL_CARD_FONTS,
  SOCIAL_CARD_THEMES,
  buildCardPayloadFromProduct,
  toCanvasSafeImageUrl,
  type SocialCardPayload,
  type SocialCardTheme,
} from '../lib/socialCards';
import type { CatalogProduct } from '../types/kajufa';

interface SocialCardContextValue {
  openAskFriendCard: (product: CatalogProduct) => void;
  openFlexCard: (payload: SocialCardPayload) => void;
}

const SocialCardContext = createContext<SocialCardContextValue | null>(null);

export const useSocialCard = (): SocialCardContextValue => {
  const ctx = useContext(SocialCardContext);
  if (!ctx) {
    throw new Error('useSocialCard must be used inside SocialCardProvider');
  }
  return ctx;
};

export const SocialCardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [payload, setPayload] = useState<SocialCardPayload | null>(null);

  const openAskFriendCard = useCallback((product: CatalogProduct) => {
    setPayload(buildCardPayloadFromProduct(product, 'ask_friend'));
  }, []);

  const openFlexCard = useCallback((next: SocialCardPayload) => {
    setPayload(next);
  }, []);

  const value = useMemo(
    () => ({ openAskFriendCard, openFlexCard }),
    [openAskFriendCard, openFlexCard]
  );

  return (
    <SocialCardContext.Provider value={value}>
      {children}
      {payload && (
        <SocialCardStudioModal payload={payload} onClose={() => setPayload(null)} />
      )}
    </SocialCardContext.Provider>
  );
};

// ---------------------------------------------------------------------------
// Canvas drawing helpers
// ---------------------------------------------------------------------------
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines - 1) {
        let tail = word;
        while (ctx.measureText(`${tail}…`).width > maxWidth && tail.length > 1) {
          tail = tail.slice(0, -1);
        }
        lines.push(tail !== word ? `${tail}…` : word);
        return lines;
      }
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function isLightHex(hex: string): boolean {
  const clean = (hex || '#ffffff').replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 180;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// ---------------------------------------------------------------------------
// Studio Modal
// ---------------------------------------------------------------------------
const SocialCardStudioModal: React.FC<{
  payload: SocialCardPayload;
  onClose: () => void;
}> = ({ payload, onClose }) => {
  const { settings, toast } = useStore();
  const isOrdered = payload.mode === 'ordered_flex';
  const defaultHeadline = isOrdered ? 'Tum to nhi dilwate khud hi le lia' : 'Dila do na bhai';
  const quickLines = isOrdered ? ORDERED_FLEX_QUICK_LINES : ASK_FRIEND_QUICK_LINES;

  const [headline, setHeadline] = useState(defaultHeadline);
  const [themeId, setThemeId] = useState<string>(isOrdered ? 'midnight' : 'sunset');
  const [customMode, setCustomMode] = useState(false);
  const [customBgStart, setCustomBgStart] = useState(isOrdered ? '#011627' : '#FF6B2B');
  const [customBgEnd, setCustomBgEnd] = useState(isOrdered ? '#0A3352' : '#BE123C');
  const [customAccent, setCustomAccent] = useState('#F85606');
  const [customCardBg, setCustomCardBg] = useState('#FFFFFF');

  const [fontId, setFontId] = useState<string>('jakarta');
  const [fontSize, setFontSize] = useState<number>(isOrdered ? 58 : 68);
  const [textColor, setTextColor] = useState<string>('#FFFFFF');
  const [hidePrice, setHidePrice] = useState<boolean>(false);

  const [productImg, setProductImg] = useState<HTMLImageElement | null>(null);
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [imgLoading, setImgLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fontsTick, setFontsTick] = useState(0);
  const [mobileTab, setMobileTab] = useState<'preview' | 'customize'>('preview');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeTheme: SocialCardTheme = useMemo(() => {
    const preset = SOCIAL_CARD_THEMES.find((t) => t.id === themeId) ?? SOCIAL_CARD_THEMES[0];
    if (!customMode) return preset;
    const cardIsLight = isLightHex(customCardBg);
    const bgIsLight = isLightHex(customBgStart) && isLightHex(customBgEnd);
    return {
      id: 'custom',
      name: 'Custom',
      bgStart: customBgStart,
      bgEnd: customBgEnd,
      accent: customAccent,
      cardBg: customCardBg,
      cardText: cardIsLight ? '#0F172A' : '#FFFFFF',
      messageColor: textColor,
      watermarkColor: bgIsLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.09)',
      eyebrowBg: bgIsLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.2)',
      eyebrowText: bgIsLight ? '#0F172A' : '#FFFFFF',
    };
  }, [themeId, customMode, customBgStart, customBgEnd, customAccent, customCardBg, textColor]);

  const activeFont = useMemo(
    () => SOCIAL_CARD_FONTS.find((f) => f.id === fontId) ?? SOCIAL_CARD_FONTS[0],
    [fontId]
  );

  // Sync text color when picking a preset theme
  const selectPreset = (preset: SocialCardTheme) => {
    setThemeId(preset.id);
    setCustomMode(false);
    setCustomBgStart(preset.bgStart);
    setCustomBgEnd(preset.bgEnd);
    setCustomAccent(preset.accent);
    setCustomCardBg(preset.cardBg);
    setTextColor(preset.messageColor);
  };

  // Load CORS-safe product image & Kajufa logo once
  useEffect(() => {
    let cancelled = false;
    setImgLoading(true);
    const safeProdUrl = toCanvasSafeImageUrl(payload.imageUrl);
    const safeLogoUrl = toCanvasSafeImageUrl(settings.logoUrl || '/kajufa-logo.png') || '/kajufa-logo.png';
    void (async () => {
      const [pImg, lImg] = await Promise.all([
        loadCorsImage(safeProdUrl),
        loadCorsImage(safeLogoUrl).then((img) => img ?? loadCorsImage('/kajufa-logo.png')),
      ]);
      if (cancelled) return;
      setProductImg(pImg);
      setLogoImg(lImg);
      setImgLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [payload.imageUrl, settings.logoUrl]);

  // Ensure selected Google Font is loaded for canvas text rendering
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let cancelled = false;
    const spec = `${activeFont.italic ? 'italic ' : ''}${activeFont.weight} 64px ${activeFont.family}`;
    document.fonts
      .load(spec)
      .then(() => {
        if (!cancelled) setFontsTick((n) => n + 1);
      })
      .catch(() => {
        // fallback font will be used cleanly
      });
    return () => {
      cancelled = true;
    };
  }, [activeFont]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Draw the high-resolution 1080×1350 card
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;

    // 1. Rich gradient background
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, activeTheme.bgStart);
    bgGrad.addColorStop(1, activeTheme.bgEnd);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Soft decorative bokeh orbs
    const orb1 = ctx.createRadialGradient(W * 0.14, H * 0.14, 20, W * 0.14, H * 0.14, 380);
    orb1.addColorStop(0, 'rgba(255,255,255,0.20)');
    orb1.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, H);

    const orb2 = ctx.createRadialGradient(W * 0.88, H * 0.86, 20, W * 0.88, H * 0.86, 420);
    orb2.addColorStop(0, 'rgba(255,255,255,0.16)');
    orb2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, W, H);

    // 3. Elegant diagonal repeating Kajufa monogram watermark (anti-crop, luxury aesthetic)
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.42);
    ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = activeTheme.watermarkColor;
    ctx.textAlign = 'center';
    for (let y = -980; y <= 980; y += 170) {
      for (let x = -980; x <= 980; x += 290) {
        const offset = (Math.abs(y) / 170) % 2 === 0 ? 0 : 145;
        ctx.fillText('KAJUFA', x + offset, y);
      }
    }
    ctx.restore();

    // 4. Inner hairline frame border
    ctx.save();
    ctx.strokeStyle = isLightHex(activeTheme.bgStart)
      ? 'rgba(15,23,42,0.10)'
      : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 44);
    ctx.stroke();
    ctx.restore();

    // 5. Top Eyebrow Tag
    const eyebrowText = isOrdered ? 'JUST ORDERED  •  SELF TREAT' : 'ASK A FRIEND  •  WISHLIST';
    ctx.save();
    ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
    const ebWidth = ctx.measureText(eyebrowText).width + 58;
    const ebX = (W - ebWidth) / 2;
    const ebY = 78;
    ctx.fillStyle = activeTheme.eyebrowBg;
    drawRoundedRect(ctx, ebX, ebY, ebWidth, 50, 25);
    ctx.fill();
    ctx.fillStyle = activeTheme.eyebrowText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(eyebrowText, W / 2, ebY + 26);
    ctx.restore();

    // 6. Editable Headline Message ("Dila do na bhai" / "Tum to nhi dilwate khud hi le lia")
    const msgText = (headline || defaultHeadline).trim();
    const msgFontSize = Math.max(28, Math.min(88, fontSize));
    ctx.save();
    ctx.font = `${activeFont.italic ? 'italic ' : ''}${activeFont.weight} ${msgFontSize}px ${activeFont.family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const msgLines = wrapTextLines(ctx, msgText, W - 150, 3);
    const lineHeight = msgFontSize * 1.18;
    const msgBlockHeight = msgLines.length * lineHeight;
    const msgAreaTop = 148;
    const msgAreaBottom = 344;
    const startY = msgAreaTop + (msgAreaBottom - msgAreaTop - msgBlockHeight) / 2 + lineHeight / 2;

    if (!isLightHex(textColor)) {
      ctx.shadowColor = 'rgba(255,255,255,0.22)';
      ctx.shadowBlur = 10;
    } else {
      ctx.shadowColor = 'rgba(15,23,42,0.34)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = textColor;
    msgLines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, startY + idx * lineHeight);
    });
    ctx.restore();

    // 7. Main Elevated White Product Showcase Card
    const cardX = 88;
    const cardY = 398;
    const cardW = W - 176;
    const cardH = 872;
    const cardR = 46;

    ctx.save();
    ctx.shadowColor = 'rgba(2,22,39,0.34)';
    ctx.shadowBlur = 55;
    ctx.shadowOffsetY = 24;
    ctx.fillStyle = activeTheme.cardBg;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.fill();
    ctx.restore();

    // Subtle card edge outline
    ctx.save();
    ctx.strokeStyle = isLightHex(activeTheme.cardBg) ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.stroke();
    ctx.restore();

    // 8. Product Photo Mat inside Card
    const photoX = cardX + 38;
    const photoY = cardY + 56;
    const photoW = cardW - 76;
    const photoH = 548;
    const photoR = 32;

    ctx.save();
    drawRoundedRect(ctx, photoX, photoY, photoW, photoH, photoR);
    ctx.fillStyle = isLightHex(activeTheme.cardBg) ? '#F8FAFC' : 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.clip();

    if (productImg) {
      const pad = 22;
      const availW = photoW - pad * 2;
      const availH = photoH - pad * 2;
      const scale = Math.min(availW / productImg.width, availH / productImg.height);
      const dw = productImg.width * scale;
      const dh = productImg.height * scale;
      const dx = photoX + (photoW - dw) / 2;
      const dy = photoY + (photoH - dh) / 2;
      ctx.drawImage(productImg, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(imgLoading ? 'Loading product photo...' : 'Kajufa Product', photoX + photoW / 2, photoY + photoH / 2);
    }

    // Subtle integrated watermark tucked right inside bottom-left of photo box (cannot crop without cutting image!)
    ctx.fillStyle = 'rgba(15,23,42,0.52)';
    drawRoundedRect(ctx, photoX + 18, photoY + photoH - 54, 152, 36, 18);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KAJUFA', photoX + 94, photoY + photoH - 35);

    // ORDERED stamp badge in Ordered Flex mode
    if (isOrdered) {
      ctx.save();
      ctx.translate(photoX + photoW - 110, photoY + 62);
      ctx.rotate(0.14);
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#16A34A';
      drawRoundedRect(ctx, -112, -32, 224, 64, 16);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      drawRoundedRect(ctx, -104, -24, 208, 48, 11);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓ ORDERED', 0, 1);
      ctx.restore();
    } else if ((payload.discountPercent ?? 0) > 0) {
      ctx.fillStyle = '#F85606';
      drawRoundedRect(ctx, photoX + 18, photoY + 18, 134, 46, 14);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 23px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`-${Math.round(payload.discountPercent!)}% OFF`, photoX + 85, photoY + 42);
    }

    ctx.restore();

    // 9. Anti-Crop Floating Kajufa Crest overlapping the top seam of the product card!
    const crestW = 284;
    const crestH = 74;
    const crestX = (W - crestW) / 2;
    const crestY = cardY - crestH / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(2,22,39,0.24)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#02233E';
    drawRoundedRect(ctx, crestX, crestY, crestW, crestH, 37);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, crestX, crestY, crestW, crestH, 37);
    ctx.stroke();

    // Circular Kajufa Logo inside crest
    const lSize = 52;
    const lx = crestX + 14;
    const ly = crestY + 11;
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx + lSize / 2, ly + lSize / 2, lSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (logoImg) {
      ctx.drawImage(logoImg, lx, ly, lSize, lSize);
    } else {
      ctx.fillStyle = '#F85606';
      ctx.fillRect(lx, ly, lSize, lSize);
    }
    ctx.restore();

    // Crest wordmark
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('KAJUFA', lx + lSize + 18, crestY + crestH / 2 + 1);

    // Accent dot
    ctx.fillStyle = '#F85606';
    ctx.beginPath();
    ctx.arc(crestX + crestW - 26, crestY + crestH / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 10. Product Title (inside card, below photo)
    const infoTop = photoY + photoH + 34;
    ctx.save();
    ctx.fillStyle = activeTheme.cardText;
    ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const titleLines = wrapTextLines(ctx, payload.title, cardW - 108, 2);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, infoTop + idx * 42);
    });
    ctx.restore();

    // 11. Price row OR Hide Price badge
    const priceY = infoTop + titleLines.length * 42 + 26;
    if (hidePrice) {
      ctx.save();
      const chipText = isOrdered ? 'PRICE HIDDEN  •  MY TREAT' : 'ASK FOR SURPRISE PRICE';
      ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
      const cw = ctx.measureText(chipText).width + 58;
      ctx.fillStyle = isLightHex(activeTheme.cardBg) ? '#F1F5F9' : 'rgba(255,255,255,0.14)';
      drawRoundedRect(ctx, (W - cw) / 2, priceY, cw, 54, 27);
      ctx.fill();
      ctx.fillStyle = isLightHex(activeTheme.cardBg) ? '#475569' : '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(chipText, W / 2, priceY + 28);
      ctx.restore();
    } else {
      const priceText = formatPkr(payload.pricePkr);
      const hasStrike =
        (payload.compareAtPricePkr ?? 0) > payload.pricePkr && (payload.discountPercent ?? 0) > 0;
      ctx.save();
      ctx.font = '800 50px "Plus Jakarta Sans", system-ui, sans-serif';
      const pw = ctx.measureText(priceText).width;
      const strikeText = hasStrike ? formatPkr(payload.compareAtPricePkr!) : '';
      ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
      const sw = hasStrike ? ctx.measureText(strikeText).width + 20 : 0;
      const totalW = pw + sw;
      const pxStart = (W - totalW) / 2;

      ctx.font = '800 50px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = activeTheme.accent;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(priceText, pxStart, priceY + 26);

      if (hasStrike) {
        ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(strikeText, pxStart + pw + 20, priceY + 28);
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(pxStart + pw + 18, priceY + 28);
        ctx.lineTo(pxStart + pw + sw, priceY + 28);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 12. Inner anti-crop footer signature anchored inside the white card
    ctx.save();
    ctx.strokeStyle = isLightHex(activeTheme.cardBg) ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cardX + 90, cardY + cardH - 64);
    ctx.lineTo(cardX + cardW - 90, cardY + cardH - 64);
    ctx.stroke();

    ctx.fillStyle = isLightHex(activeTheme.cardBg) ? '#64748B' : '#CBD5E1';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const footerBrand = (settings.brandName || 'Kajufa').toUpperCase();
    ctx.fillText(`FOUND ON ${footerBrand}  •  CASH ON DELIVERY PAKISTAN`, W / 2, cardY + cardH - 34);
    ctx.restore();

    // 13. Subtle outer footer pill
    ctx.save();
    ctx.fillStyle = isLightHex(activeTheme.bgEnd) ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.72)';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isOrdered && payload.orderNumber ? `Order ${payload.orderNumber}  •  ${settings.brandName || 'Kajufa'}` : `Shop this on ${settings.brandName || 'Kajufa'}`,
      W / 2,
      H - 52
    );
    ctx.restore();
  }, [
    activeFont,
    activeTheme,
    defaultHeadline,
    fontSize,
    fontsTick,
    headline,
    hidePrice,
    imgLoading,
    isOrdered,
    logoImg,
    payload.compareAtPricePkr,
    payload.discountPercent,
    payload.orderNumber,
    payload.pricePkr,
    payload.title,
    productImg,
    settings.brandName,
    textColor,
  ]);

  const exportBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        resolve(null);
        return;
      }
      canvas.toBlob((blob) => resolve(blob), 'image/png', 1);
    });

  const handleDownload = async () => {
    setBusy(true);
    try {
      const blob = await exportBlob();
      if (!blob) throw new Error('Could not generate image.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = isOrdered ? 'kajufa-ordered-card' : 'kajufa-ask-friend-card';
      a.href = url;
      a.download = `${slug}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('HD Card downloaded! Ready to send on WhatsApp or Stories.', 'success');
    } catch {
      toast('Could not download card image.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    setBusy(true);
    try {
      const blob = await exportBlob();
      if (!blob) throw new Error('Could not generate image.');
      const file = new File(
        [blob],
        isOrdered ? 'kajufa-ordered.png' : 'kajufa-ask-friend.png',
        { type: 'image/png' }
      );
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: payload.title,
          text: `${headline} — ${payload.title} on Kajufa!`,
        });
        toast('Card shared!', 'success');
      } else {
        await handleDownload();
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      await handleDownload();
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    const preset = SOCIAL_CARD_THEMES.find((t) => t.id === (isOrdered ? 'midnight' : 'sunset')) ?? SOCIAL_CARD_THEMES[0];
    setHeadline(defaultHeadline);
    selectPreset(preset);
    setFontId('jakarta');
    setFontSize(isOrdered ? 58 : 68);
    setHidePrice(false);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isOrdered ? 'Ordered Flex Card Studio' : 'Ask a Friend Card Studio'}
    >
      <div className="bg-white rounded-2xl border border-[#E2E8F0] w-full max-w-5xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 sm:px-5 py-3 bg-[#0F172A] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${isOrdered ? 'bg-[#16A34A]' : 'bg-[#F85606]'}`}>
              {isOrdered ? <Check className="h-4 w-4" /> : <Gift className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {isOrdered ? 'Ordered Flex Card Studio' : 'Ask a Friend Card Studio'}
              </h2>
              <p className="hidden sm:block text-[11px] text-slate-300 truncate">
                Customize theme, colors &amp; message, then download or share on WhatsApp.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Quick mobile Customize / Preview toggle directly in header */}
            <button
              type="button"
              onClick={() => setMobileTab((t) => (t === 'customize' ? 'preview' : 'customize'))}
              className={`lg:hidden h-8 px-3 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                mobileTab === 'customize'
                  ? 'bg-white text-[#0F172A]'
                  : 'bg-[#F85606] text-white hover:bg-[#EA580C]'
              }`}
            >
              {mobileTab === 'customize' ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </>
              ) : (
                <>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Customize
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close card studio"
              className="h-8 w-8 rounded-lg hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* Left / Top: Live High-Res Card Preview (shrinks into mini live bar on mobile Customize mode) */}
          <div
            className={`lg:col-span-6 bg-[#F1F5F9] border-b lg:border-b-0 lg:border-r border-[#E2E8F0] ${
              mobileTab === 'customize'
                ? 'p-2.5 sm:p-3 flex flex-row items-center gap-3 shrink-0 lg:p-6 lg:flex-col lg:justify-center lg:overflow-y-auto'
                : 'flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 lg:p-6 flex flex-col items-center justify-center'
            }`}
          >
            <div
              className={
                mobileTab === 'customize'
                  ? 'w-[74px] sm:w-[88px] lg:w-full lg:max-w-[360px] rounded-xl lg:rounded-2xl overflow-hidden shadow-md lg:shadow-xl bg-slate-900/5 shrink-0'
                  : 'w-full max-w-[300px] sm:max-w-[340px] lg:max-w-[360px] rounded-2xl overflow-hidden shadow-xl bg-slate-900/5'
              }
            >
              <canvas
                ref={canvasRef}
                className="block w-full h-auto"
                aria-label="Live shareable Kajufa card preview"
              />
            </div>

            {/* Compact live-preview summary shown on mobile ONLY while editing */}
            {mobileTab === 'customize' && (
              <div className="flex-1 min-w-0 lg:hidden flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#0F172A] truncate">
                    Live Preview
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {activeTheme.name} · {activeFont.label} · {fontSize}px
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileTab('preview')}
                  className="h-8 px-3 rounded-lg bg-[#0F172A] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Full View
                </button>
              </div>
            )}

            {/* Desktop Preview Action Bar */}
            <div className="hidden lg:grid mt-4 w-full max-w-[360px] grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleShare()}
                className="h-10 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="h-4 w-4" />
                Share Card
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className="h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Save PNG
              </button>
            </div>
          </div>

          {/* Mobile Action Bar directly below Full Preview (Customize button unmistakable!) */}
          {mobileTab === 'preview' && (
            <div className="lg:hidden shrink-0 bg-white border-t border-[#E2E8F0] px-3 py-2.5 space-y-2">
              <button
                type="button"
                onClick={() => setMobileTab('customize')}
                className="w-full h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <SlidersHorizontal className="h-4 w-4 text-[#F85606]" />
                Customize Theme, Colors &amp; Text
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleShare()}
                  className="h-10 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" />
                  Share Card
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDownload()}
                  className="h-10 rounded-xl bg-[#F1F5F9] hover:bg-slate-200 border border-[#E2E8F0] disabled:opacity-60 text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Save PNG
                </button>
              </div>
            </div>
          )}

          {/* Right / Mobile Customize Tab: Customization Controls */}
          <div
            className={`lg:col-span-6 ${
              mobileTab === 'customize' ? 'flex-1 min-h-0 flex flex-col' : 'hidden lg:flex lg:flex-col lg:min-h-0'
            }`}
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
              {/* Message Text */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                    <Type className="h-3.5 w-3.5 text-[#F85606]" />
                    Card Message
                  </label>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-[11px] font-semibold text-slate-500 hover:text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>
              <input
                type="text"
                maxLength={70}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder={defaultHeadline}
                className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] bg-[#F5F6F8] focus:bg-white focus:border-[#F85606] focus:outline-none text-sm font-semibold text-[#0F172A]"
              />
              <div className="flex flex-wrap gap-1.5">
                {quickLines.map((line) => (
                  <button
                    key={line}
                    type="button"
                    onClick={() => setHeadline(line)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      headline === line
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-white text-slate-600 border-[#E2E8F0] hover:border-slate-400'
                    }`}
                  >
                    {line}
                  </button>
                ))}
              </div>
            </section>

            {/* Hide Price toggle (prominent on ordered flex, available on both!) */}
            <button
              type="button"
              onClick={() => setHidePrice((v) => !v)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                hidePrice
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-[#F5F6F8] border-[#E2E8F0] text-[#0F172A] hover:border-slate-300'
              }`}
            >
              <span className="inline-flex items-center gap-2 text-xs font-extrabold">
                {hidePrice ? <EyeOff className="h-4 w-4 text-emerald-600" /> : <Eye className="h-4 w-4 text-slate-500" />}
                {hidePrice ? 'Price Hidden on Card' : 'Hide Price on Card'}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                  hidePrice ? 'bg-emerald-600 text-white' : 'bg-white text-slate-500 border border-[#E2E8F0]'
                }`}
              >
                {hidePrice ? 'ON' : 'OFF'}
              </span>
            </button>

            {/* Theme Presets */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#F85606]" />
                  Card Themes
                </span>
                <button
                  type="button"
                  onClick={() => setCustomMode((v) => !v)}
                  className={`text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    customMode ? 'text-[#F85606]' : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                  {customMode ? 'Custom Active' : 'Custom Colors'}
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {SOCIAL_CARD_THEMES.map((t) => {
                  const active = !customMode && themeId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => selectPreset(t)}
                      className={`group flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all cursor-pointer ${
                        active ? 'border-[#F85606] ring-2 ring-[#F85606]/25 bg-orange-50/40' : 'border-[#E2E8F0] hover:border-slate-300'
                      }`}
                      title={t.name}
                    >
                      <span
                        className="h-8 w-full rounded-lg border border-black/10"
                        style={{ background: `linear-gradient(135deg, ${t.bgStart}, ${t.bgEnd})` }}
                      />
                      <span className="text-[10px] font-bold text-slate-700 truncate w-full text-center">
                        {t.name.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Custom Color Builder */}
              {customMode && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[#F5F6F8] border border-[#E2E8F0]">
                  {[
                    { label: 'BG Start', val: customBgStart, set: setCustomBgStart },
                    { label: 'BG End', val: customBgEnd, set: setCustomBgEnd },
                    { label: 'Card Fill', val: customCardBg, set: setCustomCardBg },
                    { label: 'Price Color', val: customAccent, set: setCustomAccent },
                  ].map((c) => (
                    <label key={c.label} className="flex flex-col gap-1 cursor-pointer">
                      <span className="text-[10px] font-bold text-slate-600">{c.label}</span>
                      <div className="flex items-center gap-1.5 h-9 px-2 rounded-lg bg-white border border-[#E2E8F0]">
                        <input
                          type="color"
                          value={c.val}
                          onChange={(e) => {
                            c.set(e.target.value);
                            setCustomMode(true);
                          }}
                          className="h-5 w-6 rounded cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="text-[10px] font-mono text-slate-600 uppercase truncate">
                          {c.val}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </section>

            {/* Font Family, Size & Message Color */}
            <section className="space-y-3 pt-1 border-t border-slate-100">
              <div>
                <span className="block text-xs font-extrabold text-[#0F172A] mb-2">Font Style</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {SOCIAL_CARD_FONTS.map((f) => {
                    const active = fontId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFontId(f.id)}
                        style={{ fontFamily: f.family, fontStyle: f.italic ? 'italic' : 'normal' }}
                        className={`h-9 px-2.5 rounded-xl border text-xs font-bold truncate cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-white text-slate-700 border-[#E2E8F0] hover:border-slate-400'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] mb-1.5">
                    <span>Font Size</span>
                    <span className="font-mono text-[#F85606]">{fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={32}
                    max={84}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="w-full accent-[#F85606] cursor-pointer"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-[#0F172A] mb-1.5">Message Color</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {['#FFFFFF', '#0F172A', '#FDE047', '#FED7AA', '#FBCFE8', '#A7F3D0'].map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setTextColor(swatch)}
                        aria-label={`Set message color ${swatch}`}
                        className={`h-7 w-7 rounded-full border-2 cursor-pointer ${
                          textColor.toUpperCase() === swatch ? 'border-[#F85606] scale-110' : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    ))}
                    <input
                      type="color"
                      value={textColor}
                      onChange={(e) => setTextColor(e.target.value)}
                      title="Pick custom message color"
                      className="h-7 w-7 rounded-full border border-slate-300 cursor-pointer overflow-hidden p-0 bg-transparent"
                    />
                  </div>
                </div>
              </div>
            </section>
            </div>

            {/* Sticky Mobile Share / Save Bar while customizing */}
            <div className="lg:hidden shrink-0 bg-white border-t border-[#E2E8F0] px-3 py-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleShare()}
                className="h-10 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="h-4 w-4" />
                Share Card
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className="h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Save PNG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
