import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Loader2, Smartphone, X } from 'lucide-react';

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCopyText: (text: string, label?: string) => Promise<void> | void;
  onNotify: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const APK_PATH = '/sashtik-font.apk';
const APK_FILENAME = 'sastik font.apk';

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  onCopyText,
  onNotify,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [downloadDone, setDownloadDone] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!isOpen) return null;

  const directApkUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${APK_PATH}`
      : APK_PATH;

  const handleDownloadApk = async () => {
    setDownloading(true);
    setDownloadDone(false);
    setDownloadError('');
    try {
      const response = await fetch(`${APK_PATH}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      // Verify real APK/ZIP magic header (PK\x03\x04) so we never save an HTML error page as .apk
      const isValidZipApk =
        bytes.length > 100000 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;
      if (!isValidZipApk) {
        throw new Error('INVALID_APK_CONTENT');
      }

      const blob = new Blob([bytes], {
        type: 'application/vnd.android.package-archive',
      });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = APK_FILENAME;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);

      setDownloadDone(true);
      onNotify(`"${APK_FILENAME}" டவுன்லோட் தொடங்கியது!`, 'success');
    } catch {
      setDownloadError(
        'இங்கிருந்து நேரடி டவுன்லோட் தடுக்கப்பட்டுள்ளது. கீழே உள்ள லிங்கை Copy செய்து Chrome-இல் Paste செய்து திறக்கவும்.'
      );
      onNotify('கீழே உள்ள APK லிங்கை Copy செய்து Chrome-இல் திறக்கவும்.', 'warning');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyUrl = async () => {
    await onCopyText(directApkUrl, 'APK நேரடி லிங்க் நகலெடுக்கப்பட்டது! Chrome-இல் Paste செய்து திறக்கவும்.');
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-download-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-indigo-800 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="சஷ்டிக் font"
              className="w-10 h-10 rounded-xl object-cover shrink-0 ring-1 ring-white/30"
            />
            <div className="min-w-0">
              <h2 id="apk-download-title" className="text-base font-bold truncate">
                சஷ்டிக் font — Android APK
              </h2>
              <p className="text-xs text-indigo-100 truncate">
                {APK_FILENAME} · சுமார் 3 MB · Offline ஆதரவு
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="tap-target rounded-xl p-1.5 text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <button
            type="button"
            onClick={handleDownloadApk}
            disabled={downloading}
            className="tap-target w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-70 text-slate-950 font-bold text-sm py-3.5 px-4 flex items-center justify-center gap-2 transition cursor-pointer shadow-xs"
          >
            {downloading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                <span>டவுன்லோட் ஆகிறது...</span>
              </>
            ) : (
              <>
                <Download className="w-5 h-5 shrink-0" />
                <span>Download {APK_FILENAME}</span>
              </>
            )}
          </button>

          {downloadDone && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
              டவுன்லோட் தொடங்கியது! Notifications அல்லது Downloads கோப்புறையில்{' '}
              <strong>{APK_FILENAME}</strong> வந்துள்ளதா எனப் பார்த்து Install செய்யவும்.
            </div>
          )}

          {downloadError && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
              {downloadError}
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Smartphone className="w-4 h-4 text-indigo-700 shrink-0" />
              <span>டவுன்லோட் ஆகவில்லை என்றால் (நேரடி Chrome லிங்க்)</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={directApkUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-mono text-slate-700"
              />
              <button
                type="button"
                onClick={handleCopyUrl}
                className="tap-target rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white px-3 py-2 text-xs font-bold flex items-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <a
              href={APK_PATH}
              download={APK_FILENAME}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 underline underline-offset-2"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>மாற்று நேரடி டவுன்லோட் லிங்க் ({APK_FILENAME})</span>
            </a>
          </div>

          <div className="space-y-1.5 text-xs text-slate-700">
            <div className="font-bold text-slate-900">போனில் Install செய்யும் முறை:</div>
            <ol className="list-decimal list-inside space-y-1 leading-relaxed">
              <li>
                <strong>Download {APK_FILENAME}</strong> பட்டனை அழுத்தவும் (அல்லது மேலுள்ள லிங்கை
                Copy செய்து <strong>Chrome</strong>-இல் திறக்கவும்).
              </li>
              <li>
                File டவுன்லோட் ஆனதும், அதைத் தட்டி <strong>Install</strong> அழுத்தவும்.
              </li>
              <li>
                Chrome பாதுகாப்பு அனுமதி கேட்டால் <strong>Settings → Allow from this source</strong>{' '}
                ஆன் செய்து <strong>Install</strong> செய்யவும்.
              </li>
            </ol>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="tap-target w-full rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-sm py-2.5 transition cursor-pointer"
          >
            மூடு
          </button>
        </div>
      </div>
    </div>
  );
};
