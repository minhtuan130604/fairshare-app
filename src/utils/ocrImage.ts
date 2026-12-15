const MAX_AI_IMAGE_WIDTH = 1280;
const MAX_AI_IMAGE_HEIGHT = 1280;
const JPEG_QUALITY = 0.78;

// ---------------------------------------------------------------------------
// 1. Chuẩn hóa ảnh để gửi lên Groq Vision
// ---------------------------------------------------------------------------

function drawScaledImage(source: HTMLCanvasElement | ImageBitmap, maxWidth: number, maxHeight: number): HTMLCanvasElement {
  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('CANVAS_NOT_SUPPORTED');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function sourceToBase64(
  source: File | HTMLCanvasElement,
  maxWidth = MAX_AI_IMAGE_WIDTH,
  maxHeight = MAX_AI_IMAGE_HEIGHT,
): Promise<string> {
  let canvas: HTMLCanvasElement;
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    canvas = drawScaledImage(source, maxWidth, maxHeight);
  } else {
    // Apply the camera photo's EXIF orientation before drawing.
    const bitmap = await createImageBitmap(source as File, { imageOrientation: 'from-image' });
    try {
      canvas = drawScaledImage(bitmap, maxWidth, maxHeight);
    } finally {
      bitmap.close();
    }
  }

  // Keep the existing API contract: the Edge Function receives the payload
  // portion of this valid JPEG Data URL, not the `data:image/jpeg,` prefix.
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
    throw new Error('IMAGE_ENCODING_FAILED');
  }
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  if (!base64) throw new Error('IMAGE_ENCODING_FAILED');
  return base64;
}
