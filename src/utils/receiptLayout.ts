/** Một từ có tọa độ từ AI Vision */
export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  confidence?: number;
}

// ---------------------------------------------------------------------------
// Tái dựng dòng từ tọa độ từ (Chống lệch dòng khi ảnh chụp nghiêng)
// ---------------------------------------------------------------------------

interface PositionedLine {
  words: OcrWord[];
  text: string;
  confidence: number;
}

export function wordsToLines(words: OcrWord[]): PositionedLine[] {
  const validWords = words.filter((w) => w && w.text && w.text.trim().length > 0);
  if (validWords.length === 0) return [];

  // Sắp xếp theo tâm Y của từng từ thay vì y0 cố định
  const sorted = [...validWords].sort((a, b) => {
    const cYa = (a.bbox.y0 + a.bbox.y1) / 2;
    const cYb = (b.bbox.y0 + b.bbox.y1) / 2;
    return cYa - cYb || a.bbox.x0 - b.bbox.x0;
  });

  const clusters: { words: OcrWord[]; centerY: number; avgH: number }[] = [];

  for (const w of sorted) {
    const h = Math.max(1, w.bbox.y1 - w.bbox.y0);
    const cY = (w.bbox.y0 + w.bbox.y1) / 2;

    // Tìm dòng có tâm Y gần nhất (dung sai 65% chiều cao chữ để chịu được ảnh nghiêng)
    let bestCluster = null;
    for (const cl of clusters) {
      const tolerance = Math.max(h, cl.avgH) * 0.65;
      if (Math.abs(cY - cl.centerY) <= tolerance) {
        bestCluster = cl;
        break;
      }
    }

    if (bestCluster) {
      bestCluster.words.push(w);
      // Cập nhật tâm Y trung bình động theo các từ đã thêm vào dòng
      bestCluster.centerY =
        bestCluster.words.reduce((s, item) => s + (item.bbox.y0 + item.bbox.y1) / 2, 0) /
        bestCluster.words.length;
      bestCluster.avgH =
        bestCluster.words.reduce((s, item) => s + Math.max(1, item.bbox.y1 - item.bbox.y0), 0) /
        bestCluster.words.length;
    } else {
      clusters.push({ words: [w], centerY: cY, avgH: h });
    }
  }

  return clusters.map((cl) => {
    cl.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const totalChars = cl.words.reduce((s, w) => s + w.text.length, 0);
    const totalWidth = cl.words.reduce((s, w) => s + Math.max(1, w.bbox.x1 - w.bbox.x0), 0);
    const charW = Math.max(3, totalWidth / Math.max(1, totalChars));

    let text = '';
    let prevX1 = cl.words[0].bbox.x0;
    for (const w of cl.words) {
      const gap = w.bbox.x0 - prevX1;
      const spaces = Math.max(1, Math.round(gap / (charW * 1.4)));
      text += (text ? ' '.repeat(Math.min(spaces, 8)) : '') + w.text.trim();
      prevX1 = w.bbox.x1;
    }

    const avgConf =
      cl.words.reduce((s, w) => s + (w.confidence ?? 80), 0) / cl.words.length;

    return { words: cl.words, text, confidence: avgConf };
  });
}
