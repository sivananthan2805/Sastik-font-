import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FileText,
  Loader2,
  LogOut,
  Send,
  X,
} from 'lucide-react';
import { FontColumnKey, FontRowPayload } from '../utils/tamilFontEngine';
import {
  appendRowsToGoogleDoc,
  createGoogleDoc,
  extractGoogleDocId,
  getDocsAccessToken,
  GoogleDocsAuthError,
} from '../utils/googleDocsService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { LegacyMixedText } from './LegacyMixedText';

interface GoogleDocModalProps {
  isOpen: boolean;
  rows: FontRowPayload[];
  docUrl: string;
  docTitle: string;
  userEmail: string | null;
  hasToken: boolean;
  onSignIn: () => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onUpdateDocConfig: (docUrl: string, docTitle: string) => void;
  onSendToSheet?: () => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const FONT_OPTIONS: Array<{ key: FontColumnKey; label: string }> = [
  { key: 'tamil', label: 'தமிழ் Unicode' },
  { key: 'english', label: 'English' },
  { key: 'sakal', label: 'Sakal Bharati' },
  { key: 'mangai', label: 'MCL Mangai' },
  { key: 'vaidhegi', label: 'MCL Vaidehi' },
  { key: 'bamini', label: 'Bamini' },
];

export const GoogleDocModal: React.FC<GoogleDocModalProps> = ({
  isOpen,
  rows,
  docUrl,
  docTitle,
  userEmail,
  hasToken,
  onSignIn,
  onSignOut,
  onUpdateDocConfig,
  onSendToSheet,
  onClose,
  onNotify,
}) => {
  const [newDocTitle, setNewDocTitle] = useState('சஷ்டிக் font — தமிழ் ஆவணம்');
  const [manualDocUrl, setManualDocUrl] = useState(docUrl);
  const [selectedCols, setSelectedCols] = useState<FontColumnKey[]>([
    'tamil',
    'english',
    'sakal',
    'mangai',
    'vaidhegi',
    'bamini',
  ]);
  const [isBusy, setIsBusy] = useState(false);
  const [lastUpdatedUrl, setLastUpdatedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setManualDocUrl(docUrl);
      setLastUpdatedUrl(null);
    }
  }, [isOpen, docUrl]);

  if (!isOpen) return null;

  const activeDocUrl = (manualDocUrl || docUrl).trim();
  const activeDocId = extractGoogleDocId(activeDocUrl);

  const toggleCol = (key: FontColumnKey) => {
    setSelectedCols((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const handleSignInClick = async () => {
    setIsBusy(true);
    try {
      await onSignIn();
      onNotify('Google கணக்கு இணைக்கப்பட்டது!', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In பிழை';
      onNotify(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCreateDocOnly = async () => {
    const token = getDocsAccessToken();
    if (!token) {
      onNotify('முதலில் Google கணக்கில் உள்நுழையவும்.', 'warning');
      return;
    }
    setIsBusy(true);
    try {
      const created = await createGoogleDoc(newDocTitle, token);
      setManualDocUrl(created.docUrl);
      onUpdateDocConfig(created.docUrl, created.title);
      onNotify(`புதிய Google Document "${created.title}" உருவாக்கப்பட்டது!`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Doc உருவாக்கப் பிழை';
      onNotify(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmAppend = async () => {
    const token = getDocsAccessToken();
    if (!token) {
      onNotify('முதலில் "Sign in with Google" அழுத்தவும்.', 'warning');
      return;
    }
    setIsBusy(true);
    try {
      let targetDocId = activeDocId;
      let targetDocUrl = activeDocUrl;
      let targetTitle = docTitle;

      if (!targetDocId) {
        const created = await createGoogleDoc(newDocTitle, token);
        targetDocId = created.documentId;
        targetDocUrl = created.docUrl;
        targetTitle = created.title;
        setManualDocUrl(targetDocUrl);
        onUpdateDocConfig(targetDocUrl, targetTitle);
      } else if (targetDocUrl !== docUrl) {
        onUpdateDocConfig(targetDocUrl, targetTitle || 'Google Document');
      }

      const result = await appendRowsToGoogleDoc(targetDocId, rows, token, {
        columns: selectedCols,
      });
      onUpdateDocConfig(result.docUrl, result.title);
      setLastUpdatedUrl(result.docUrl);
      onNotify(
        `${result.addedCount} பதிவு(கள்) "${result.title}" Google Document-ல் சேர்க்கப்பட்டன!`,
        'success'
      );
    } catch (err) {
      if (err instanceof GoogleDocsAuthError) {
        onNotify(err.message, 'warning');
      } else {
        const msg = err instanceof Error ? err.message : 'Google Document சேமிப்புப் பிழை';
        onNotify(msg, 'error');
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-doc-modal-title"
    >
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 bg-indigo-800 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-indigo-200 shrink-0" />
            <h2 id="google-doc-modal-title" className="text-sm sm:text-base font-bold truncate">
              Google Document-ல் சேர்க்க உறுதிப்படுத்தல்
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="மூடு"
            className="tap-target px-2 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {!hasToken ? (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3 text-center">
              <p className="text-xs sm:text-sm font-semibold text-indigo-950 leading-relaxed">
                உங்கள் Google Document-ல் நேரடியாக எழுத, முதலில் Google கணக்கில் உள்நுழையவும்:
              </p>
              <div className="flex justify-center">
                <GoogleSignInButton onClick={handleSignInClick} disabled={isBusy} />
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 text-xs text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate font-semibold">
                    இணைக்கப்பட்டது: {userEmail || 'Google Account'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="text-[11px] font-bold text-slate-700 hover:text-rose-700 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>வெளியேறு</span>
                </button>
              </div>

              {/* Target Document Selector / Auto-Create */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div>
                  <label
                    htmlFor="modalGoogleDocUrl"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    இணைக்கும் Google Document URL (காலியாக இருந்தால் புதிதாக உருவாகும்)
                  </label>
                  <input
                    id="modalGoogleDocUrl"
                    type="url"
                    value={manualDocUrl}
                    onChange={(e) => setManualDocUrl(e.target.value)}
                    placeholder="https://docs.google.com/document/d/.../edit"
                    className="tap-target w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm outline-none focus:border-indigo-500 select-text"
                  />
                </div>

                {!activeDocId && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      placeholder="புதிய Document பெயர்..."
                      className="tap-target flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCreateDocOnly()}
                      className="tap-target px-3.5 rounded-xl bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>புதிய Doc உருவாக்கு</span>
                    </button>
                  </div>
                )}

                {activeDocId && (
                  <p className="text-[11px] text-slate-600">
                    இலக்கு ஆவணம்:{' '}
                    <strong className="text-slate-900">{docTitle || activeDocId}</strong>
                  </p>
                )}
              </div>

              {/* Font selection */}
              <div className="space-y-1.5">
                <span className="block text-xs font-bold text-slate-700">
                  Google Document-ல் சேர்க்க வேண்டிய Font-கள்:
                </span>
                <div className="flex flex-wrap gap-2">
                  {FONT_OPTIONS.map((opt) => {
                    const active = selectedCols.includes(opt.key);
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => toggleCol(opt.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          active
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Explicit Mutation Confirmation Preview with Styled Google Doc Card Design */}
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-indigo-950">
                  அழகிய வடிவமைப்பு முன்னோட்டம் ({rows.length} பதிவுகள் சேர்க்கப்படும்):
                </p>
                <div className="max-h-44 overflow-y-auto space-y-2.5 bg-white rounded-xl border border-slate-200 p-3 shadow-xs">
                  {rows.slice(0, 3).map((r, i) => (
                    <div key={r.id || i} className="space-y-1.5">
                      <div className="rounded-md bg-indigo-50 border-b border-indigo-200 px-2.5 py-1 text-[11px] font-bold text-indigo-950">
                        பதிவு #{i + 1}
                      </div>
                      <div className="border-l-3 border-indigo-500 pl-2.5 space-y-0.5 text-[11px] text-slate-800">
                        {selectedCols.includes('tamil') && r.tamil && (
                          <div className="truncate">
                            <span className="font-bold text-indigo-800">தமிழ் : </span>
                            <span>{r.tamil}</span>
                          </div>
                        )}
                        {selectedCols.includes('english') && r.english && (
                          <div className="truncate">
                            <span className="font-bold text-slate-600">English : </span>
                            <span>{r.english}</span>
                          </div>
                        )}
                        {selectedCols.includes('sakal') && (r.sakalBharati || r.tamil) && (
                          <div className="truncate">
                            <span className="font-bold text-indigo-700">Sakal Bharati : </span>
                            <span className="font-sakal-bharati">{r.sakalBharati || r.tamil}</span>
                          </div>
                        )}
                        {selectedCols.includes('mangai') && r.mclMangai && (
                          <div className="truncate">
                            <span className="font-bold text-amber-700">MCL Mangai : </span>
                            {r.tamil ? (
                              <LegacyMixedText
                                unicodeTamil={r.tamil}
                                target="mclMangai"
                                className="font-mcl-mangai"
                              />
                            ) : (
                              <span className="font-mcl-mangai">{r.mclMangai}</span>
                            )}
                          </div>
                        )}
                        {selectedCols.includes('vaidhegi') && r.mclVaidhegi && (
                          <div className="truncate">
                            <span className="font-bold text-purple-700">MCL Vaidehi : </span>
                            {r.tamil ? (
                              <LegacyMixedText
                                unicodeTamil={r.tamil}
                                target="mclVaidhegi"
                                className="font-mcl-vaidhegi"
                              />
                            ) : (
                              <span className="font-mcl-vaidhegi">{r.mclVaidhegi}</span>
                            )}
                          </div>
                        )}
                        {selectedCols.includes('bamini') && r.bamini && (
                          <div className="truncate">
                            <span className="font-bold text-emerald-700">Bamini : </span>
                            {r.tamil ? (
                              <LegacyMixedText
                                unicodeTamil={r.tamil}
                                target="bamini"
                                className="font-bamini"
                              />
                            ) : (
                              <span className="font-bamini">{r.bamini}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {rows.length > 3 && (
                    <div className="text-[11px] text-slate-500">
                      ...மேலும் {rows.length - 3} அழகிய பதிவு அட்டைகள்
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  "உறுதிப்படுத்து &amp; சேர்" அழுத்தியதும் வண்ணத் தலைப்பு, இடது கோடு மற்றும் அந்தந்த Font வடிவத்துடன் உங்கள் Google Document-ல் சேர்க்கப்படும்.
                </p>
              </div>

              {lastUpdatedUrl && (
                <a
                  href={lastUpdatedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tap-target w-full rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-center gap-2 px-4 py-2.5"
                >
                  <span>சேமிக்கப்பட்ட Google Document-ஐத் திறக்கவும்</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="tap-target px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
          >
            ரத்து செய்
          </button>
          {onSendToSheet && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onSendToSheet()}
              className="tap-target px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Google Sheet-க்கு அனுப்பு</span>
            </button>
          )}
          {hasToken && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleConfirmAppend()}
              className="tap-target px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isBusy
                  ? 'சேர்க்கப்படுகிறது...'
                  : activeDocId
                    ? 'உறுதிப்படுத்து & Google Doc-ல் சேர்'
                    : 'புதிய Google Doc உருவாக்கிச் சேர்'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
