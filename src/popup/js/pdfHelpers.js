/**
 * PDF image compression presets, adaptive size guards, and page layout helpers.
 * Guarantees compact PDF file sizes (~10-25 MB for typical chapters in 'compact',
 * ~20-45 MB in 'balanced') and prevents PNG/WebP bloat inside jsPDF.
 */

export const VALID_PDF_QUALITIES = ['compact', 'balanced', 'original'];
export const DEFAULT_PDF_QUALITY = 'compact';

export const VALID_PDF_PAGE_SIZES = ['fit', 'a4'];
export const DEFAULT_PDF_PAGE_SIZE = 'fit';

export const MAX_CANVAS_HEIGHT = 16000;
const MAX_PDF_PAGE_MM = 4900; // PDF 1.7 coordinate limit is 14400pt (~5080mm)

export const PDF_QUALITY_PRESETS = {
  compact: {
    id: 'compact',
    quality: 0.68,
    fallbackQuality: 0.52,
    maxWidth: 1100,
    maxSpreadWidth: 1600,
    maxHeight: 14000,
    reencodeThresholdBytes: 50 * 1024,
    maxPageBytes: 240 * 1024,
  },
  balanced: {
    id: 'balanced',
    quality: 0.78,
    fallbackQuality: 0.62,
    maxWidth: 1400,
    maxSpreadWidth: 2000,
    maxHeight: 15000,
    reencodeThresholdBytes: 100 * 1024,
    maxPageBytes: 420 * 1024,
  },
  original: {
    id: 'original',
    quality: 0.85,
    fallbackQuality: 0.74,
    maxWidth: null,
    maxSpreadWidth: null,
    maxHeight: MAX_CANVAS_HEIGHT,
    reencodeThresholdBytes: 200 * 1024,
    maxPageBytes: 750 * 1024,
  },
};

export function getPdfQualityPreset(qualityId) {
  if (qualityId && Object.prototype.hasOwnProperty.call(PDF_QUALITY_PRESETS, qualityId)) {
    return PDF_QUALITY_PRESETS[qualityId];
  }
  return PDF_QUALITY_PRESETS[DEFAULT_PDF_QUALITY];
}

export function normalizePdfPageSize(pageSize) {
  return VALID_PDF_PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULT_PDF_PAGE_SIZE;
}

/**
 * Compute target canvas pixel dimensions for a PDF page image.
 * - Never upscales images smaller than the target cap.
 * - Caps width according to preset (wider cap for landscape two-page spreads).
 * - Also caps height safely below browser GPU canvas limits (MAX_CANVAS_HEIGHT)
 *   so ultra-tall long-strip webtoon slices never fail silently on canvas draw.
 *
 * @param {number} width
 * @param {number} height
 * @param {{ maxWidth?: number|null, maxSpreadWidth?: number|null, maxHeight?: number|null }} preset
 * @returns {{ width: number, height: number, resized: boolean }}
 */
export function calculatePdfTargetDimensions(width, height, preset) {
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));

  let scale = 1;

  if (preset && preset.maxWidth) {
    const isSpread = w > h * 1.15;
    const maxW = isSpread && preset.maxSpreadWidth ? preset.maxSpreadWidth : preset.maxWidth;
    if (w > maxW) {
      scale = Math.min(scale, maxW / w);
    }
  }

  const maxH = (preset && preset.maxHeight) ? preset.maxHeight : MAX_CANVAS_HEIGHT;
  if (h * scale > maxH) {
    scale = Math.min(scale, maxH / h);
  }

  if (scale >= 1) {
    return { width: w, height: h, resized: false };
  }

  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    resized: true,
  };
}

/**
 * Decide whether a PNG converted to JPEG should be embedded as JPEG instead of PNG.
 * jsPDF re-encodes PNGs with FlateDecode (often inflating optimized PNGs by 1.3x-3x),
 * whereas JPEGs are embedded verbatim via /DCTDecode with zero expansion.
 */
export function shouldPreferJpegForPng(pngBytes, jpegBytes, preset) {
  if (!jpegBytes || jpegBytes <= 0) return false;
  if (!preset || preset.id !== 'original') {
    // In compact/balanced modes, always prefer JPEG unless PNG is tiny and dramatically smaller
    if (pngBytes > 0 && pngBytes < 60 * 1024 && jpegBytes > pngBytes * 1.8) {
      return false;
    }
    return true;
  }
  // In original mode, account for jsPDF's Flate re-encoding overhead (~15%+)
  return jpegBytes <= pngBytes * 1.15;
}

/**
 * Decide whether a newly JPEG-encoded page (e.g. from WebP/AVIF/PNG) unexpectedly
 * ballooned and should try one lighter fallback pass.
 */
export function shouldRetryWithFallbackQuality(sourceBytes, encodedBytes, preset) {
  if (!preset || !preset.fallbackQuality || preset.fallbackQuality >= preset.quality) {
    return false;
  }
  if (!preset.maxPageBytes || !encodedBytes || encodedBytes <= preset.maxPageBytes) {
    return false;
  }
  if (sourceBytes > 0 && encodedBytes <= sourceBytes * 1.45) {
    return false;
  }
  return true;
}

/**
 * Compute PDF page size and image placement in millimeters.
 * - 'fit': Full-bleed page matching each image's exact aspect ratio (ideal for reading
 *   manga, landscape spreads, and long-strip webtoons with zero white borders).
 * - 'a4': Classic portrait A4 (210 x 297 mm) with centered aspect-ratio fit (for printing).
 */
export function calculatePdfPageLayout(imgWidth, imgHeight, pageSize = DEFAULT_PDF_PAGE_SIZE) {
  const w = Math.max(1, Number(imgWidth) || 1);
  const h = Math.max(1, Number(imgHeight) || 1);
  const mode = normalizePdfPageSize(pageSize);

  if (mode === 'a4') {
    const pageWidth = 210;
    const pageHeight = 297;
    const ratio = Math.min(pageWidth / w, pageHeight / h);
    const drawWidth = w * ratio;
    const drawHeight = h * ratio;
    const x = Math.round(drawWidth) < pageWidth ? (pageWidth - drawWidth) / 2 : 0;
    const y = Math.round(drawHeight) < pageHeight ? (pageHeight - drawHeight) / 2 : 0;
    return {
      pageWidth,
      pageHeight,
      orientation: 'p',
      x,
      y,
      drawWidth,
      drawHeight,
    };
  }

  // 'fit' mode: normalize width to A4 width (210mm) or landscape width (297mm) for spreads
  const isSpread = w > h * 1.15;
  let pageWidth = isSpread ? 297 : 210;
  let pageHeight = (h / w) * pageWidth;

  // Clamp within PDF 1.7 coordinate limit
  if (pageHeight > MAX_PDF_PAGE_MM) {
    const scale = MAX_PDF_PAGE_MM / pageHeight;
    pageWidth = Math.max(10, pageWidth * scale);
    pageHeight = MAX_PDF_PAGE_MM;
  }
  if (pageWidth > MAX_PDF_PAGE_MM) {
    const scale = MAX_PDF_PAGE_MM / pageWidth;
    pageWidth = MAX_PDF_PAGE_MM;
    pageHeight = Math.max(10, pageHeight * scale);
  }

  return {
    pageWidth,
    pageHeight,
    orientation: pageWidth > pageHeight ? 'l' : 'p',
    x: 0,
    y: 0,
    drawWidth: pageWidth,
    drawHeight: pageHeight,
  };
}

/**
 * Format byte count into a clean human-readable string (e.g. "12.4 MB", "640 KB").
 */
export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
