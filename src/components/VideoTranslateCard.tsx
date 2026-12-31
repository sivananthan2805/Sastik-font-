import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  FileAudio,
  FileText,
  Film,
  Loader2,
  Printer,
  RefreshCw,
  Send,
  Wifi,
  X,
} from 'lucide-react';
import {
  formatApiNetworkError,
  getCustomServerUrl,
  isApkServerUnreachableError,
  isRunningInAndroidApk,
  saveCustomServerUrl,
} from '../utils/androidBridge';
import {
  ALL_EXPORT_FIELDS,
  exportVideoTranslationToWordDocx,
} from '../utils/documentExport';
import { FontRowPayload } from '../utils/tamilFontEngine';
import {
  isAudioMediaFile,
  isVideoMediaFile,
  translateVideoFile,
  VideoTargetLang,
  VideoTranslationResult,
} from '../utils/videoTranslateService';
import { LegacyMixedText } from './LegacyMixedText';

interface VideoTranslateCardProps {
  onResult: (result: VideoTranslationResult) => void;
  onCopyText: (text: string, message?: string, htmlContent?: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onPushVideoToDoc?: (rows: FontRowPayload[]) => void;
  onOpenVideoExportModal?: (result: VideoTranslationResult) => void;
  compact?: boolean;
}

export const VideoTranslateCard: React.FC<VideoTranslateCardProps> = ({
  onResult,
  onCopyText,
  onNotify,
  onPushVideoToDoc,
  onOpenVideoExportModal,
  compact = false,
}) => {
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const lastMediaRef = useRef<{ file: File; kindHint: 'audio' | 'video' } | null>(null);
  const [targetLang, setTargetLang] = useState<VideoTargetLang>('auto');
  const [isTranslating, setIsTranslating] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string>('');
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'video' | 'audio'>('video');
  const [fileName, setFileName] = useState<string>('');
  const [result, setResult] = useState<VideoTranslationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isServerUnreachable, setIsServerUnreachable] = useState(false);
  const [inlineServerUrl, setInlineServerUrl] = useState(() => getCustomServerUrl());
  const [showAllSegments, setShowAllSegments] = useState(true);
  const inAndroidApk = isRunningInAndroidApk();

  useEffect(() => {
    return () => {
      if (mediaUrl) {
        URL.revokeObjectURL(mediaUrl);
      }
    };
  }, [mediaUrl]);

  const processSelectedMedia = async (
    file: File,
    kindHint: 'audio' | 'video',
    reusePreview = false
  ) => {
    const detectedAudio = isAudioMediaFile(file);
    const detectedVideo = isVideoMediaFile(file);
    const hasExtension = /\.[a-z0-9]{2,5}$/i.test(file.name || '');

    if (!detectedAudio && !detectedVideo && (file.type || hasExtension)) {
      const warnMsg =
        'தயவுசெய்து ஒரு வீடியோ (MP4 / MOV) அல்லது ஆடியோ (MP3 / WAV / M4A) கோப்பைத் தேர்ந்தெடுக்கவும்.';
      setErrorMsg(warnMsg);
      onNotify(warnMsg, 'warning');
      return;
    }

    lastMediaRef.current = { file, kindHint };
    const isAudio = detectedAudio || (!detectedVideo && kindHint === 'audio');

    if (!reusePreview) {
      if (mediaUrl) {
        URL.revokeObjectURL(mediaUrl);
      }
      const nextUrl = URL.createObjectURL(file);
      setMediaUrl(nextUrl);
    }
    setMediaKind(isAudio ? 'audio' : 'video');
    setFileName(file.name || (isAudio ? 'Audio File' : 'Video File'));
    setResult(null);
    setErrorMsg('');
    setIsServerUnreachable(false);
    setUploadPercent(5);
    setUploadStatus(isAudio ? 'ஆடியோ தயாராகிறது...' : 'வீடியோ தயாராகிறது...');
    setIsTranslating(true);
    onNotify(
      isAudio
        ? 'ஆடியோ பதிவேற்றப்பட்டு வார்த்தைகளாக மாற்றப்படுகிறது... சற்று காத்திருக்கவும்.'
        : 'வீடியோ பதிவேற்றி மொழிபெயர்க்கப்படுகிறது... சற்று காத்திருக்கவும்.',
      'info'
    );

    try {
      const res = await translateVideoFile(
        file,
        targetLang,
        (percent, stageLabel) => {
          setUploadPercent(percent);
          setUploadStatus(stageLabel);
        },
        kindHint
      );
      setResult(res);
      setErrorMsg('');
      setIsServerUnreachable(false);
      setShowAllSegments(true);
      onResult(res);
    } catch (err) {
      const translatedErr = formatApiNetworkError(
        err,
        isAudio ? 'ஆடியோ மாற்றத்திற்கு' : 'வீடியோ மாற்றத்திற்கு'
      );
      const msg =
        translatedErr.message ||
        (isAudio
          ? 'ஆடியோவை வார்த்தைகளாக மாற்ற முடியவில்லை.'
          : 'வீடியோவை மொழிபெயர்க்க முடியவில்லை.');
      setErrorMsg(msg);
      setIsServerUnreachable(isApkServerUnreachableError(translatedErr));
      onNotify(msg, 'error');
    } finally {
      setIsTranslating(false);
      setUploadPercent(null);
      setUploadStatus('');
    }
  };

