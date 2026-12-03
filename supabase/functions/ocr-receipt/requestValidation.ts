export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_BASE64_LENGTH = 2_000_000;
export const MAX_IMAGE_DIMENSION = 1280;
export const MAX_PROVIDER_BODY_BYTES = 512 * 1024;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BodyLimitError extends Error {}

// Content-Length is only an early rejection hint. Bound actual bytes as well.
export async function readBoundedJson(message: Request | Response, limit: number, signal?: AbortSignal): Promise<unknown> {
  const contentLength = message.headers.get('content-length');
  if (contentLength !== null && Number(contentLength) > limit) {
    void message.body?.cancel().catch(() => undefined);
    throw new BodyLimitError('BODY_LIMIT');
  }
  if (!message.body) throw new Error('EMPTY_BODY');
  const reader = message.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', abort, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new BodyLimitError('BODY_LIMIT');
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text) as unknown;
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}

// Header/marker validation of the JPEG produced by browser canvas. This is
// deliberately not a full JPEG decoder or a malware scanner.
export function validJpegBase64(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 24 || value.length > MAX_BASE64_LENGTH ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  let bytes: string;
  try { bytes = atob(value); } catch { return false; }
  if (btoa(bytes) !== value) return false;
  const b = (i: number) => bytes.charCodeAt(i);
  const u16 = (i: number) => (b(i) << 8) | b(i + 1);
  if (b(0) !== 0xff || b(1) !== 0xd8 || b(bytes.length - 2) !== 0xff || b(bytes.length - 1) !== 0xd9) return false;
  let offset = 2;
  let frame = false;
  while (offset < bytes.length - 2) {
    if (b(offset++) !== 0xff) return false;
    while (b(offset) === 0xff) offset++;
    const marker = b(offset++);
    if (offset + 2 > bytes.length - 2) return false;
    const length = u16(offset);
    if (length < 2 || offset + length > bytes.length - 2) return false;
    // Browser JPEGs use baseline or progressive DCT.
    if (marker === 0xc0 || marker === 0xc2) {
      if (frame || length < 11 || b(offset + 2) !== 8) return false;
      const height = u16(offset + 3);
      const width = u16(offset + 5);
      const components = b(offset + 7);
      if (width < 1 || height < 1 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION ||
          (components !== 1 && components !== 3) || length !== 8 + 3 * components) return false;
      frame = true;
    } else if (marker === 0xda) {
      // Require a frame, a valid scan header and nonempty entropy data.
      const components = b(offset + 2);
      return frame && components >= 1 && components <= 3 && length === 6 + 2 * components &&
        offset + length < bytes.length - 2;
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xdd && marker !== 0xfe &&
               !(marker >= 0xe0 && marker <= 0xef)) {
      return false;
    }
    offset += length;
  }
  return false;
}
