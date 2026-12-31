import { fetchApiWithFallback } from './androidBridge';

export type DetectedPaperLang = 'ta' | 'en' | 'mixed';

export type DocBlockType =
  | 'title'
  | 'heading'
  | 'paragraph'
  | 'list_item'
  | 'key_value'
  | 'table'
  | 'signature'
  | 'image';

export type DocBlockAlign = 'left' | 'center' | 'right';

export interface StructuredDocBlock {
  blockType: DocBlockType;
  align: DocBlockAlign;
  tamilText: string;
  englishText: string;
  keyTamil?: string;
  valueTamil?: string;
  keyEnglish?: string;
  valueEnglish?: string;
  tableHeadersTamil?: string[];
  tableRowsTamil?: string[][];
  tableHeadersEnglish?: string[];
  tableRowsEnglish?: string[][];
  indentLevel?: number;
  firstLineIndent?: boolean;
  firstLineBold?: boolean;
  justify?: boolean;
  bold?: boolean;
  underline?: boolean;
  borderBottom?: boolean;
  rightTamilText?: string;
  rightEnglishText?: string;
  rightAlign?: DocBlockAlign;
  noBorderBox?: boolean;
  tableNoBorder?: boolean;
  tableDisableZebra?: boolean;
  tableColWidthsPct?: number[];
  tableColAligns?: DocBlockAlign[];
  tableColBold?: boolean[];
  tableColUnderline?: boolean[];
  tableColFirstLineIndent?: boolean[];
  tableColJustify?: boolean[];
  tableColVAligns?: ('top' | 'center' | 'bottom')[];
  imageUrl?: string;
  imageWidthPx?: number;
  trailingBlankLine?: boolean;
  pageBreakBefore?: boolean;
}

export interface PaperOcrResult {
  detectedLanguage: DetectedPaperLang;
  documentTitle: string;
  extractedText: string;
  tamilText: string;
  englishText: string;
  structuredBlocks: StructuredDocBlock[];
}

const OCR_ENDPOINT_PATH = '/api/ocr';
const OCR_RAW_ENDPOINT_PATH = '/api/ocr-raw';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('கோப்பைப் படிக்க முடியவில்லை.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('கோப்பைப் படிக்க முடியவில்லை.'));
    reader.readAsDataURL(file);
  });
}

function detectOcrSourceKind(file: File): {
  kind: 'image' | 'pdf' | 'word';
  mimeType: string;
} {
  const lower = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', mimeType: 'application/pdf' };
  }
  if (
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return {
      kind: 'word',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }
  if (lower.endsWith('.doc') || mime === 'application/msword') {
    return { kind: 'word', mimeType: 'application/msword' };
  }
  if (lower.endsWith('.rtf') || mime === 'application/rtf' || mime === 'text/rtf') {
    return { kind: 'word', mimeType: 'application/rtf' };
  }
  if (lower.endsWith('.txt') || mime === 'text/plain') {
    return { kind: 'word', mimeType: 'text/plain' };
  }
  if (mime === 'application/zip' || mime === 'application/octet-stream') {
    return {
      kind: 'word',
      mimeType: 'application/octet-stream',
    };
  }
  return { kind: 'image', mimeType: mime || 'image/jpeg' };
}

async function prepareImageForOcr(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
}> {
  const maxDim = 1800;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        bitmap.close();
        return {
          imageBase64: canvas.toDataURL('image/jpeg', 0.88),
          mimeType: 'image/jpeg',
        };
      }
      bitmap.close();
    } catch {
      // Fallback to FileReader below
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('படத்தைப் படிக்க முடியவில்லை.'));
        return;
      }
      resolve({
        imageBase64: reader.result,
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.onerror = () => reject(new Error('படத்தைப் படிக்க முடியவில்லை.'));
    reader.readAsDataURL(file);
  });
}

export async function extractPaperTextFromFile(file: File): Promise<PaperOcrResult> {
  const { kind, mimeType: detectedMime } = detectOcrSourceKind(file);

  let fileBase64 = '';
  let mimeType = detectedMime;
  let useRawBinary = false;

  if (kind === 'image') {
    const prepared = await prepareImageForOcr(file);
    fileBase64 = prepared.imageBase64;
    mimeType = prepared.mimeType;
  } else {
    if (file.size > 24 * 1024 * 1024) {
      throw new Error('கோப்பு 24 MB-க்குக் குறைவாக இருக்க வேண்டும்.');
    }
    if (file.size > 10 * 1024 * 1024) {
      useRawBinary = true;
    } else {
      fileBase64 = await readFileAsDataUrl(file);
    }
  }

  let resp: Response | null = null;
  let data: {
    ok?: boolean;
    error?: string;
    detectedLanguage?: DetectedPaperLang;
    documentTitle?: string;
    extractedText?: string;
    tamilText?: string;
    englishText?: string;
    structuredBlocks?: StructuredDocBlock[];
  } = {};

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (useRawBinary) {
      const rawBuf = await file.arrayBuffer();
      resp = await fetchApiWithFallback(
        OCR_RAW_ENDPOINT_PATH,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Mime-Type': mimeType,
            'X-File-Name': encodeURIComponent(file.name || 'document.docx'),
          },
          body: rawBuf,
        },
        'ஆவணம் / படம் படிக்க'
      );
    } else {
      resp = await fetchApiWithFallback(
        OCR_ENDPOINT_PATH,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64,
            imageBase64: fileBase64,
            mimeType,
            fileName: file.name || '',
          }),
        },
        'ஆவணம் / படம் படிக்க'
      );
      if (resp.status === 413 && attempt === 1) {
        useRawBinary = true;
        continue;
      }
    }

    data = {};
    try {
      data = (await resp.json()) as typeof data;
    } catch {
      if (attempt === 1 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        continue;
      }
      throw new Error(`ஆவணப் பகுப்பாய்வு சர்வர் பிழை (${resp.status}). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.`);
    }

    if (
      attempt === 1 &&
      (resp.status === 503 || resp.status === 502 || resp.status === 504)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1400));
      continue;
    }
    break;
  }

  if (!resp || !resp.ok || !data.ok) {
    throw new Error(data.error || 'ஆவணம் அல்லது படத்தில் உள்ள எழுத்துக்களைப் படிக்க முடியவில்லை.');
  }

  const detectedLanguage: DetectedPaperLang =
    data.detectedLanguage === 'en' || data.detectedLanguage === 'mixed'
      ? data.detectedLanguage
      : 'ta';

  return {
    detectedLanguage,
    documentTitle: String(data.documentTitle || '').trim(),
    extractedText: String(data.extractedText || '').trim(),
    tamilText: String(data.tamilText || '').trim(),
    englishText: String(data.englishText || '').trim(),
    structuredBlocks: Array.isArray(data.structuredBlocks) ? data.structuredBlocks : [],
  };
}

export const extractPaperTextFromImage = extractPaperTextFromFile;
