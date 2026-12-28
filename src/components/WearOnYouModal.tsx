import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Crop,
  Download,
  Eraser,
  FlipHorizontal,
  ImagePlus,
  Move,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { WEARABLE_PRESETS, getWearableTryOnType } from '../lib/wearable';
import { safeExternalUrl } from '../lib/commerce';
import type { CatalogProduct } from '../types/kajufa';

interface TryOnContextValue {
  openTryOn: (product: CatalogProduct) => void;
  closeTryOn: () => void;
}

const TryOnContext = createContext<TryOnContextValue>({
  openTryOn: () => {},
  closeTryOn: () => {},
});

export function useTryOn(): TryOnContextValue {
  return useContext(TryOnContext);
}

/**
 * Corner-seeded BFS flood-fill background removal (100% on-device).
 * Returns a transparent PNG data URL and base dimensions for further erasing/cropping.
 */
function buildCutoutDataUrl(img: HTMLImageElement, tolerance: number): string | null {
  try {
    const maxDim = 560;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 400) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 400) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const samplePatch = (cx: number, cy: number): [number, number, number] => {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const px = Math.min(w - 1, Math.max(0, cx + dx));
          const py = Math.min(h - 1, Math.max(0, cy + dy));
          const idx = (py * w + px) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          count++;
        }
      }
      return [r / count, g / count, b / count];
    };

    const corners = [
      samplePatch(0, 0),
      samplePatch(w - 3, 0),
      samplePatch(0, h - 3),
      samplePatch(w - 3, h - 3),
    ];

    const bgR = corners.reduce((acc, c) => acc + c[0], 0) / 4;
    const bgG = corners.reduce((acc, c) => acc + c[1], 0) / 4;
    const bgB = corners.reduce((acc, c) => acc + c[2], 0) / 4;

    const tolSq = tolerance * tolerance;
    const featherSq = (tolerance + 18) * (tolerance + 18);

    const colorDistSq = (idx: number) => {
      const dr = data[idx] - bgR;
      const dg = data[idx + 1] - bgG;
      const db = data[idx + 2] - bgB;
      return dr * dr + dg * dg + db * db;
    };

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const pushIfSeed = (x: number, y: number) => {
      const pos = y * w + x;
      if (visited[pos]) return;
      if (colorDistSq(pos * 4) <= featherSq) {
        visited[pos] = 1;
        queue[tail++] = pos;
      }
    };

    for (let x = 0; x < w; x++) {
      pushIfSeed(x, 0);
      pushIfSeed(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      pushIfSeed(0, y);
      pushIfSeed(w - 1, y);
    }

    const whiteThreshold = Math.max(205, 255 - tolerance * 0.65);

    while (head < tail) {
      const pos = queue[head++];
      const idx = pos * 4;
      const dist = colorDistSq(idx);
      const isNearWhite =
        bgR > 220 &&
        bgG > 220 &&
        bgB > 220 &&
        data[idx] >= whiteThreshold &&
        data[idx + 1] >= whiteThreshold &&
        data[idx + 2] >= whiteThreshold;

      if (dist <= tolSq || isNearWhite) {
        data[idx + 3] = 0;
      } else {
        const ratio = Math.min(1, Math.max(0, (Math.sqrt(dist) - tolerance) / 18));
        data[idx + 3] = Math.round(data[idx + 3] * ratio);
        continue;
      }

      const x = pos % w;
      const y = (pos - x) / w;
      if (x > 0) {
        const n = pos - 1;
        if (!visited[n] && colorDistSq(n * 4) <= featherSq) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x < w - 1) {
        const n = pos + 1;
        if (!visited[n] && colorDistSq(n * 4) <= featherSq) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y > 0) {
        const n = pos - w;
        if (!visited[n] && colorDistSq(n * 4) <= featherSq) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y < h - 1) {
        const n = pos + w;
        if (!visited[n] && colorDistSq(n * 4) <= featherSq) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

interface PointerPoint {
  x: number;
  y: number;
}

const WearOnYouModal: React.FC<{
  product: CatalogProduct;
  onClose: () => void;
}> = ({ product, onClose }) => {
  const wearableType = getWearableTryOnType(product) ?? 'clothing';
  const preset = WEARABLE_PRESETS[wearableType];

  const validImages = useMemo(
    () => product.images.map((u) => safeExternalUrl(u)).filter((u): u is string => Boolean(u)),
    [product.images]
  );

  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const [userPhotoUrl, setUserPhotoUrl] = useState<string | null>(null);
  const [userPhotoSize, setUserPhotoSize] = useState<{ w: number; h: number }>({ w: 3, h: 4 });
  const [consentChecked, setConsentChecked] = useState(true);

  // Loaded same-origin product image for cutout, erase brush, crop & PNG save
  const [loadedProductImg, setLoadedProductImg] = useState<HTMLImageElement | null>(null);
  const [proxyFailed, setProxyFailed] = useState(false);
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(preset.defaultRemoveBg);
  const [tolerance, setTolerance] = useState(38);
  const [processingProduct, setProcessingProduct] = useState(false);

  // Crop sliders (percentage trimmed off each edge — default crops head off clothing? user can tap one-click preset or adjust!)
  const [cropTop, setCropTop] = useState(0);
  const [cropBottom, setCropBottom] = useState(0);
  const [cropSides, setCropSides] = useState(0);
  const [showCropPanel, setShowCropPanel] = useState(wearableType === 'clothing');

  // Erase brush state (to wipe out model face / hands / neck / unwanted areas with finger!)
  const [toolMode, setToolMode] = useState<'move' | 'erase'>('move');
  const [brushSize, setBrushSize] = useState(28);
  const [erasedDataUrl, setErasedDataUrl] = useState<string | null>(null);
  const [hasErased, setHasErased] = useState(false);
  const eraseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eraseHistoryRef = useRef<string[]>([]);
  const erasingRef = useRef(false);

  // Overlay transform (normalized center coordinates relative to preview stage)
  const [posX, setPosX] = useState(preset.defaultX);
  const [posY, setPosY] = useState(preset.defaultY);
  const [scale, setScale] = useState(preset.defaultScale);
  const [rotation, setRotation] = useState(0);
  const [opacity, setOpacity] = useState(0.95);
  const [flipX, setFlipX] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const overlayImgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live refs for smooth multi-touch gestures (pinch zoom + twist rotate + drag)
  const pointersRef = useRef<Map<number, PointerPoint>>(new Map());
  const gestureRef = useRef<{
    startDist: number;
    startAngle: number;
    startScale: number;
    startRotation: number;
    startMidX: number;
    startMidY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);
  const singleDragRef = useRef<{
    startX: number;
    startY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);

  const transformRef = useRef({ posX, posY, scale, rotation });
  useEffect(() => {
    transformRef.current = { posX, posY, scale, rotation };
  }, [posX, posY, scale, rotation]);

  const currentSourceUrl = validImages[selectedImgIdx] || validImages[0] || '';

  // Escape key + body scroll lock
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (userPhotoUrl && userPhotoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(userPhotoUrl);
      }
    };
  }, [userPhotoUrl]);

  // Load selected product image through our allowlisted same-origin proxy so canvas is never tainted
  useEffect(() => {
    if (!currentSourceUrl) return;
    let cancelled = false;
    setProcessingProduct(true);
    setProxyFailed(false);
    setLoadedProductImg(null);
    setCutoutUrl(null);
    setErasedDataUrl(null);
    setHasErased(false);
    eraseCanvasRef.current = null;
    eraseHistoryRef.current = [];

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      setLoadedProductImg(img);
      setProcessingProduct(false);
    };
    img.onerror = () => {
      if (cancelled) return;
      setProxyFailed(true);
      setProcessingProduct(false);
    };
    img.src = `/api/product-image?url=${encodeURIComponent(currentSourceUrl)}`;

    return () => {
      cancelled = true;
    };
  }, [currentSourceUrl]);

  // Recompute background cutout when image / toggle / tolerance changes
  useEffect(() => {
    if (!loadedProductImg || !removeBg) {
      setCutoutUrl(null);
      setErasedDataUrl(null);
      setHasErased(false);
      eraseCanvasRef.current = null;
      eraseHistoryRef.current = [];
      return;
    }
    const url = buildCutoutDataUrl(loadedProductImg, tolerance);
    setCutoutUrl(url);
    setErasedDataUrl(null);
    setHasErased(false);
    eraseCanvasRef.current = null;
    eraseHistoryRef.current = [];
  }, [loadedProductImg, removeBg, tolerance]);

  const handleResetTransform = useCallback(() => {
    setPosX(preset.defaultX);
    setPosY(preset.defaultY);
    setScale(preset.defaultScale);
    setRotation(0);
    setOpacity(0.95);
    setFlipX(false);
  }, [preset]);

  const applyCropPreset = (kind: 'full' | 'no_face' | 'garment' | 'center') => {
    if (kind === 'full') {
      setCropTop(0);
      setCropBottom(0);
      setCropSides(0);
    } else if (kind === 'no_face') {
      setCropTop(30);
      setCropBottom(4);
      setCropSides(6);
    } else if (kind === 'garment') {
      setCropTop(34);
      setCropBottom(14);
      setCropSides(12);
    } else {
      setCropTop(18);
      setCropBottom(18);
      setCropSides(18);
    }
  };

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setStatusMsg('Please choose a JPG, PNG, or WebP photo from your gallery.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setStatusMsg('Please select a photo smaller than 12 MB.');
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      setUserPhotoSize({
        w: probe.naturalWidth || 3,
        h: probe.naturalHeight || 4,
      });
      setUserPhotoUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setStatusMsg('');
      handleResetTransform();
      setToolMode('move');
    };
    probe.onerror = () => {
      URL.revokeObjectURL(nextUrl);
      setStatusMsg('Could not open that photo. Try another image.');
    };
    probe.src = nextUrl;
  };

  const ensureEraseCanvas = useCallback(async (): Promise<HTMLCanvasElement | null> => {
    if (eraseCanvasRef.current) return eraseCanvasRef.current;
    if (!loadedProductImg) return null;

    const baseSrc = removeBg && cutoutUrl ? cutoutUrl : loadedProductImg.src;
    const base = await new Promise<HTMLImageElement | null>((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = baseSrc;
    });
    if (!base) return null;

    const maxDim = 560;
    const s = Math.min(1, maxDim / Math.max(base.naturalWidth || 1, base.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((base.naturalWidth || 400) * s));
    canvas.height = Math.max(1, Math.round((base.naturalHeight || 400) * s));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
    eraseCanvasRef.current = canvas;
    return canvas;
  }, [cutoutUrl, loadedProductImg, removeBg]);

  const eraseAtClientPoint = useCallback(
    async (clientX: number, clientY: number) => {
      const imgEl = overlayImgRef.current;
      if (!imgEl || !loadedProductImg) return;
      const canvas = await ensureEraseCanvas();
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Convert client point into unrotated overlay image local normalized coordinates (0..1)
      const rect = imgEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;

      const rad = (-rotation * Math.PI) / 180;
      const localRotX = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localRotY = dx * Math.sin(rad) + dy * Math.cos(rad);

      const unflippedX = flipX ? -localRotX : localRotX;

      const renderedW = imgEl.offsetWidth || rect.width || 1;
      const renderedH = imgEl.offsetHeight || rect.height || 1;
      const u = unflippedX / renderedW + 0.5;
      const v = localRotY / renderedH + 0.5;

      if (u < -0.1 || u > 1.1 || v < -0.1 || v > 1.1) return;

      const px = u * canvas.width;
      const py = v * canvas.height;
      const radius = (brushSize / Math.max(80, renderedW)) * canvas.width;

      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(px, py, Math.max(6, radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      setErasedDataUrl(canvas.toDataURL('image/png'));
      setHasErased(true);
    },
    [brushSize, ensureEraseCanvas, flipX, loadedProductImg, rotation]
  );

  const handleUndoErase = () => {
    const prev = eraseHistoryRef.current.pop();
    if (!prev || !eraseCanvasRef.current) {
      setErasedDataUrl(null);
      setHasErased(false);
      eraseCanvasRef.current = null;
      return;
    }
    const im = new Image();
    im.onload = () => {
      const c = eraseCanvasRef.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(im, 0, 0, c.width, c.height);
      setErasedDataUrl(prev);
      setHasErased(eraseHistoryRef.current.length > 0);
    };
    im.src = prev;
  };

  const handleClearErases = () => {
    setErasedDataUrl(null);
    setHasErased(false);
    eraseCanvasRef.current = null;
    eraseHistoryRef.current = [];
  };

  // Multi-touch Pinch-to-Zoom + Twist-to-Rotate + Single-Finger Drag on the WHOLE stage
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || !userPhotoUrl) return;

    if (toolMode === 'erase') {
      if (proxyFailed || !loadedProductImg) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      erasingRef.current = true;
      void (async () => {
        const c = await ensureEraseCanvas();
        if (c) {
          eraseHistoryRef.current.push(c.toDataURL('image/png'));
          if (eraseHistoryRef.current.length > 12) eraseHistoryRef.current.shift();
        }
        await eraseAtClientPoint(e.clientX, e.clientY);
      })();
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      singleDragRef.current = {
        startX: pts[0].x,
        startY: pts[0].y,
        startPosX: transformRef.current.posX,
        startPosY: transformRef.current.posY,
      };
      gestureRef.current = null;
    } else if (pts.length >= 2) {
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      gestureRef.current = {
        startDist: Math.max(12, Math.hypot(dx, dy)),
        startAngle: Math.atan2(dy, dx),
        startScale: transformRef.current.scale,
        startRotation: transformRef.current.rotation,
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
        startPosX: transformRef.current.posX,
        startPosY: transformRef.current.posY,
      };
      singleDragRef.current = null;
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || !userPhotoUrl) return;

    if (toolMode === 'erase') {
      if (!erasingRef.current) return;
      void eraseAtClientPoint(e.clientX, e.clientY);
      return;
    }

    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const rect = stageRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const pts = Array.from(pointersRef.current.values());
    if (pts.length >= 2 && gestureRef.current) {
      const g = gestureRef.current;
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const dist = Math.max(12, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;

      const nextScale = Math.min(2.2, Math.max(0.15, g.startScale * (dist / g.startDist)));
      let angleDelta = ((angle - g.startAngle) * 180) / Math.PI;
      if (angleDelta > 180) angleDelta -= 360;
      if (angleDelta < -180) angleDelta += 360;
      const nextRot = Math.round(Math.min(180, Math.max(-180, g.startRotation + angleDelta)));

      setScale(nextScale);
      setRotation(nextRot);
      setPosX(Math.min(1.15, Math.max(-0.15, g.startPosX + (midX - g.startMidX) / rect.width)));
      setPosY(Math.min(1.15, Math.max(-0.15, g.startPosY + (midY - g.startMidY) / rect.height)));
    } else if (pts.length === 1 && singleDragRef.current) {
      const d = singleDragRef.current;
      setPosX(Math.min(1.15, Math.max(-0.15, d.startPosX + (pts[0].x - d.startX) / rect.width)));
      setPosY(Math.min(1.15, Math.max(-0.15, d.startPosY + (pts[0].y - d.startY) / rect.height)));
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (toolMode === 'erase') {
      erasingRef.current = false;
      return;
    }

    pointersRef.current.delete(e.pointerId);
    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      // Smooth handoff back to single-finger drag when lifting one finger
      singleDragRef.current = {
        startX: pts[0].x,
        startY: pts[0].y,
        startPosX: transformRef.current.posX,
        startPosY: transformRef.current.posY,
      };
      gestureRef.current = null;
    } else if (pts.length === 0) {
      singleDragRef.current = null;
      gestureRef.current = null;
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!userPhotoUrl) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setScale((s) => Math.min(2.2, Math.max(0.15, Number((s * factor).toFixed(3)))));
  };

  const overlayDisplayUrl =
    erasedDataUrl
      ? erasedDataUrl
      : removeBg && cutoutUrl
      ? cutoutUrl
      : loadedProductImg
      ? `/api/product-image?url=${encodeURIComponent(currentSourceUrl)}`
      : currentSourceUrl;

  const cropClipPath =
    cropTop > 0 || cropBottom > 0 || cropSides > 0
      ? `inset(${cropTop}% ${cropSides}% ${cropBottom}% ${cropSides}%)`
      : undefined;

  const handleSavePreview = async () => {
    if (!userPhotoUrl || !stageRef.current) return;
    if (!loadedProductImg) {
      setStatusMsg('Saving preview requires the product image to finish loading.');
      return;
    }

    setSaving(true);
    setStatusMsg('');
    try {
      const targetMax = 1080;
      const ratio = userPhotoSize.w / Math.max(1, userPhotoSize.h);
      const outW = ratio >= 1 ? targetMax : Math.round(targetMax * ratio);
      const outH = ratio >= 1 ? Math.round(targetMax / ratio) : targetMax;

      const baseImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Base photo failed'));
        im.src = userPhotoUrl;
      });

      const activeOverlaySrc = erasedDataUrl
        ? erasedDataUrl
        : removeBg && cutoutUrl
        ? cutoutUrl
        : loadedProductImg.src;

      const overlayImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Overlay image failed'));
        im.src = activeOverlaySrc;
      });

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Draw user photo (object-cover match)
      const scaleCover = Math.max(outW / baseImg.naturalWidth, outH / baseImg.naturalHeight);
      const drawBW = baseImg.naturalWidth * scaleCover;
      const drawBH = baseImg.naturalHeight * scaleCover;
      ctx.drawImage(baseImg, (outW - drawBW) / 2, (outH - drawBH) / 2, drawBW, drawBH);

      // Compute full overlay box size matching stage CSS width (${scale * 100}%)
      const drawOW = outW * scale;
      const natW = overlayImg.naturalWidth || 1;
      const natH = overlayImg.naturalHeight || 1;
      const drawOH = drawOW / (natW / Math.max(1, natH));

      // Apply exact edge crop rectangle (matching CSS clip-path inset)
      const sx = (cropSides / 100) * natW;
      const sy = (cropTop / 100) * natH;
      const sw = Math.max(1, natW * (1 - (cropSides * 2) / 100));
      const sh = Math.max(1, natH * (1 - (cropTop + cropBottom) / 100));

      const dx = -drawOW / 2 + (cropSides / 100) * drawOW;
      const dy = -drawOH / 2 + (cropTop / 100) * drawOH;
      const dw = drawOW * (1 - (cropSides * 2) / 100);
      const dh = drawOH * (1 - (cropTop + cropBottom) / 100);

      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.translate(posX * outW, posY * outH);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipX ? -1 : 1, 1);
      ctx.drawImage(overlayImg, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.restore();

      const badgeText = 'Kajufa Preview · Actual fit may vary';
      const fontSize = Math.max(16, Math.round(outW * 0.022));
      ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
      const padX = Math.round(fontSize * 0.7);
      const padY = Math.round(fontSize * 0.45);
      const textW = ctx.measureText(badgeText).width;
      const bx = outW - textW - padX * 2 - 18;
      const by = outH - fontSize - padY * 2 - 18;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(bx, by, textW + padX * 2, fontSize + padY * 2, 10);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(badgeText, bx + padX, by + fontSize + padY - 3);

      const blobUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = blobUrl;
      const safeName = product.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'product';
      link.download = `kajufa-tryon-${safeName}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setStatusMsg('Preview saved to your device!');
    } catch {
      setStatusMsg('Could not save preview image. Please try another photo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Wear on You preview for ${product.title}`}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[95vh] bg-white sm:rounded-2xl rounded-t-2xl shadow-2xl border border-[#E2E8F0] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E2E8F0] bg-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-orange-50 border border-orange-200 text-[#F85606] flex items-center justify-center shrink-0">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[#0F172A] leading-tight">
                Wear on You <span className="text-xs font-semibold text-slate-400">· {preset.label} Preview</span>
              </h2>
              <p className="text-[11px] text-slate-500 truncate">{product.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Wear on You preview"
            className="h-9 w-9 rounded-full hover:bg-slate-100 text-slate-500 hover:text-[#0F172A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Privacy Badge */}
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
            <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
            <span>
              <strong>100% On-Device Privacy:</strong> Your photo stays on your phone — never uploaded, stored, or shared.
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handlePhotoSelected}
          />

          {!userPhotoUrl ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-[#F5F6F8] p-6 sm:p-8 text-center space-y-4">
              {currentSourceUrl && (
                <div className="mx-auto h-28 w-28 rounded-xl overflow-hidden bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-center">
                  <img
                    src={overlayDisplayUrl}
                    alt={product.title}
                    referrerPolicy="no-referrer"
                    style={cropClipPath ? { clipPath: cropClipPath } : undefined}
                    className="h-full w-full object-contain"
                  />
                </div>
              )}

              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  Choose a Photo from Your Gallery
                </h3>
                <p className="mt-1 text-xs text-slate-600 max-w-sm mx-auto">
                  Pinch with 2 fingers to zoom &amp; rotate, or use <strong>Hide Face / Erase Brush</strong> if the product photo shows a model.
                </p>
              </div>

              <label className="inline-flex items-start gap-2 text-left text-[11px] text-slate-600 max-w-sm mx-auto cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 accent-[#F85606] h-4 w-4 rounded shrink-0"
                />
                <span>
                  I confirm this is my own photo (or I have permission) and understand it stays on my device only.
                </span>
              </label>

              <div>
                <button
                  type="button"
                  disabled={!consentChecked}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 px-6 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-300 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-sm"
                >
                  <ImagePlus className="h-4 w-4" />
                  Select Photo from Gallery
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Mode Switcher Bar: Move/Pinch vs Erase Face/Area */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setToolMode('move')}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    toolMode === 'move'
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                  Move &amp; Pinch Zoom
                </button>

                <button
                  type="button"
                  disabled={proxyFailed}
                  onClick={() => setToolMode('erase')}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors disabled:opacity-50 ${
                    toolMode === 'erase'
                      ? 'bg-[#F85606] text-white border-[#F85606]'
                      : 'bg-orange-50 text-[#F85606] border-orange-200 hover:bg-orange-100'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Erase Face / Area
                </button>

                <button
                  type="button"
                  onClick={() => setShowCropPanel((v) => !v)}
                  className={`h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    showCropPanel || cropTop > 0 || cropBottom > 0 || cropSides > 0
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-slate-50'
                  }`}
                >
                  <Crop className="h-3.5 w-3.5" />
                  Crop Head
                </button>

                <div className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => setScale((s) => Math.max(0.15, Number((s - 0.1).toFixed(2))))}
                    className="h-8 w-8 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 flex items-center justify-center text-[#0F172A] cursor-pointer"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.1).toFixed(2))))}
                    className="h-8 w-8 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 flex items-center justify-center text-[#0F172A] cursor-pointer"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Interactive Multi-Touch Stage */}
              <div className="relative mx-auto max-w-md rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-900 select-none">
                <div
                  ref={stageRef}
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={handleStagePointerUp}
                  onPointerCancel={handleStagePointerUp}
                  onWheel={handleStageWheel}
                  className={`relative w-full overflow-hidden touch-none ${
                    toolMode === 'erase' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                  }`}
                  style={{
                    touchAction: 'none',
                    aspectRatio: `${Math.max(0.55, Math.min(1.6, userPhotoSize.w / Math.max(1, userPhotoSize.h)))}`,
                  }}
                >
                  <img
                    src={userPhotoUrl}
                    alt="Your selected photo"
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />

                  {currentSourceUrl && (
                    <div
                      className="pointer-events-none absolute"
                      style={{
                        left: `${posX * 100}%`,
                        top: `${posY * 100}%`,
                        width: `${scale * 100}%`,
                        opacity,
                        transform: `translate(-50%, -50%) rotate(${rotation}deg) scaleX(${flipX ? -1 : 1})`,
                      }}
                    >
                      <img
                        ref={overlayImgRef}
                        src={overlayDisplayUrl}
                        alt={product.title}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={cropClipPath ? { clipPath: cropClipPath } : undefined}
                        className="w-full h-auto object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.28)] pointer-events-none"
                      />
                    </div>
                  )}

                  <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md bg-slate-900/70 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur-xs">
                    {toolMode === 'erase' ? (
                      <>
                        <Eraser className="h-3 w-3 text-[#F85606]" />
                        Rub over model&apos;s face to erase
                      </>
                    ) : (
                      <>
                        <Move className="h-3 w-3" />
                        1 finger: Move · 2 fingers: Pinch zoom &amp; rotate
                      </>
                    )}
                  </div>

                  {processingProduct && (
                    <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md bg-white/90 px-2 py-1 text-[10px] font-bold text-[#0F172A]">
                      Preparing cutout...
                    </div>
                  )}
                </div>
              </div>

              {/* Erase Brush Toolbar */}
              {toolMode === 'erase' && !proxyFailed && (
                <div className="bg-orange-50/80 border border-orange-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-[11px] font-bold text-[#0F172A] flex-1 min-w-[160px]">
                    <span className="shrink-0">Brush Size</span>
                    <input
                      type="range"
                      min={10}
                      max={75}
                      step={2}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-[#F85606] cursor-pointer"
                    />
                    <span className="tabular-nums text-slate-600 w-7 text-right">{brushSize}</span>
                  </label>

                  <button
                    type="button"
                    disabled={!hasErased}
                    onClick={handleUndoErase}
                    className="h-8 px-2.5 rounded-lg bg-white border border-orange-200 text-[11px] font-bold text-[#0F172A] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Undo
                  </button>

                  <button
                    type="button"
                    disabled={!hasErased}
                    onClick={handleClearErases}
                    className="h-8 px-2.5 rounded-lg bg-white border border-orange-200 text-[11px] font-bold text-[#DC2626] disabled:opacity-40 cursor-pointer"
                  >
                    Restore
                  </button>
                </div>
              )}

              {/* Model Face Crop Panel */}
              {showCropPanel && (
                <div className="bg-slate-50 border border-[#E2E8F0] rounded-xl p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-[#0F172A]">
                      Hide Model Face / Crop Edges
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyCropPreset('full')}
                        className="px-2 py-1 rounded-md bg-white border border-[#E2E8F0] text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Full
                      </button>
                      <button
                        type="button"
                        onClick={() => applyCropPreset('no_face')}
                        className="px-2 py-1 rounded-md bg-[#F85606] text-white text-[10px] font-bold hover:bg-[#EA580C] cursor-pointer"
                      >
                        Hide Face
                      </button>
                      <button
                        type="button"
                        onClick={() => applyCropPreset('garment')}
                        className="px-2 py-1 rounded-md bg-[#0F172A] text-white text-[10px] font-bold hover:bg-slate-800 cursor-pointer"
                      >
                        Item Only
                      </button>
                      <button
                        type="button"
                        onClick={() => applyCropPreset('center')}
                        className="px-2 py-1 rounded-md bg-white border border-[#E2E8F0] text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Center
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-slate-700">
                        <span>Crop Top (Face)</span>
                        <span className="tabular-nums">{cropTop}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={1}
                        value={cropTop}
                        onChange={(e) => setCropTop(Number(e.target.value))}
                        className="w-full accent-[#F85606] cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-slate-700">
                        <span>Crop Bottom</span>
                        <span className="tabular-nums">{cropBottom}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={45}
                        step={1}
                        value={cropBottom}
                        onChange={(e) => setCropBottom(Number(e.target.value))}
                        className="w-full accent-[#0F172A] cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-slate-700">
                        <span>Crop Sides</span>
                        <span className="tabular-nums">{cropSides}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={35}
                        step={1}
                        value={cropSides}
                        onChange={(e) => setCropSides(Number(e.target.value))}
                        className="w-full accent-[#0F172A] cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Fine Studio Controls */}
              <div className="bg-[#F5F6F8] rounded-xl p-3.5 space-y-3 border border-[#E2E8F0]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#0F172A]">
                      <span>Size (Zoom)</span>
                      <span className="text-slate-500 tabular-nums">{Math.round(scale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={2.2}
                      step={0.02}
                      value={scale}
                      onChange={(e) => setScale(Number(e.target.value))}
                      className="w-full accent-[#F85606] cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#0F172A]">
                      <span>Rotate</span>
                      <span className="text-slate-500 tabular-nums">{rotation}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={rotation}
                      onChange={(e) => setRotation(Number(e.target.value))}
                      className="w-full accent-[#F85606] cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#0F172A]">
                      <span>Opacity</span>
                      <span className="text-slate-500 tabular-nums">{Math.round(opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={1}
                      step={0.02}
                      value={opacity}
                      onChange={(e) => setOpacity(Number(e.target.value))}
                      className="w-full accent-[#F85606] cursor-pointer"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    disabled={proxyFailed}
                    onClick={() => setRemoveBg((v) => !v)}
                    className={`h-8 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-50 ${
                      removeBg && !proxyFailed
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    {removeBg && !proxyFailed ? 'BG Removed' : 'Remove BG'}
                  </button>

                  {removeBg && !proxyFailed && (
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 flex-1 min-w-[140px]">
                      <span className="shrink-0">Cutout</span>
                      <input
                        type="range"
                        min={15}
                        max={85}
                        step={2}
                        value={tolerance}
                        onChange={(e) => setTolerance(Number(e.target.value))}
                        className="w-full accent-[#0F172A] cursor-pointer"
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={() => setFlipX((f) => !f)}
                    className={`h-8 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
                      flipX
                        ? 'bg-orange-50 text-[#F85606] border-[#F85606]'
                        : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    <FlipHorizontal className="h-3.5 w-3.5" />
                    Flip
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleResetTransform();
                      applyCropPreset('full');
                      handleClearErases();
                    }}
                    className="h-8 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                </div>

                {proxyFailed && (
                  <p className="text-[11px] text-amber-700">
                    Background cutout, erase brush &amp; PNG export are unavailable right now — pinch zoom, crop &amp; drag still work normally.
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-w-[130px] h-10 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4 text-slate-500" />
                  Change Photo
                </button>
                <button
                  type="button"
                  disabled={saving || proxyFailed || !loadedProductImg}
                  onClick={() => void handleSavePreview()}
                  className="flex-1 min-w-[140px] h-10 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-300 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Download className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Preview'}
                </button>
              </div>
            </>
          )}

          {/* Switch product angle / variant image */}
          {validImages.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-600">Try another product photo:</div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {validImages.slice(0, 8).map((img, i) => (
                  <button
                    key={`${img}-${i}`}
                    type="button"
                    onClick={() => setSelectedImgIdx(i)}
                    className={`h-14 w-14 shrink-0 rounded-lg overflow-hidden border-2 bg-white cursor-pointer ${
                      i === selectedImgIdx ? 'border-[#F85606]' : 'border-[#E2E8F0] hover:border-slate-400'
                    }`}
                  >
                    <img
                      src={img}
                      alt={`${product.title} option ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="text-xs font-semibold text-[#0F172A] bg-slate-100 border border-[#E2E8F0] rounded-lg px-3 py-2 text-center">
              {statusMsg}
            </div>
          )}

          <div className="text-[10px] text-slate-500 text-center leading-relaxed pt-1">
            Visual overlay preview only — actual size, color, texture, and fit may vary. Feedback:{' '}
            <a
              href={`mailto:kajufaofficial@gmail.com?subject=${encodeURIComponent(`Wear on You Feedback: ${product.title}`)}`}
              className="underline hover:text-[#F85606]"
            >
              kajufaofficial@gmail.com
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export const TryOnProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeProduct, setActiveProduct] = useState<CatalogProduct | null>(null);

  const openTryOn = useCallback((product: CatalogProduct) => {
    setActiveProduct(product);
  }, []);

  const closeTryOn = useCallback(() => {
    setActiveProduct(null);
  }, []);

  const value = useMemo(() => ({ openTryOn, closeTryOn }), [openTryOn, closeTryOn]);

  return (
    <TryOnContext.Provider value={value}>
      {children}
      {activeProduct && <WearOnYouModal product={activeProduct} onClose={closeTryOn} />}
    </TryOnContext.Provider>
  );
};
