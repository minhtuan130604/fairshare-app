import { RECEIPT_LANGUAGES, type ReceiptLang, type ReceiptLangId } from './ocrLanguages';
import type { OcrWord, ScannedItem } from './receiptParser';
import type { BillCategory } from '../types/bill';
import { CATEGORY_OPTIONS } from '../components/bill/categoryCatalog';
import supabase from '../lib/supabase';
import { requestReceipt } from './ocrClient';
import type { ReceiptChargeInfo } from '../../supabase/functions/ocr-receipt/receiptValidation';


export type OcrProvider = 'groq';

export interface RecognizeResult {
  text: string;
  words: OcrWord[];
  confidence: number;
  items?: ScannedItem[];
  detectedTotal?: number | null;
  vatRate?: number | null;
  serviceRate?: number | null;
  receiptCharges?: ReceiptChargeInfo;
  title?: string;
  category?: BillCategory;
  language?: ReceiptLangId;
  provider?: OcrProvider;
}

const MAX_AI_IMAGE_WIDTH = 1280;
const MAX_AI_IMAGE_HEIGHT = 1280;
const JPEG_QUALITY = 0.78;

// ---------------------------------------------------------------------------
// 1. Chuẩn hóa ảnh để gửi lên Groq Vision
// ---------------------------------------------------------------------------

async function sourceToBase64(
  source: File | HTMLCanvasElement,
  maxWidth = MAX_AI_IMAGE_WIDTH,
  maxHeight = MAX_AI_IMAGE_HEIGHT,
): Promise<string> {
  let canvas: HTMLCanvasElement;

  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('CANVAS_NOT_SUPPORTED');
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  } else {
    // `from-image` makes createImageBitmap apply the camera photo's EXIF
    // orientation before it is drawn, preventing sideways/upside-down OCR.
    const bitmap = await createImageBitmap(source as File, {
      imageOrientation: 'from-image',
    });
    try {
      const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));

      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('CANVAS_NOT_SUPPORTED');
      }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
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


// ---------------------------------------------------------------------------
// 2. Groq Vision: bóc tách món ăn, nhận diện Category và Tiêu đề
// ---------------------------------------------------------------------------
async function callGroqVision(
  source: File | HTMLCanvasElement,
  onProgress: (label: string, progress: number) => void,
): Promise<{ result: RecognizeResult; lang: ReceiptLang }> {
  onProgress('Đang nén ảnh hóa đơn...', 0.15);
  const base64 = await sourceToBase64(source);
  onProgress('Đang gửi ảnh để phân tích...', 0.35);

  if (!supabase) throw new Error('SUPABASE_NOT_CONFIGURED');
  const client = supabase;
  const data = await requestReceipt(base64, (body, signal) =>
    client.functions.invoke('ocr-receipt', { body, signal }),
  );

  onProgress('Đang phân tích dữ liệu hóa đơn...', 0.75);
  const detectedLangId = data.language;
  const matchedLang = RECEIPT_LANGUAGES[detectedLangId];
  const scannedItems: ScannedItem[] = data.items.map(item => ({ ...item, confidence: 0 }));
  const syntheticLines = data.items.map(item => `${item.name}   ${item.quantity} x ${item.price}`);
  const { detectedTotal, vatRate, serviceRate } = data;
  if (detectedTotal !== null) {
    const totalKeyword = matchedLang.totalWords[0] ?? 'TOTAL';
    syntheticLines.push(`${totalKeyword.toUpperCase()}   ${detectedTotal}`);
  }
  const detectedCategory: BillCategory = CATEGORY_OPTIONS.some(option => option.key === data.category)
    ? data.category as BillCategory : 'dining';
  const detectedTitle = data.title;

  onProgress('Hoàn tất!', 1);
  return {
    result: {
      text: syntheticLines.join('\n'),
      words: [],
      confidence: 0,
      items: scannedItems,
      detectedTotal,
      vatRate,
      serviceRate,
      receiptCharges: {
        vatMode: data.vatMode, vatRates: data.vatRates,
        serviceMode: data.serviceMode, reportedServiceRate: data.reportedServiceRate,
        roundingAdjustment: data.roundingAdjustment, discountAmount: data.discountAmount,
      },
      title: detectedTitle,
      category: detectedCategory,
      language: detectedLangId,
      provider: 'groq',
    },
    lang: matchedLang,
  };
}

// ---------------------------------------------------------------------------
// 3. AI Vision receipt recognition
// ---------------------------------------------------------------------------

export async function recognizeReceipt(file: File, langs: ReceiptLang[], onProgress: (label: string, progress: number) => void, score?: (result: RecognizeResult, lang: ReceiptLang) => number): Promise<{ result: RecognizeResult; lang: ReceiptLang }> {
  const scanLangs = langs.length > 0 ? langs : [RECEIPT_LANGUAGES.vi];
  const result = await callGroqVision(file, onProgress);
  let bestLang = scanLangs[0];
  if (score && scanLangs.length > 1) { let bestScore = Number.NEGATIVE_INFINITY; for (const language of scanLangs) { const candidateScore = score(result.result, language); if (candidateScore > bestScore) { bestScore = candidateScore; bestLang = language; } } }
  return { result: result.result, lang: bestLang };
}
