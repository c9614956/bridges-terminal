export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;

export interface CompressedAvatarResult {
  blob: Blob;
  dataUrl: string;
  mimeType: string;
  ext: string;
}

export function validateImageFile(file: { type: string; size: number }): void {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('請選擇圖片檔案（支援 JPG、PNG、WebP、GIF）');
  }
  if (file.size <= 0) {
    throw new Error('圖片檔案內容為空，請重新選擇');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('圖片檔案不可超過 15MB，請選擇較小的照片');
  }
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取此圖片檔案，請改用 JPG 或 PNG 照片'));
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('圖片編碼失敗'));
      }
    };
    reader.onerror = () => reject(new Error('圖片編碼失敗'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Validates, center-crops to square, scales down to targetSize, and compresses
 * an avatar photo to WebP (with JPEG fallback).
 */
export async function compressAvatarImage(
  file: File,
  targetSize = 512,
): Promise<CompressedAvatarResult> {
  validateImageFile(file);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const cropSize = Math.min(img.naturalWidth, img.naturalHeight);
    if (cropSize <= 0) {
      throw new Error('圖片尺寸異常，無法處理');
    }

    const sx = Math.floor((img.naturalWidth - cropSize) / 2);
    const sy = Math.floor((img.naturalHeight - cropSize) / 2);
    const outSize = Math.max(1, Math.min(targetSize, cropSize));

    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援圖片壓縮畫布');
    }

    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, outSize, outSize);

    let mimeType = 'image/webp';
    let ext = 'webp';
    let blob = await canvasToBlob(canvas, mimeType, 0.85);
    if (!blob || blob.type !== 'image/webp') {
      mimeType = 'image/jpeg';
      ext = 'jpg';
      blob = await canvasToBlob(canvas, mimeType, 0.86);
    }

    if (!blob) {
      throw new Error('圖片壓縮失敗，請換一張照片重試');
    }

    const dataUrl = await blobToDataUrl(blob);
    return { blob, dataUrl, mimeType, ext };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    throw new Error('圖片尺寸異常，無法處理');
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width, height };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Validates and proportionally scales down an order attachment photo
 * (without square cropping so QR codes, documents, and info stay complete).
 */
export async function compressAttachmentImage(
  file: File,
  maxDimension = 1400,
): Promise<CompressedAvatarResult> {
  validateImageFile(file);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const { width, height } = computeScaledDimensions(
      img.naturalWidth,
      img.naturalHeight,
      maxDimension,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援圖片壓縮畫布');
    }

    ctx.drawImage(img, 0, 0, width, height);

    let mimeType = 'image/webp';
    let ext = 'webp';
    let blob = await canvasToBlob(canvas, mimeType, 0.86);
    if (!blob || blob.type !== 'image/webp') {
      mimeType = 'image/jpeg';
      ext = 'jpg';
      blob = await canvasToBlob(canvas, mimeType, 0.88);
    }

    if (!blob) {
      throw new Error('圖片壓縮失敗，請換一張照片重試');
    }

    const dataUrl = await blobToDataUrl(blob);
    return { blob, dataUrl, mimeType, ext };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
