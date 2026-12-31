import React from 'react';
import {
  Copy,
  FileText,
  Languages,
  MessageCircle,
  Printer,
  Save,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  buildLegacyClipboardHtml,
  FontColumnKey,
  FontRowPayload,
  hasMixedEnglishOrQuote,
  LegacyFontTarget,
} from '../utils/tamilFontEngine';
import { PaperOcrResult } from '../utils/paperOcrService';
import { VideoTranslationResult } from '../utils/videoTranslateService';
import { LegacyMixedText } from './LegacyMixedText';
import { PaperOcrCard } from './PaperOcrCard';
import { VideoTranslateCard } from './VideoTranslateCard';

export interface ConverterFields {
  tamil: string;
  english: string;
  sakal: string;
  mangai: string;
  vaidhegi: string;
  bamini: string;
}

interface ConverterTabProps {
  fields: ConverterFields;
  onFieldChange: (key: FontColumnKey, value: string) => void;
  onClearAll: () => void;
  onSpeakTamil: () => void;
  onTranslateNow: () => void;
  onCopyText: (text: string, message?: string, htmlContent?: string) => void;
  onSaveToHistory: () => void;
  onPushCurrentToSheet: () => void;
  onExportWord: () => void;
  onPrint: () => void;
  onPaperOcrResult: (result: PaperOcrResult) => void;
  onOpenStructuredExport: (result: PaperOcrResult) => void;
  onVideoResult: (result: VideoTranslationResult) => void;
  onPushVideoToDoc: (rows: FontRowPayload[]) => void;
  onOpenVideoExportModal: (result: VideoTranslationResult) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  voiceStatusLabel: string;
  translationStatus: string;
  displayMode: 'preview' | 'raw';
  onDisplayModeChange: (mode: 'preview' | 'raw') => void;
  fallbackSim: boolean;
  onFallbackSimChange: (checked: boolean) => void;
}

const FONT_CARDS: Array<{
  key: FontColumnKey;
  title: string;
  subtitle: string;
  placeholder: string;
  waLabel: string;
  textareaClass: string;
  cardBorderClass: string;
  titleClass: string;
  subtitleClass: string;
  rows: number;
}> = [
  {
    key: 'tamil',
    title: '1. தமிழ் வார்த்தைகள்',
    subtitle: 'Col A · Tamil Unicode · குரல் & தட்டச்சு',
    placeholder: 'கீழே உள்ள மைக் அழுத்திப் பேசவும் அல்லது தமிழில் தட்டச்சு செய்யவும்...',
    waLabel: 'தமிழ்',
    textareaClass:
      'border-indigo-200 bg-indigo-50/30 focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200 text-base',
    cardBorderClass: 'border-indigo-300',
    titleClass: 'text-indigo-950',
    subtitleClass: 'text-indigo-700',
    rows: 3,
  },
  {
    key: 'english',
    title: '2. ஆங்கில மொழிபெயர்ப்பு',
    subtitle: 'Col B · English ↔ Tamil Auto Sync',
    placeholder: 'English translation (or type English to translate to Tamil)...',
    waLabel: 'English',
    textareaClass:
      'border-slate-200 bg-slate-50/70 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 text-sm',
    cardBorderClass: 'border-slate-200',
    titleClass: 'text-slate-900',
    subtitleClass: 'text-slate-500',
    rows: 3,
  },
  {
    key: 'sakal',
    title: '3. சகல்பாரதி',
    subtitle: 'Col C · Font: Sakal Bharati (Unicode)',
    placeholder: 'Sakal Bharati வடிவம்...',
    waLabel: 'Sakal Bharati',
    textareaClass:
      'font-sakal-bharati border-slate-200 bg-slate-50/70 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 text-base',
    cardBorderClass: 'border-slate-200',
    titleClass: 'text-slate-900',
    subtitleClass: 'text-indigo-700',
    rows: 2,
  },
  {
    key: 'mangai',
    title: '4. MCL மங்கை',
    subtitle: 'Col D · MCL Mangai · டி→o · ,→. · -→? · ங்→’;',
    placeholder: 'MCL Mangai குறியீடு (tzf;fk;)...',
    waLabel: 'MCL Mangai',
    textareaClass:
      'font-mcl-mangai border-amber-200 bg-amber-50/30 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-200 text-sm',
    cardBorderClass: 'border-amber-200',
    titleClass: 'text-amber-950',
    subtitleClass: 'text-amber-800',
    rows: 2,
  },
  {
    key: 'vaidhegi',
    title: '5. MCL வைதேகி',
    subtitle: 'Col E · MCL Vaidehi · டி→o · ,→. · ஹ→~ · ஷ→c&',
    placeholder: 'MCL Vaidehi குறியீடு...',
    waLabel: 'MCL Vaidehi',
    textareaClass:
      'font-mcl-vaidhegi border-purple-200 bg-purple-50/30 focus:bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-200 text-sm',
    cardBorderClass: 'border-purple-200',
    titleClass: 'text-purple-950',
    subtitleClass: 'text-purple-800',
    rows: 2,
  },
  {
    key: 'bamini',
    title: '6. பாமினி',
    subtitle: 'Col F · Bamini · டி→b · ஷ→\\ · ஸ→]',
    placeholder: 'Bamini குறியீடு...',
    waLabel: 'Bamini',
    textareaClass:
      'font-bamini border-emerald-200 bg-emerald-50/30 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 text-sm',
    cardBorderClass: 'border-emerald-200',
    titleClass: 'text-emerald-950',
    subtitleClass: 'text-emerald-800',
    rows: 2,
  },
];

