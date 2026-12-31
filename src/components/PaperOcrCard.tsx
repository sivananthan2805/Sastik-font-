import React, { useEffect, useRef, useState } from 'react';
import { Camera, FileText, FileUp, ImagePlus, Loader2, ScanText, X } from 'lucide-react';
import { ALL_EXPORT_FIELDS, exportStructuredLayoutToWordDocx } from '../utils/documentExport';
import { extractPaperTextFromFile, PaperOcrResult } from '../utils/paperOcrService';

interface PaperOcrCardProps {
  onResult: (result: PaperOcrResult) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onOpenStructuredExport?: (result: PaperOcrResult) => void;
  compact?: boolean;
}

export const PaperOcrCard: React.FC<PaperOcrCardProps> = ({
  onResult,
  onNotify,
  onOpenStructuredExport,
  compact = false,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [uploadedInfo, setUploadedInfo] = useState<{
    name: string;
    kind: 'image' | 'word' | 'pdf';
    thumbUrl?: string;
  } | null>(null);
  const [lastResult, setLastResult] = useState<PaperOcrResult | null>(null);

  useEffect(() => {
    return () => {
      if (uploadedInfo?.thumbUrl) {
        URL.revokeObjectURL(uploadedInfo.thumbUrl);
      }
    };
  }, [uploadedInfo]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = (file.name || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const isPdf = mime === 'application/pdf' || lower.endsWith('.pdf');
    const isWord =
      lower.endsWith('.docx') ||
      lower.endsWith('.doc') ||
      lower.endsWith('.rtf') ||
      lower.endsWith('.txt') ||
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mime === 'application/msword' ||
      mime === 'application/rtf' ||
      mime === 'text/rtf' ||
      mime === 'text/plain' ||
      mime === 'application/zip' ||
      mime === 'application/octet-stream';
    const isImageExt = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(lower);
    const isImage = mime.startsWith('image/') || isImageExt;

    if (!isImage && !isPdf && !isWord) {
      onNotify(
        'தயவுசெய்து Word (.docx), PDF அல்லது புகைப்படக் கோப்பை (JPG / PNG) தேர்ந்தெடுக்கவும்.',
        'warning'
      );
      return;
    }

    if (uploadedInfo?.thumbUrl) {
      URL.revokeObjectURL(uploadedInfo.thumbUrl);
    }
    const kind: 'image' | 'word' | 'pdf' = isPdf ? 'pdf' : isWord && !isImage ? 'word' : 'image';
    const nextThumb = kind === 'image' ? URL.createObjectURL(file) : undefined;
    setUploadedInfo({ name: file.name, kind, thumbUrl: nextThumb });
    setLastResult(null);
    setIsScanning(true);
    onNotify(
      kind === 'word'
        ? 'Word (.docx) கோப்பில் உள்ள விவரங்கள் படிக்கப்படுகின்றன...'
        : kind === 'pdf'
          ? 'PDF கோப்பில் உள்ள விவரங்கள் படிக்கப்படுகின்றன...'
          : 'பேப்பர் வடிவமைப்பு & தமிழ்/ஆங்கில எழுத்துக்கள் படிக்கப்படுகின்றன...',
      'info'
    );

    try {
      const result = await extractPaperTextFromFile(file);
      setLastResult(result);
      onResult(result);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'கோப்பில் உள்ள எழுத்துக்களைப் படிக்க முடியவில்லை.';
      onNotify(msg, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleDirectWordExport = () => {
    if (!lastResult) return;
    const blocks =
      lastResult.structuredBlocks.length > 0
        ? lastResult.structuredBlocks
        : [
            {
              blockType: 'paragraph' as const,
              align: 'left' as const,
              tamilText: lastResult.tamilText || lastResult.extractedText,
              englishText: lastResult.englishText || lastResult.extractedText,
            },
          ];
    const title = lastResult.documentTitle || 'சஷ்டிக் font — பேப்பர் ஆவணம் (அதே வடிவம்)';
    exportStructuredLayoutToWordDocx(
      blocks,
      'Sashtik-Paper-Layout-AllFonts.docx',
      ALL_EXPORT_FIELDS,
      title
    );
    onNotify('அதே வடிவில் அனைத்து Font-களுடனும் Word (.docx) சேமிக்கப்பட்டது!', 'success');
  };

  const langBadgeText =
    lastResult?.detectedLanguage === 'en'
      ? 'கண்டறியப்பட்ட மொழி: English'
      : lastResult?.detectedLanguage === 'mixed'
        ? 'கண்டறியப்பட்ட மொழி: தமிழ் & English'
        : lastResult?.detectedLanguage === 'ta'
          ? 'கண்டறியப்பட்ட மொழி: தமிழ்'
          : '';

  return (
    <div
      className={`rounded-2xl border border-indigo-200 bg-indigo-50/50 no-print ${
        compact ? 'p-3.5' : 'p-4'
      } space-y-2.5`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-700 text-white flex items-center justify-center shrink-0">
            {isScanning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ScanText className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-indigo-950">
              பேப்பர் படம் / Word (.docx) → அதே வடிவில் அனைத்து Font
            </h3>
            <p className="text-[11px] text-indigo-800 leading-snug">
              பேப்பரைப் படம் எடுத்தால் அல்லது .docx / PDF பதிவேற்றினால் அதில் உள்ள விவரங்கள் அதே வடிவில் அனைத்து Font-களிலும் மாறும்.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFile(e)}
            className="hidden"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFile(e)}
            className="hidden"
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".docx,.doc,.pdf,.rtf,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/pdf"
            onChange={(e) => void handleFile(e)}
            className="hidden"
          />

          <button
            type="button"
            disabled={isScanning}
            onClick={() => cameraInputRef.current?.click()}
            className="tap-target px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>{isScanning ? 'படிக்கிறது...' : 'கேமரா படம்'}</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => galleryInputRef.current?.click()}
            className="tap-target px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 text-indigo-900 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4 shrink-0" />
            <span>கேலரி</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => docInputRef.current?.click()}
            className="tap-target px-3.5 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileUp className="w-4 h-4 shrink-0" />
            <span>Word (.docx) / PDF</span>
          </button>
        </div>
      </div>

      {uploadedInfo && (
        <div className="rounded-xl bg-white border border-indigo-100 px-3 py-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {uploadedInfo.thumbUrl ? (
                <img
                  src={uploadedInfo.thumbUrl}
                  alt="Scanned paper preview"
                  className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-sky-100 text-sky-800 border border-sky-200 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 text-xs">
                {isScanning ? (
                  <span className="font-semibold text-indigo-700 block truncate">
                    {uploadedInfo.kind === 'word'
                      ? `${uploadedInfo.name} — விவரங்கள் படிக்கப்படுகின்றன...`
                      : uploadedInfo.kind === 'pdf'
                        ? `${uploadedInfo.name} — விவரங்கள் படிக்கப்படுகின்றன...`
                        : 'பேப்பர் வடிவமைப்பு & எழுத்துக்கள் படிக்கப்படுகின்றன...'}
                  </span>
                ) : lastResult ? (
                  <div className="space-y-0.5">
                    <span className="font-bold text-emerald-700 block">
                      {langBadgeText} ✓ {uploadedInfo.kind !== 'image' ? `· ${uploadedInfo.name}` : ''}
                    </span>
                    <span className="text-[11px] text-slate-600 block tabular-nums">
                      அடையாளம் காணப்பட்ட வடிவப் பகுதிகள்: {lastResult.structuredBlocks.length || 1} · அனைத்து Font-களுக்கும் மாற்றப்பட்டது
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-600 truncate block">{uploadedInfo.name}</span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (uploadedInfo.thumbUrl) URL.revokeObjectURL(uploadedInfo.thumbUrl);
                setUploadedInfo(null);
                setLastResult(null);
              }}
              aria-label="கோப்பு நீக்கு"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!isScanning && lastResult && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleDirectWordExport}
                className="tap-target px-3.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>அதே வடிவில் Word (.docx) — அனைத்து Font</span>
              </button>

              {onOpenStructuredExport && (
                <button
                  type="button"
                  onClick={() => onOpenStructuredExport(lastResult)}
                  className="tap-target px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Font தேர்வு &amp; PDF முன்னோட்டம்
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
