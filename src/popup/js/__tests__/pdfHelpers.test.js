import {
  PDF_QUALITY_PRESETS,
  VALID_PDF_QUALITIES,
  DEFAULT_PDF_QUALITY,
  VALID_PDF_PAGE_SIZES,
  DEFAULT_PDF_PAGE_SIZE,
  MAX_CANVAS_HEIGHT,
  getPdfQualityPreset,
  normalizePdfPageSize,
  calculatePdfTargetDimensions,
  calculatePdfPageLayout,
  shouldPreferJpegForPng,
  shouldRetryWithFallbackQuality,
  formatFileSize,
} from '../pdfHelpers';

describe('pdfHelpers', () => {
  it('defaults to compact quality preset and validates presets', () => {
    expect(DEFAULT_PDF_QUALITY).toBe('compact');
    expect(VALID_PDF_QUALITIES).toEqual(['compact', 'balanced', 'original']);
    expect(getPdfQualityPreset(undefined)).toEqual(PDF_QUALITY_PRESETS.compact);
    expect(getPdfQualityPreset('invalid')).toEqual(PDF_QUALITY_PRESETS.compact);
    expect(getPdfQualityPreset('balanced').quality).toBe(0.78);
    expect(getPdfQualityPreset('original').maxWidth).toBeNull();
  });

  it('downscales oversized portrait comic pages to maxWidth while preserving aspect ratio', () => {
    const preset = getPdfQualityPreset('compact');
    const result = calculatePdfTargetDimensions(2200, 3300, preset);
    expect(result).toEqual({ width: 1100, height: 1650, resized: true });
  });

  it('never upscales pages already within maxWidth (e.g. 800px webtoon slices)', () => {
    const preset = getPdfQualityPreset('compact');
    const result = calculatePdfTargetDimensions(800, 4800, preset);
    expect(result).toEqual({ width: 800, height: 4800, resized: false });
  });

  it('caps ultra-tall webtoon slices safely below canvas height limit', () => {
    const preset = getPdfQualityPreset('compact');
    const result = calculatePdfTargetDimensions(800, 28000, preset);
    expect(result.height).toBe(preset.maxHeight);
    expect(result.width).toBe(400);
    expect(result.resized).toBe(true);

    const orig = getPdfQualityPreset('original');
    const origResult = calculatePdfTargetDimensions(1000, 32000, orig);
    expect(origResult.height).toBe(MAX_CANVAS_HEIGHT);
    expect(origResult.width).toBe(500);
    expect(origResult.resized).toBe(true);
  });

  it('gives landscape two-page spreads a wider maxSpreadWidth cap', () => {
    const preset = getPdfQualityPreset('compact');
    const result = calculatePdfTargetDimensions(3200, 2000, preset);
    expect(result).toEqual({ width: 1600, height: 1000, resized: true });
  });

  it('does not resize normal-height pages in original preset', () => {
    const preset = getPdfQualityPreset('original');
    const result = calculatePdfTargetDimensions(2400, 3600, preset);
    expect(result).toEqual({ width: 2400, height: 3600, resized: false });
  });

  it('prefers JPEG for PNGs in compact/balanced to prevent jsPDF Flate bloat', () => {
    const compact = getPdfQualityPreset('compact');
    const balanced = getPdfQualityPreset('balanced');
    const original = getPdfQualityPreset('original');

    // Even when JPEG is slightly larger than an optimized PNG on disk, jsPDF inflates PNGs
    expect(shouldPreferJpegForPng(150 * 1024, 170 * 1024, compact)).toBe(true);
    expect(shouldPreferJpegForPng(150 * 1024, 170 * 1024, balanced)).toBe(true);
    // Tiny icon PNG that explodes as JPEG stays PNG
    expect(shouldPreferJpegForPng(20 * 1024, 45 * 1024, compact)).toBe(false);
    // Original keeps PNG only when PNG is noticeably smaller than JPEG even with Flate overhead
    expect(shouldPreferJpegForPng(200 * 1024, 220 * 1024, original)).toBe(true);
    expect(shouldPreferJpegForPng(200 * 1024, 300 * 1024, original)).toBe(false);
  });

  it('triggers adaptive fallback pass when a converted page balloons past budget', () => {
    const compact = getPdfQualityPreset('compact');
    expect(shouldRetryWithFallbackQuality(150 * 1024, 320 * 1024, compact)).toBe(true);
    // Does not trigger if within per-page budget
    expect(shouldRetryWithFallbackQuality(100 * 1024, 200 * 1024, compact)).toBe(false);
    // Does not trigger if smaller than or close to original source bytes
    expect(shouldRetryWithFallbackQuality(300 * 1024, 310 * 1024, compact)).toBe(false);
  });

  it('computes full-bleed fit and classic A4 PDF page layouts', () => {
    expect(VALID_PDF_PAGE_SIZES).toEqual(['fit', 'a4']);
    expect(DEFAULT_PDF_PAGE_SIZE).toBe('fit');
    expect(normalizePdfPageSize('invalid')).toBe('fit');

    const portraitFit = calculatePdfPageLayout(1000, 1500, 'fit');
    expect(portraitFit).toEqual({
      pageWidth: 210,
      pageHeight: 315,
      orientation: 'p',
      x: 0,
      y: 0,
      drawWidth: 210,
      drawHeight: 315,
    });

    const spreadFit = calculatePdfPageLayout(2400, 1600, 'fit');
    expect(spreadFit.orientation).toBe('l');
    expect(spreadFit.pageWidth).toBe(297);
    expect(spreadFit.pageHeight).toBeCloseTo(198, 2);

    // Extreme tall webtoon clamped below PDF 1.7 coordinate limit (5080mm)
    const megaTall = calculatePdfPageLayout(800, 30000, 'fit');
    expect(megaTall.pageHeight).toBeLessThanOrEqual(4900);
    expect(megaTall.pageWidth).toBeGreaterThan(10);

    const a4 = calculatePdfPageLayout(1000, 1000, 'a4');
    expect(a4.pageWidth).toBe(210);
    expect(a4.pageHeight).toBe(297);
    expect(a4.orientation).toBe('p');
    expect(a4.drawWidth).toBe(210);
    expect(a4.drawHeight).toBe(210);
    expect(a4.y).toBeCloseTo(43.5, 2);
  });

  it('formats byte sizes cleanly for UI completion feedback', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(150 * 1024)).toBe('150 KB');
    expect(formatFileSize(14.25 * 1024 * 1024)).toBe('14.3 MB');
  });
});