export const ConverterTab: React.FC<ConverterTabProps> = ({
  fields,
  onFieldChange,
  onClearAll,
  onSpeakTamil,
  onTranslateNow,
  onCopyText,
  onSaveToHistory,
  onPushCurrentToSheet,
  onExportWord,
  onPrint,
  onPaperOcrResult,
  onOpenStructuredExport,
  onVideoResult,
  onPushVideoToDoc,
  onOpenVideoExportModal,
  onNotify,
  voiceStatusLabel,
  translationStatus,
  displayMode,
  onDisplayModeChange,
  fallbackSim,
  onFallbackSimChange,
}) => {
  const wordCount = fields.tamil.trim() ? fields.tamil.trim().split(/\s+/).length : 0;

  return (
    <section className="space-y-4">
      <div className="space-y-3">
        <PaperOcrCard
          onResult={onPaperOcrResult}
          onOpenStructuredExport={onOpenStructuredExport}
          onNotify={onNotify}
        />
        <VideoTranslateCard
          onResult={onVideoResult}
          onCopyText={onCopyText}
          onPushVideoToDoc={onPushVideoToDoc}
          onOpenVideoExportModal={onOpenVideoExportModal}
          onNotify={onNotify}
        />
      </div>

      {/* Toolbar: Font Mode + Quick Presets */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onDisplayModeChange('preview')}
              className={`tap-target px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                displayMode === 'preview'
                  ? 'bg-white text-indigo-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              நேரடி Font
            </button>
            <button
              type="button"
              onClick={() => onDisplayModeChange('raw')}
              className={`tap-target px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                displayMode === 'raw'
                  ? 'bg-white text-indigo-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ASCII குறியீடு
            </button>
          </div>

          <div className="flex items-center gap-3">
            <label className="tap-target inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={fallbackSim}
                onChange={(e) => onFallbackSimChange(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Font இல்லாத Fallback</span>
            </label>

            <button
              type="button"
              onClick={onClearAll}
              className="tap-target inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>காலி செய்</span>
            </button>
          </div>
        </div>
      </div>

      {/* 6 Two-Way Font Cards */}
      <div id="font-cards-section" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {FONT_CARDS.map((card) => {
          const val = fields[card.key];
          const legacyTarget: LegacyFontTarget | null =
            card.key === 'mangai'
              ? 'mclMangai'
              : card.key === 'vaidhegi'
                ? 'mclVaidhegi'
                : card.key === 'bamini'
                  ? 'bamini'
                  : null;
          const legacyPreviewClass =
            card.key === 'mangai'
              ? 'font-mcl-mangai'
              : card.key === 'vaidhegi'
                ? 'font-mcl-vaidhegi'
                : card.key === 'bamini'
                  ? 'font-bamini'
                  : '';
          const showMixedPreview =
            Boolean(legacyTarget) &&
            displayMode === 'preview' &&
            Boolean(fields.tamil.trim()) &&
            hasMixedEnglishOrQuote(fields.tamil);
          const waHref = val.trim()
            ? `https://wa.me/?text=${encodeURIComponent(val.trim())}`
            : undefined;

          return (
            <article
              key={card.key}
              className={`rounded-2xl border bg-white p-4 space-y-3 ${card.cardBorderClass}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className={`text-sm font-bold truncate ${card.titleClass}`}>{card.title}</h2>
                  <p className={`text-[11px] font-medium truncate ${card.subtitleClass}`}>
                    {card.key === 'english' ? `Col B · ${translationStatus}` : card.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 no-print">
                  {card.key === 'tamil' && (
                    <button
                      type="button"
                      onClick={onSpeakTamil}
                      title="தமிழ் உரையை வாசிக்கவும்"
                      aria-label="தமிழ் உரையை வாசிக்கவும்"
                      className="tap-target px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold flex items-center justify-center cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  )}

                  {card.key === 'english' && (
                    <button
                      type="button"
                      onClick={onTranslateNow}
                      title="ஆங்கிலத்தில் உடனே மொழிபெயர்"
                      aria-label="ஆங்கிலத்தில் உடனே மொழிபெயர்"
                      className="tap-target px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Languages className="w-4 h-4" />
                      <span>மொழிபெயர்</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const html =
                        legacyTarget && fields.tamil
                          ? buildLegacyClipboardHtml(fields.tamil, legacyTarget)
                          : undefined;
                      onCopyText(val, `${card.waLabel} நகலெடுக்கப்பட்டது! ஒட்டுவதற்கு தயார்.`, html);
                    }}
                    className="tap-target px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>நகல்</span>
                  </button>

                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tap-target px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WA</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCopyText('', 'WhatsApp-ல் பகிர எந்த உரையும் இல்லை.')}
                      className="tap-target px-3.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WA</span>
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={card.rows}
                value={val}
                onChange={(e) => onFieldChange(card.key, e.target.value)}
                placeholder={card.placeholder}
                className={`print:hidden w-full rounded-xl border p-3 text-slate-900 outline-none resize-y select-text ${card.textareaClass}`}
              />

              {showMixedPreview && legacyTarget && (
                <div className="print:hidden rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 whitespace-pre-wrap break-words">
                  <span className="block text-[10px] font-bold text-slate-500 mb-1">
                    ஆங்கிலம் &amp; &quot; பாதுகாக்கப்பட்ட நேரடி வடிவம் (Word / Print / PDF)
                  </span>
                  <LegacyMixedText
                    unicodeTamil={fields.tamil}
                    target={legacyTarget}
                    className={legacyPreviewClass}
                  />
                </div>
              )}

              <div className={`hidden print:block rounded-xl border border-slate-300 p-3 text-sm text-slate-900 whitespace-pre-wrap break-words ${legacyPreviewClass}`}>
                {legacyTarget && fields.tamil ? (
                  <LegacyMixedText unicodeTamil={fields.tamil} target={legacyTarget} />
                ) : (
                  val || '—'
                )}
              </div>

              {card.key === 'tamil' && (
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="truncate">{voiceStatusLabel}</span>
                  <span className="shrink-0 font-medium tabular-nums">{wordCount} சொற்கள்</span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Primary Bottom Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 no-print">
        <button
          type="button"
          onClick={onSaveToHistory}
          className="tap-target w-full rounded-2xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
        >
          <Save className="w-4 h-4 shrink-0" />
          <span>சேமிப்பில் வை</span>
        </button>
        <button
          type="button"
          onClick={onPushCurrentToSheet}
          className="tap-target w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
        >
          <Send className="w-4 h-4 shrink-0" />
          <span>Google Doc அனுப்பு</span>
        </button>
        <button
          type="button"
          onClick={onExportWord}
          className="tap-target w-full rounded-2xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
        >
          <FileText className="w-4 h-4 shrink-0" />
          <span>Word சேமி (.docx)</span>
        </button>
        <button
          type="button"
          onClick={onPrint}
          className="tap-target w-full rounded-2xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
        >
          <Printer className="w-4 h-4 shrink-0" />
          <span>பிரிண்ட் (Print)</span>
        </button>
      </div>
    </section>
  );
};
