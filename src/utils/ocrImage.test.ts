import { expect, it, vi } from 'vitest';
import { sourceToBase64 } from './ocrImage';

it('shares scaling and encoding across canvas and EXIF-aware bitmap paths, closing only owned bitmaps', async () => {
  const context = { imageSmoothingEnabled: false, imageSmoothingQuality: '', drawImage: vi.fn() };
  let encoding = 'data:image/jpeg;base64,abc';
  let contextAvailable = true;
  class Canvas {
    width = 2560;
    height = 640;
    getContext() { return contextAvailable ? context : null; }
    toDataURL(type: string, quality: number) {
      expect([type, quality]).toEqual(['image/jpeg', 0.78]);
      return encoding;
    }
  }
  const canvas = new Canvas();
  const bitmap = { width: 640, height: 2560, close: vi.fn() };
  const decode = vi.fn(async () => bitmap);
  const file = {} as File;
  vi.stubGlobal('HTMLCanvasElement', Canvas);
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  vi.stubGlobal('createImageBitmap', decode);
  try {
    expect(await sourceToBase64(canvas as unknown as HTMLCanvasElement)).toBe('abc');
    expect(context.drawImage).toHaveBeenLastCalledWith(canvas, 0, 0, 1280, 320);
    expect(decode).not.toHaveBeenCalled();
    expect(await sourceToBase64(file)).toBe('abc');
    expect(decode).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' });
    expect(context.drawImage).toHaveBeenLastCalledWith(bitmap, 0, 0, 320, 1280);
    expect(context.imageSmoothingEnabled).toBe(true);
    expect(context.imageSmoothingQuality).toBe('high');
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    contextAvailable = false;
    await expect(sourceToBase64(file)).rejects.toThrow('CANVAS_NOT_SUPPORTED');
    expect(bitmap.close).toHaveBeenCalledTimes(2);
    contextAvailable = true;
    encoding = 'data:image/png;base64,abc';
    await expect(sourceToBase64(file)).rejects.toThrow('IMAGE_ENCODING_FAILED');
    expect(bitmap.close).toHaveBeenCalledTimes(3);
  } finally { vi.unstubAllGlobals(); }
});
