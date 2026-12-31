import React, { useState } from 'react';
import { Copy, FileText, MessageCircle, Printer, Send, Zap } from 'lucide-react';
import {
  baminiToTamil,
  buildLegacyClipboardHtml,
  buildRowPayload,
  FontRowPayload,
  hasMixedEnglishOrQuote,
  LegacyFontTarget,
  mclMangaiToTamil,
  mclVaidhegiToTamil,
  translateBiDirectional,
} from '../utils/tamilFontEngine';
import { PaperOcrResult, StructuredDocBlock } from '../utils/paperOcrService';
import { VideoExportSegment } from '../utils/documentExport';
import { VideoTranslationResult } from '../utils/videoTranslateService';
import { ExportPrintModal } from './ExportPrintModal';
import { LegacyMixedText } from './LegacyMixedText';
import { PaperOcrCard } from './PaperOcrCard';
import { VideoTranslateCard } from './VideoTranslateCard';

type SourceFont = 'tamil' | 'english' | 'mangai' | 'vaidhegi' | 'bamini';
type TargetFont = 'mangai' | 'vaidhegi' | 'bamini' | 'tamil' | 'sakal' | 'english';

interface BulkTabProps {
  onCopyText: (text: string, message?: string, htmlContent?: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onBulkRowsConvertedAndPush: (rows: FontRowPayload[]) => Promise<void>;
}

export const BulkTab: React.FC<BulkTabProps> = ({
  onCopyText,
  onNotify,
  onBulkRowsConvertedAndPush,
}) => {
  const [sourceFont, setSourceFont] = useState<SourceFont>('tamil');
  const [targetFont, setTargetFont] = useState<TargetFont>('mangai');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [convertedRows, setConvertedRows] = useState<FontRowPayload[]>([]);
  const [isConverting, setIsConverting] = useState(false);
  const [exportModalMode, setExportModalMode] = useState<'word' | 'print' | null>(null);
  const [lastOcrBlocks, setLastOcrBlocks] = useState<StructuredDocBlock[] | undefined>(undefined);
  const [lastVideoSegments, setLastVideoSegments] = useState<VideoExportSegment[] | undefined>(undefined);

  const handleConvert = async () => {
    const rawLines = inputText.split(/\r?\n/);
    const nonEmpty = rawLines.map((l) => l.trim()).filter(Boolean);

    if (nonEmpty.length === 0) {
      onNotify('மாற்றுவதற்கு உரையை ஒட்டவும் (Paste).', 'warning');
      return;
    }

    setIsConverting(true);
    onNotify(`${nonEmpty.length} வரிகள் மாற்றப்படுகின்றன...`, 'info');

    try {
      const nextRows: FontRowPayload[] = [];
      const outputLines: string[] = [];

      for (const line of rawLines) {
        if (!line.trim()) {
          outputLines.push('');
          continue;
        }

        let tamilUnicode = line;
        let enText = '';
        if (sourceFont === 'english') {
          enText = line;
          tamilUnicode = await translateBiDirectional(line, 'en', 'ta');
          if (!tamilUnicode) tamilUnicode = line;
        } else if (sourceFont === 'mangai') {
          tamilUnicode = mclMangaiToTamil(line);
        } else if (sourceFont === 'vaidhegi') {
          tamilUnicode = mclVaidhegiToTamil(line);
        } else if (sourceFont === 'bamini') {
          tamilUnicode = baminiToTamil(line);
        }

        if (targetFont === 'english' && !enText) {
          enText = await translateBiDirectional(tamilUnicode, 'ta', 'en');
        }

        const payload = buildRowPayload(tamilUnicode, enText);
        nextRows.push(payload);

        if (targetFont === 'mangai') outputLines.push(payload.mclMangai);
        else if (targetFont === 'vaidhegi') outputLines.push(payload.mclVaidhegi);
        else if (targetFont === 'bamini') outputLines.push(payload.bamini);
        else if (targetFont === 'sakal') outputLines.push(payload.sakalBharati);
        else if (targetFont === 'english') outputLines.push(payload.english || tamilUnicode);
        else outputLines.push(payload.tamil);
      }

      setConvertedRows(nextRows);
      setOutputText(outputLines.join('\n'));
      onNotify(`${nextRows.length} வரிகள் வெற்றிகரமாக மாற்றப்பட்டன!`, 'success');
    } finally {
      setIsConverting(false);
    }
  };

  const handleClear = () => {
    setInputText('');
    setOutputText('');
    setConvertedRows([]);
    setLastOcrBlocks(undefined);
    setLastVideoSegments(undefined);
  };

  const handlePushToSheet = async () => {
    if (convertedRows.length === 0) {
      onNotify('முதலில் "அனைத்து வரிகளையும் மாற்று" என்பதைத் தட்டவும்.', 'warning');
      return;
    }
    await onBulkRowsConvertedAndPush(convertedRows);
  };

  const handleBulkPaperOcr = (result: PaperOcrResult) => {
    const isEn = result.detectedLanguage === 'en';
    const text = isEn
      ? result.extractedText || result.englishText
      : result.extractedText || result.tamilText;
    setSourceFont(isEn ? 'english' : 'tamil');
    setInputText(text);
    setOutputText('');
    setConvertedRows([]);
    setLastOcrBlocks(result.structuredBlocks?.length ? result.structuredBlocks : undefined);
    setLastVideoSegments(undefined);
    onNotify(
      isEn
        ? 'பேப்பரில் உள்ள ஆங்கில வரிகள் ஏற்றப்பட்டன! கீழே உள்ள Convert பொத்தானை அழுத்தவும்.'
        : 'பேப்பரில் உள்ள தமிழ் வரிகள் ஏற்றப்பட்டன! கீழே உள்ள Convert பொத்தானை அழுத்தவும்.',
      'success'
    );
  };

  const handleBulkVideoResult = (res: VideoTranslationResult) => {
    const rows = res.segments.map((s) => s.rowPayload);
    setSourceFont('tamil');
    setInputText(res.plainTamil || res.combinedTamil);
    const pickCol = (r: FontRowPayload) => {
      if (targetFont === 'vaidhegi') return r.mclVaidhegi;
      if (targetFont === 'bamini') return r.bamini;
      if (targetFont === 'sakal') return r.sakalBharati;
      if (targetFont === 'english') return r.english || r.tamil;
      if (targetFont === 'tamil') return r.tamil;
      return r.mclMangai;
    };
    setOutputText(rows.map(pickCol).join('\n'));
    setConvertedRows(rows);
    setLastVideoSegments(res.segments);
    setLastOcrBlocks(undefined);
    const isAudio = res.mediaKind === 'audio';
    onNotify(
      isAudio
        ? `${res.segments.length} ஆடியோ வாக்கியங்கள் வார்த்தைகளாக மாற்றப்பட்டு அனைத்து Font-களிலும் தயாராயின!`
        : `${res.segments.length} வீடியோ வாக்கியங்கள் மொழிபெயர்க்கப்பட்டு அனைத்து Font-களிலும் தயாராயின!`,
      'success'
    );
  };

  const waHref = outputText.trim()
    ? `https://wa.me/?text=${encodeURIComponent(outputText.trim())}`
    : undefined;

  return (
    <section className="space-y-4">
      <div className="space-y-3">
        <PaperOcrCard
          compact
          onResult={handleBulkPaperOcr}
          onOpenStructuredExport={(ocrRes) => {
            setLastOcrBlocks(ocrRes.structuredBlocks?.length ? ocrRes.structuredBlocks : undefined);
            setLastVideoSegments(undefined);
            setExportModalMode('word');
          }}
          onNotify={onNotify}
        />
        <VideoTranslateCard
          compact
          onResult={handleBulkVideoResult}
          onCopyText={onCopyText}
          onPushVideoToDoc={(rows) => void onBulkRowsConvertedAndPush(rows)}
          onOpenVideoExportModal={(vidRes) => {
            setLastVideoSegments(vidRes.segments);
            setLastOcrBlocks(undefined);
            setExportModalMode('word');
          }}
          onNotify={onNotify}
        />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            மொத்த பத்தி / பல வரிகள் மாற்றி (Bulk Converter)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            உள்ளீட்டு Font மற்றும் வெளியீட்டு Font-ஐத் தேர்ந்தெடுத்து முழுப் பத்தியையும் ஒரே நேரத்தில் மாற்றலாம்.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="bulkSourceFont" className="block text-xs font-semibold text-slate-700 mb-1.5">
              உள்ளீடு (Source Font)
            </label>
            <select
              id="bulkSourceFont"
              value={sourceFont}
              onChange={(e) => setSourceFont(e.target.value as SourceFont)}
              className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="tamil">தமிழ் Unicode</option>
              <option value="english">English</option>
              <option value="mangai">MCL Mangai</option>
              <option value="vaidhegi">MCL Vaidehi</option>
              <option value="bamini">Bamini</option>
            </select>
          </div>

          <div>
            <label htmlFor="bulkTargetFont" className="block text-xs font-semibold text-slate-700 mb-1.5">
              வெளியீடு (Target Font)
            </label>
            <select
              id="bulkTargetFont"
              value={targetFont}
              onChange={(e) => setTargetFont(e.target.value as TargetFont)}
              className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="mangai">MCL Mangai</option>
              <option value="vaidhegi">MCL Vaidehi</option>
              <option value="bamini">Bamini</option>
              <option value="tamil">தமிழ் Unicode</option>
              <option value="sakal">Sakal Bharati</option>
              <option value="english">English Translation</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="bulkInputTextarea" className="text-xs font-semibold text-slate-700">
              உள்ளீட்டு உரை / மனு (Paste Paragraph)
            </label>
            <button
              type="button"
              onClick={handleClear}
              className="tap-target px-2.5 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
            >
              காலி செய்
            </button>
          </div>
          <textarea
            id="bulkInputTextarea"
            rows={5}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="முழுப் பத்தி அல்லது பல வரிகளை இங்கே ஒட்டவும் (Paste)..."
            className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-indigo-500 p-3 text-sm text-slate-900 outline-none resize-y select-text"
          />
        </div>

        <button
          type="button"
          disabled={isConverting}
          onClick={handleConvert}
          className="tap-target w-full rounded-2xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
        >
          <Zap className="w-4 h-4" />
          <span>{isConverting ? 'மாற்றப்படுகிறது...' : 'அனைத்து வரிகளையும் மாற்று (Convert All)'}</span>
        </button>

        {outputText && (
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-800">
                மாற்றப்பட்ட வெளியீடு ({convertedRows.length} வரிகள்)
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const lt: LegacyFontTarget | null =
                      targetFont === 'mangai'
                        ? 'mclMangai'
                        : targetFont === 'vaidhegi'
                          ? 'mclVaidhegi'
                          : targetFont === 'bamini'
                            ? 'bamini'
                            : null;
                    const tamilJoined = convertedRows.map((r) => r.tamil).join('\n');
                    const html = lt && tamilJoined ? buildLegacyClipboardHtml(tamilJoined, lt) : undefined;
                    onCopyText(outputText, 'மொத்த வெளியீடு நகலெடுக்கப்பட்டது!', html);
                  }}
                  className="tap-target px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>நகல்</span>
                </button>
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tap-target px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
            </div>

            <textarea
              rows={5}
              readOnly
              value={outputText}
              className="print:hidden w-full rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 text-sm text-slate-900 outline-none resize-y select-text"
            />

            {(targetFont === 'mangai' || targetFont === 'vaidhegi' || targetFont === 'bamini') &&
              hasMixedEnglishOrQuote(convertedRows.map((r) => r.tamil).join('\n')) && (
                <div className="print:hidden rounded-xl border border-emerald-200 bg-white p-3 text-sm text-slate-900 whitespace-pre-wrap break-words">
                  <span className="block text-[10px] font-bold text-slate-500 mb-1">
                    ஆங்கிலம் &amp; &quot; பாதுகாக்கப்பட்ட நேரடி வடிவம்
                  </span>
                  <LegacyMixedText
                    unicodeTamil={convertedRows.map((r) => r.tamil).join('\n')}
                    target={
                      targetFont === 'mangai'
                        ? 'mclMangai'
                        : targetFont === 'vaidhegi'
                          ? 'mclVaidhegi'
                          : 'bamini'
                    }
                    className={
                      targetFont === 'mangai'
                        ? 'font-mcl-mangai'
                        : targetFont === 'vaidhegi'
                          ? 'font-mcl-vaidhegi'
                          : 'font-bamini'
                    }
                  />
                </div>
              )}

            <div className="hidden print:block rounded-xl border border-slate-300 p-3 text-sm text-slate-900 whitespace-pre-wrap break-words">
              {targetFont === 'mangai' || targetFont === 'vaidhegi' || targetFont === 'bamini' ? (
                <LegacyMixedText
                  unicodeTamil={convertedRows.map((r) => r.tamil).join('\n')}
                  target={
                    targetFont === 'mangai'
                      ? 'mclMangai'
                      : targetFont === 'vaidhegi'
                        ? 'mclVaidhegi'
                        : 'bamini'
                  }
                  className={
                    targetFont === 'mangai'
                      ? 'font-mcl-mangai'
                      : targetFont === 'vaidhegi'
                        ? 'font-mcl-vaidhegi'
                        : 'font-bamini'
                  }
                />
              ) : (
                outputText
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 no-print">
              <button
                type="button"
                onClick={handlePushToSheet}
                className="tap-target w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Google Doc அனுப்பு</span>
              </button>
              <button
                type="button"
                onClick={() => setExportModalMode('word')}
                className="tap-target w-full rounded-2xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>Word சேமி (.docx)</span>
              </button>
              <button
                type="button"
                onClick={() => setExportModalMode('print')}
                className="tap-target w-full rounded-2xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>பிரிண்ட் / PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <ExportPrintModal
        isOpen={exportModalMode !== null}
        initialMode={exportModalMode ?? 'word'}
        title="சஷ்டிக் font — மொத்தப் பத்தி வெளியீடு"
        filenameBase="Sashtik-Font-Bulk"
        rows={convertedRows}
        structuredBlocks={lastOcrBlocks}
        videoSegments={lastVideoSegments}
        onClose={() => setExportModalMode(null)}
        onNotify={onNotify}
      />
    </section>
  );
};