  const handleMediaPick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kindHint: 'audio' | 'video'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedMedia(file, kindHint, false);
  };

  const handleRetryWithServer = async (saveInputUrl: boolean) => {
    if (saveInputUrl) {
      const saved = saveCustomServerUrl(inlineServerUrl);
      setInlineServerUrl(saved);
    }
    const pending = lastMediaRef.current;
    if (pending) {
      await processSelectedMedia(pending.file, pending.kindHint, true);
    }
  };

  const handleDownloadWord = () => {
    if (!result) return;
    const isAudio = result.mediaKind === 'audio' || mediaKind === 'audio';
    exportVideoTranslationToWordDocx(
      result.segments,
      isAudio ? 'Sashtik-Audio-Words-AllFonts.docx' : 'Sashtik-Video-Translation-AllFonts.docx',
      ALL_EXPORT_FIELDS,
      result.videoTitle ||
        (isAudio
          ? 'சஷ்டிக் font — ஆடியோ எழுத்துரு மாற்றம்'
          : 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு')
    );
    onNotify(
      isAudio
        ? 'ஆடியோ எழுத்துக்கள் அனைத்து Font-களுடனும் Word (.docx) சேமிக்கப்பட்டது!'
        : 'வீடியோ மொழிபெயர்ப்பு அனைத்து Font-களுடனும் Word (.docx) சேமிக்கப்பட்டது!',
      'success'
    );
  };

  return (
    <div
      className={`rounded-2xl border border-emerald-200 bg-emerald-50/40 no-print ${
        compact ? 'p-3.5' : 'p-4'
      } space-y-3`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mediaKind === 'audio' && mediaUrl ? (
              <FileAudio className="w-4 h-4" />
            ) : (
              <Film className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-emerald-950">
              வீடியோ / ஆடியோ → வார்த்தைகள் &amp; மொழிபெயர்ப்பு (அனைத்து Font)
            </h3>
            <p className="text-[11px] text-emerald-800 leading-snug">
              வீடியோ அல்லது ஆடியோ (MP3, WAV, M4A, Voice Note) பதிவேற்றினால் அதிலுள்ள பேச்சு வார்த்தைகளாகவும் மொழிபெயர்ப்பாகவும் அனைத்து Font-களிலும் மாறும்.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="வீடியோ/ஆடியோ மொழிபெயர்ப்பு மொழி"
            value={targetLang}
            disabled={isTranslating}
            onChange={(e) => setTargetLang(e.target.value as VideoTargetLang)}
            className="tap-target px-2.5 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-emerald-950 outline-none focus:border-emerald-600"
          >
            <option value="auto">Auto (தமிழ் ↔ English)</option>
            <option value="ta">தமிழ் எழுத்துக்கள் (Tamil)</option>
            <option value="en">English Words (ஆங்கிலம்)</option>
          </select>

          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.amr,.wma,.caf"
            onChange={(e) => void handleMediaPick(e, 'audio')}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm,.mkv,.3gp,.3gpp,.avi,.m4v,.ts"
            onChange={(e) => void handleMediaPick(e, 'video')}
            className="hidden"
          />

          <button
            type="button"
            disabled={isTranslating}
            onClick={() => audioInputRef.current?.click()}
            className="tap-target px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileAudio className="w-4 h-4 shrink-0" />
            <span>{isTranslating && mediaKind === 'audio' ? 'மாற்றுகிறது...' : 'ஆடியோ தேர்வு'}</span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={() => videoInputRef.current?.click()}
            className="tap-target px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Film className="w-4 h-4 shrink-0" />
            <span>{isTranslating && mediaKind === 'video' ? 'மாற்றுகிறது...' : 'வீடியோ தேர்வு'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-900 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <span className="leading-relaxed">{errorMsg}</span>
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setIsServerUnreachable(false);
              }}
              aria-label="பிழை செய்தி மூடு"
              className="p-1 rounded-lg hover:bg-rose-100 text-rose-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {isServerUnreachable && inAndroidApk && (
            <div className="space-y-2 pt-1 border-t border-rose-200/80">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={inlineServerUrl}
                  onChange={(e) => setInlineServerUrl(e.target.value)}
                  placeholder="https://...run.app (Shared / Published Server URL)"
                  className="tap-target flex-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 select-text"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isTranslating || !inlineServerUrl.trim()}
                    onClick={() => void handleRetryWithServer(true)}
                    className="tap-target inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Wifi className="w-3.5 h-3.5 shrink-0" />
                    <span>இணை &amp; இயக்கு</span>
                  </button>
                  <button
                    type="button"
                    disabled={isTranslating || !lastMediaRef.current}
                    onClick={() => void handleRetryWithServer(false)}
                    className="tap-target inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>மீண்டும் முயற்சி</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {mediaUrl && (
        <div className="rounded-xl bg-white border border-emerald-100 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{fileName}</p>
              <p className="text-[11px] text-slate-500">
                {isTranslating
                  ? uploadStatus ||
                    (mediaKind === 'audio'
                      ? 'ஆடியோ பேச்சு வார்த்தைகளாக மாற்றப்படுகிறது...'
                      : 'வீடியோவின் ஒலி & உரை வாக்கியங்கள் மொழிபெயர்க்கப்படுகின்றன...')
                  : result
                    ? mediaKind === 'audio'
                      ? `${result.segments.length} வாக்கியங்கள் ஆடியோவிலிருந்து வார்த்தைகளாக மாற்றப்பட்டன ✓`
                      : `${result.segments.length} வாக்கியங்கள் அதே வடிவத்தில் மொழிபெயர்க்கப்பட்டன ✓`
                    : mediaKind === 'audio'
                      ? 'ஆடியோ தயார்'
                      : 'வீடியோ தயார்'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (mediaUrl) URL.revokeObjectURL(mediaUrl);
                setMediaUrl(null);
              setResult(null);
              setErrorMsg('');
              setFileName('');
              setUploadPercent(null);
              setUploadStatus('');
            }}
            aria-label="மீடியா நீக்கு"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isTranslating && uploadPercent !== null && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
              <span>{uploadStatus || 'செயலாக்கப்படுகிறது...'}</span>
              <span className="tabular-nums">{uploadPercent}%</span>
            </div>
            <progress
              value={uploadPercent}
              max={100}
              className="w-full h-2 rounded-full accent-emerald-600 [&::-webkit-progress-bar]:bg-emerald-100 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-emerald-600 [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-emerald-600"
            />
          </div>
        )}

        {mediaKind === 'audio' ? (
          <audio src={mediaUrl} controls preload="metadata" className="w-full" />
        ) : (
          <video
            src={mediaUrl}
            controls
            preload="metadata"
            className="w-full max-h-48 rounded-lg bg-slate-950"
          />
        )}

        {!isTranslating && result && (
          <div className="space-y-3 pt-1">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-900">
                வார்த்தைகள் கீழே உள்ள அனைத்து Font பெட்டிகளிலும் டைப் செய்யப்பட்டுள்ளன ✓
              </span>
              {!compact && (
                <button
                  type="button"
                  onClick={() => {
                    document
                      .getElementById('font-cards-section')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Font பெட்டிகளைப் பார் ↓
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    result.plainTamil || result.combinedTranslatedOnly,
                    mediaKind === 'audio'
                      ? 'ஆடியோ எழுத்துக்கள் நகலெடுக்கப்பட்டன!'
                      : 'வீடியோ மொழிபெயர்ப்பு நகலெடுக்கப்பட்டது!'
                  )
                }
                className="tap-target px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{mediaKind === 'audio' ? 'எழுத்துக்கள் நகல்' : 'மொழிபெயர்ப்பு மட்டும் நகல்'}</span>
              </button>

                <button
                  type="button"
                  onClick={handleDownloadWord}
                  className="tap-target px-3.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Word சேமி (.docx) — அனைத்து Font</span>
                </button>

                {onPushVideoToDoc && (
                  <button
                    type="button"
                    onClick={() => onPushVideoToDoc(result.segments.map((s) => s.rowPayload))}
                    className="tap-target px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Google Doc அனுப்பு</span>
                  </button>
                )}

                {onOpenVideoExportModal && (
                  <button
                    type="button"
                    onClick={() => onOpenVideoExportModal(result)}
                    className="tap-target px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF / பிரிண்ட்</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowAllSegments((v) => !v)}
                  className="tap-target px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-semibold flex items-center gap-1 cursor-pointer ml-auto"
                >
                  <span>{showAllSegments ? 'சுருக்கு' : 'வாக்கியங்களைப் பார்'}</span>
                  {showAllSegments ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {showAllSegments && (
                <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                  {result.segments.map((seg, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                          #{idx + 1} · {seg.timestamp || '00:00'}
                          {seg.speaker ? ` · ${seg.speaker}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(seg.translatedOnlyText, 'வாக்கிய மொழிபெயர்ப்பு நகலெடுக்கப்பட்டது!')
                          }
                          className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          நகல்
                        </button>
                      </div>

                      <p className="text-xs sm:text-sm font-semibold text-slate-900 whitespace-pre-wrap">
                        {seg.translatedOnlyText}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-200/80 text-[11px]">
                        <div className="bg-white rounded-lg px-2 py-1 border border-slate-100">
                          <span className="font-bold text-indigo-800 block">தமிழ் / Sakal:</span>
                          <span className="text-slate-800 select-text">{seg.tamilSentence}</span>
                        </div>
                        <div className="bg-white rounded-lg px-2 py-1 border border-slate-100">
                          <span className="font-bold text-slate-700 block">English:</span>
                          <span className="text-slate-800 select-text">{seg.englishSentence}</span>
                        </div>
                        <div className="bg-white rounded-lg px-2 py-1 border border-amber-100">
                          <span className="font-bold text-amber-800 block">MCL Mangai:</span>
                          {seg.tamilSentence ? (
                            <LegacyMixedText
                              unicodeTamil={seg.tamilSentence}
                              target="mclMangai"
                              className="font-mcl-mangai text-slate-800 select-text"
                            />
                          ) : (
                            <span className="font-mcl-mangai text-slate-800 select-text">
                              {seg.rowPayload.mclMangai}
                            </span>
                          )}
                        </div>
                        <div className="bg-white rounded-lg px-2 py-1 border border-purple-100">
                          <span className="font-bold text-purple-800 block">MCL Vaidehi:</span>
                          {seg.tamilSentence ? (
                            <LegacyMixedText
                              unicodeTamil={seg.tamilSentence}
                              target="mclVaidhegi"
                              className="font-mcl-vaidhegi text-slate-800 select-text"
                            />
                          ) : (
                            <span className="font-mcl-vaidhegi text-slate-800 select-text">
                              {seg.rowPayload.mclVaidhegi}
                            </span>
                          )}
                        </div>
                        <div className="bg-white rounded-lg px-2 py-1 border border-emerald-100 sm:col-span-2">
                          <span className="font-bold text-emerald-800 block">Bamini:</span>
                          {seg.tamilSentence ? (
                            <LegacyMixedText
                              unicodeTamil={seg.tamilSentence}
                              target="bamini"
                              className="font-bamini text-slate-800 select-text"
                            />
                          ) : (
                            <span className="font-bamini text-slate-800 select-text">
                              {seg.rowPayload.bamini}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
