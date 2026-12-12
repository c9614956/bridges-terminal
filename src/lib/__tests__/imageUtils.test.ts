import { describe, expect, it } from 'vitest';
import {
  computeScaledDimensions,
  MAX_RAW_IMAGE_BYTES,
  validateImageFile,
} from '../imageUtils';

describe('validateImageFile', () => {
  it('accepts valid image MIME types within size limit', () => {
    expect(() =>
      validateImageFile({ type: 'image/jpeg', size: 1024 * 500 }),
    ).not.toThrow();
    expect(() =>
      validateImageFile({ type: 'image/png', size: 2 * 1024 * 1024 }),
    ).not.toThrow();
    expect(() =>
      validateImageFile({ type: 'image/webp', size: MAX_RAW_IMAGE_BYTES }),
    ).not.toThrow();
  });

  it('rejects non-image MIME types and empty files', () => {
    expect(() =>
      validateImageFile({ type: 'application/pdf', size: 1024 }),
    ).toThrow(/圖片/);
    expect(() =>
      validateImageFile({ type: 'text/plain', size: 512 }),
    ).toThrow(/圖片/);
    expect(() => validateImageFile({ type: '', size: 512 })).toThrow(/圖片/);
    expect(() =>
      validateImageFile({ type: 'image/jpeg', size: 0 }),
    ).toThrow(/為空/);
  });

  it('rejects oversized image files above 15MB', () => {
    expect(() =>
      validateImageFile({ type: 'image/jpeg', size: MAX_RAW_IMAGE_BYTES + 1 }),
    ).toThrow(/15MB/);
  });
});

describe('computeScaledDimensions', () => {
  it('keeps dimensions unchanged when within maxDimension', () => {
    expect(computeScaledDimensions(800, 600, 1400)).toEqual({ width: 800, height: 600 });
    expect(computeScaledDimensions(1400, 1400, 1400)).toEqual({ width: 1400, height: 1400 });
  });

  it('scales landscape, portrait, and square images proportionally without cropping', () => {
    expect(computeScaledDimensions(2800, 1400, 1400)).toEqual({ width: 1400, height: 700 });
    expect(computeScaledDimensions(1400, 2800, 1400)).toEqual({ width: 700, height: 1400 });
    expect(computeScaledDimensions(2000, 2000, 1000)).toEqual({ width: 1000, height: 1000 });
  });
});
