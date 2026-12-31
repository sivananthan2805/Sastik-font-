import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileText,
  ImagePlus,
  Loader2,
  LogOut,
  Package,
  Save,
  Smartphone,
  Upload,
  Wifi,
} from 'lucide-react';
import { SheetConfig, UPDATED_CODE_GS } from '../utils/tamilFontEngine';
import {
  findWorkingApiBase,
  getCustomServerUrl,
  isRunningInAndroidApk,
  saveCustomServerUrl,
} from '../utils/androidBridge';
import {
  buildCustomIconApkFromPhoto,
  IconCropPosition,
  IconShapeMode,
} from '../utils/apkCustomizer';
import {
  createGoogleDoc,
  extractGoogleDocId,
  getDocsAccessToken,
  getGoogleDocInfo,
  GoogleDocsAuthError,
} from '../utils/googleDocsService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface ApkAndConnectTabProps {
  config: SheetConfig;
  googleUserEmail: string | null;
  hasDocsToken: boolean;
  onGoogleSignIn: () => Promise<string | null>;
  onGoogleSignOut: () => Promise<void>;
  onLoadTextFromDoc: (text: string) => void;
  onSaveConfig: (next: SheetConfig) => void;
  onCopyText: (text: string, message?: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ApkAndConnectTab: React.FC<ApkAndConnectTabProps> = ({
  config,
  googleUserEmail,
  hasDocsToken,
  onGoogleSignIn,
  onGoogleSignOut,
  onLoadTextFromDoc,
  onSaveConfig,
  onCopyText,
  onNotify,
}) => {
  const [webAppUrl, setWebAppUrl] = useState(config.webAppUrl);
  const [sheetUrl, setSheetUrl] = useState(config.sheetUrl);
  const [sheetTabName, setSheetTabName] = useState(config.sheetTabName);
  const [docUrlInput, setDocUrlInput] = useState(config.docUrl || '');
  const [newDocTitle, setNewDocTitle] = useState('சஷ்டிக் font — தமிழ் ஆவணம்');
  const [docPreviewText, setDocPreviewText] = useState('');
  const [isDocBusy, setIsDocBusy] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [iconShape, setIconShape] = useState<IconShapeMode>('rounded');
  const [cropPos, setCropPos] = useState<IconCropPosition>('top');
  const [isBuildingApk, setIsBuildingApk] = useState(false);
  const [connectionHint, setConnectionHint] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const inAndroidApk = isRunningInAndroidApk();
  const [manifestOk, setManifestOk] = useState<boolean | null>(null);
  const [swOk, setSwOk] = useState<boolean | null>(null);
  const [aiServerUrl, setAiServerUrl] = useState(() => getCustomServerUrl());
  const [isCheckingAiServer, setIsCheckingAiServer] = useState(false);
  const [aiServerStatus, setAiServerStatus] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  const handleCheckAndSaveAiServer = async () => {
    const saved = saveCustomServerUrl(aiServerUrl);
    setAiServerUrl(saved);
    setIsCheckingAiServer(true);
    try {
      const working = await findWorkingApiBase(true);
      if (working) {
        const msg = `AI சர்வர் இணைந்தது ✓ (${working}) — ஆடியோ, வீடியோ & படம் படித்தல் இந்த செயலியிலேயே நேரடியாக வேலை செய்யும்.`;
        setAiServerStatus({ type: 'success', text: msg });
        onNotify(msg, 'success');
      } else {
        const msg =
          'நேரடி AI சர்வர் எட்டவில்லை. AI Studio-வில் செயலியை Share/Publish செய்யவும் அல்லது வெளியிடப்பட்ட Server URL-ஐ மேலே உள்ளிட்டு சேமிக்கவும்.';
        setAiServerStatus({ type: 'warning', text: msg });
        onNotify(msg, 'warning');
      }
    } finally {
      setIsCheckingAiServer(false);
    }
  };

  useEffect(() => {
    setDocUrlInput(config.docUrl || '');
  }, [config.docUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    if (inAndroidApk) return;
    let active = true;
    fetch('/manifest.webmanifest')
      .then((r) => r.ok && r.json())
      .then((data) => {
        if (active) setManifestOk(Boolean(data && typeof data === 'object' && 'name' in data));
      })
      .catch(() => {
        if (active) setManifestOk(false);
      });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          if (active) setSwOk(regs.length > 0);
        })
        .catch(() => {
          if (active) setSwOk(false);
        });
    } else {
      setSwOk(false);
    }

    return () => {
      active = false;
    };
  }, [inAndroidApk]);

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isImageExt = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name || '');
    if (file.type && !file.type.startsWith('image/') && !isImageExt) {
      onNotify('தயவுசெய்து ஒரு புகைப்படக் கோப்பை (JPG/PNG/WEBP) தேர்ந்தெடுக்கவும்.', 'warning');
      return;
    }
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
    onNotify('புகைப்படம் தேர்ந்தெடுக்கப்பட்டது! இப்போது புதிய APK உருவாக்கலாம்.', 'info');
  };

  const handleBuildCustomApk = async () => {
    if (!selectedPhoto) {
      onNotify('முதலில் உங்கள் புகைப்படத்தைத் தேர்ந்தெடுக்கவும்.', 'warning');
      return;
    }
    setIsBuildingApk(true);
    onNotify('உங்கள் புகைப்பட Icon உடன் "சஷ்டிக் font" APK உருவாக்கப்படுகிறது...', 'info');
    try {
      const apkBlob = await buildCustomIconApkFromPhoto(
        selectedPhoto,
        iconShape,
        '/sashtik-font.apk',
        cropPos
      );
      const dlUrl = URL.createObjectURL(apkBlob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = 'sastik font.apk';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 15000);
      onNotify('உங்கள் புகைப்பட Icon கொண்ட "sastik font.apk" தயார்!', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'APK உருவாக்கப் பிழை';
      onNotify(`APK பிழை: ${msg}`, 'error');
    } finally {
      setIsBuildingApk(false);
    }
  };

  const diagnoseWebAppUrl = (rawUrl: string): string | null => {
    const clean = rawUrl.replace(/\s+/g, '');
    if (!clean) return 'முதலில் Apps Script Web App URL-ஐ உள்ளிடவும்.';
    if (!/^https?:\/\//i.test(clean)) {
      return 'URL "https://" உடன் தொடங்க வேண்டும்.';
    }
    if (clean.includes('docs.google.com/spreadsheets')) {
      return 'நீங்கள் Google Sheet இணைப்பைப் போட்டுள்ளீர்கள்! மேலே உள்ள பெட்டியில் Apps Script Web App URL (https://script.google.com/macros/s/.../exec) போட வேண்டும்.';
    }
    if (clean.includes('script.google.com') && (clean.endsWith('/edit') || clean.includes('/home/projects/'))) {
      return 'இது Apps Script Editor இணைப்பு! Deploy > New deployment > Web app > Who has access: "Anyone" செய்து கிடைக்கும் ".../exec" URL-ஐப் போடவும்.';
    }
    if (clean.includes('script.google.com') && clean.endsWith('/dev')) {
      return 'இது Test (/dev) இணைப்பு! Deploy > Web app செய்து ".../exec" என முடியும் URL-ஐப் பயன்படுத்தவும்.';
    }
    if (!clean.includes('script.google.com') || !clean.includes('/macros/') || !clean.includes('/exec')) {
      return 'சரியான Apps Script Web App URL என்பது "https://script.google.com/macros/s/.../exec" என்ற வடிவில் இருக்க வேண்டும்.';
    }
    return null;
  };

  const handleDocsSignIn = async () => {
    setIsDocBusy(true);
    try {
      await onGoogleSignIn();
      onNotify('Google Docs கணக்கு இணைக்கப்பட்டது!', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In பிழை';
      onNotify(msg, 'error');
    } finally {
      setIsDocBusy(false);
    }
  };

  const handleCreateNewDoc = async () => {
    const token = getDocsAccessToken();
    if (!token) {
      onNotify('முதலில் "Sign in with Google" அழுத்தவும்.', 'warning');
      return;
    }
    setIsDocBusy(true);
    try {
      const created = await createGoogleDoc(newDocTitle, token);
      setDocUrlInput(created.docUrl);
      onSaveConfig({
        ...config,
        webAppUrl: webAppUrl.replace(/\s+/g, ''),
        sheetUrl: sheetUrl.trim(),
        sheetTabName: sheetTabName.trim(),
        docUrl: created.docUrl,
        docTitle: created.title,
      });
      onNotify(`புதிய Google Document "${created.title}" உருவாக்கப்பட்டது!`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Doc உருவாக்கப் பிழை';
      onNotify(msg, 'error');
    } finally {
      setIsDocBusy(false);
    }
  };

  const handleConnectAndReadDoc = async () => {
    const cleanDocUrl = docUrlInput.trim();
    const docId = extractGoogleDocId(cleanDocUrl);
    if (!docId) {
      onNotify(
        'சரியான Google Document URL (https://docs.google.com/document/d/.../edit) உள்ளிடவும்.',
        'warning'
      );
      return;
    }
    const token = getDocsAccessToken();
    if (!token) {
      onNotify('Google Document படிக்க முதலில் "Sign in with Google" அழுத்தவும்.', 'warning');
      return;
    }
    setIsDocBusy(true);
    try {
      const info = await getGoogleDocInfo(docId, token);
      setDocUrlInput(info.docUrl);
      setDocPreviewText(info.plainText);
      onSaveConfig({
        ...config,
        webAppUrl: webAppUrl.replace(/\s+/g, ''),
        sheetUrl: sheetUrl.trim(),
        sheetTabName: sheetTabName.trim(),
        docUrl: info.docUrl,
        docTitle: info.title,
      });
      onNotify(`Google Document "${info.title}" இணைக்கப்பட்டது!`, 'success');
    } catch (err) {
      if (err instanceof GoogleDocsAuthError) {
        onNotify(err.message, 'warning');
      } else {
        const msg = err instanceof Error ? err.message : 'Google Doc படிப்பதில் பிழை';
        onNotify(msg, 'error');
      }
    } finally {
      setIsDocBusy(false);
    }
  };

  const handleSave = () => {
    const cleanWebApp = webAppUrl.replace(/\s+/g, '');
    const cleanSheet = sheetUrl.trim();
    const cleanTab = sheetTabName.trim();
    setWebAppUrl(cleanWebApp);

    const errHint = cleanWebApp ? diagnoseWebAppUrl(cleanWebApp) : null;
    if (errHint && !cleanWebApp.startsWith('https://')) {
      setConnectionHint({ type: 'error', text: errHint });
      onNotify(errHint, 'error');
      return;
    }

    onSaveConfig({
      ...config,
      webAppUrl: cleanWebApp,
      sheetUrl: cleanSheet,
      sheetTabName: cleanTab,
      docUrl: docUrlInput.trim(),
    });
    if (errHint) {
      setConnectionHint({ type: 'warning', text: errHint });
    } else if (cleanWebApp) {
      setConnectionHint({
        type: 'success',
        text: 'URL சேமிக்கப்பட்டது! இப்போது "சேமி & சோதி" அழுத்தி இணைப்பை உறுதிப்படுத்தலாம்.',
      });
    }
  };

  const handleTestConnection = async () => {
    const clean = (webAppUrl || config.webAppUrl).replace(/\s+/g, '');
    setWebAppUrl(clean);

    const formatErr = diagnoseWebAppUrl(clean);
    if (formatErr) {
      setConnectionHint({ type: 'error', text: formatErr });
      onNotify(formatErr, 'error');
      return;
    }

    onSaveConfig({
      ...config,
      webAppUrl: clean,
      sheetUrl: sheetUrl.trim(),
      sheetTabName: sheetTabName.trim(),
      docUrl: docUrlInput.trim(),
    });

    setIsTesting(true);
    onNotify('Apps Script Web App இணைப்பு சோதிக்கப்படுகிறது...', 'info');
    try {
      // On web/preview, test via same-origin Express proxy to avoid browser CORS & multi-account redirect issues
      if (!inAndroidApk) {
        try {
          const proxyResp = await fetch('/api/apps-script', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: clean, method: 'GET' }),
          });
          if (proxyResp.ok) {
            const data = (await proxyResp.json()) as {
              ok?: boolean;
              body?: string;
              error?: string;
            };
            if (data.ok) {
              const okMsg = `இணைப்பு வெற்றி & சேமிக்கப்பட்டது: ${(data.body || 'Connected').slice(0, 80)}`;
              setConnectionHint({ type: 'success', text: okMsg });
              onNotify(okMsg, 'success');
              return;
            }
            if (data.error) {
              setConnectionHint({ type: 'error', text: data.error });
              onNotify(data.error, 'error');
              return;
            }
          }
        } catch {
          // Fall back to direct browser fetch below
        }
      }

      const res = await fetch(clean, { method: 'GET', redirect: 'follow' });
      const txt = await res.text();
      if (
        txt.includes('ServiceLogin') ||
        txt.includes('accounts.google.com') ||
        txt.trim().startsWith('<!DOCTYPE html')
      ) {
        const msg =
          'Apps Script அனுமதி "Only myself" என உள்ளது! Apps Script-ல் Deploy > Manage deployments > Who has access என்பதை "Anyone" என மாற்றவும்.';
        setConnectionHint({ type: 'error', text: msg });
        onNotify(msg, 'error');
        return;
      }
      const okMsg = `இணைப்பு வெற்றி & சேமிக்கப்பட்டது: ${txt.slice(0, 80)}`;
      setConnectionHint({ type: 'success', text: okMsg });
      onNotify(okMsg, 'success');
    } catch {
      try {
        await fetch(clean, { method: 'GET', mode: 'no-cors' });
        const okMsg =
          'Web App URL சேமிக்கப்பட்டது! (Google Sheet-க்கு அனுப்பி உறுதிப்படுத்தவும் — Apps Script-ல் "Anyone" அனுமதி உள்ளதா எனச் சரிபார்க்கவும்)';
        setConnectionHint({ type: 'success', text: okMsg });
        onNotify(okMsg, 'success');
      } catch {
        const hintMsg =
          'இணைக்க முடியவில்லை: இணைய இணைப்பையும் Apps Script Deploy > Web app > Who has access: "Anyone" அமைப்பையும் சரிபார்க்கவும்.';
        setConnectionHint({ type: 'error', text: hintMsg });
        onNotify(hintMsg, 'error');
      }
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <section className="space-y-4">
      {inAndroidApk ? (
        <div className="space-y-4">
          <div className="bg-emerald-800 text-white rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                <span>சஷ்டிக் font — Android APK இயக்கத்தில் உள்ளது</span>
              </h2>
              <p className="text-xs text-emerald-100 leading-relaxed">
                Offline ஆதரவு · Native Tamil Voice Mic · Direct Downloads · Google Sheet Sync அனைத்தும் தயார்.
              </p>
            </div>
            <Smartphone className="w-7 h-7 text-emerald-200 shrink-0" />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ஆடியோ / வீடியோ / படம் (AI சர்வர் இணைப்பு)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                எழுத்துரு மாற்றம் 100% Offline-ல் இயங்கும். ஆடியோ, வீடியோ மற்றும் பேப்பர் படம் இந்த செயலியிலேயே நேரடியாக மாற இணையத்தில் வெளியிடப்பட்ட (Shared / Published) சர்வர் URL இணைந்திருக்க வேண்டும்.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={aiServerUrl}
                onChange={(e) => setAiServerUrl(e.target.value)}
                placeholder="https://ais-pre-...run.app (Shared / Published Server URL)"
                className="tap-target flex-1 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3 text-xs outline-none focus:border-indigo-500 select-text"
              />
              <button
                type="button"
                disabled={isCheckingAiServer}
                onClick={() => void handleCheckAndSaveAiServer()}
                className="tap-target px-4 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {isCheckingAiServer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5" />
                )}
                <span>சேமி &amp; சோதி</span>
              </button>
            </div>

            {aiServerStatus && (
              <p
                className={`text-xs font-medium rounded-xl px-3 py-2 border ${
                  aiServerStatus.type === 'success'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                {aiServerStatus.text}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Custom Photo App Icon Builder Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ImagePlus className="w-5 h-5 text-indigo-700 shrink-0" />
                  <span>உங்கள் புகைப்படத்துடன் App Icon மாற்றி APK உருவாக்கவும்</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  நீங்கள் நினைத்துள்ள புகைப்படத்தைத் தேர்ந்தெடுத்தால், <strong>சஷ்டிக் font</strong> என்ற பெயருடன் அந்தப் புகைப்படம் App Icon-ஆகப் பொருந்திய புதிய Signed APK உடனே தயாராகும்.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-5 items-center bg-slate-50 border border-slate-200 rounded-2xl p-4">
              {/* Live Android Home Screen Icon Preview */}
              <div className="flex flex-col items-center justify-center px-4 py-3 bg-slate-900 rounded-2xl min-w-[148px]">
                <div
                  className={`w-18 h-18 overflow-hidden bg-indigo-700 border border-white/20 flex items-center justify-center shadow-lg ${
                    iconShape === 'rounded' ? 'rounded-2xl' : 'rounded-none'
                  }`}
                >
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="சஷ்டிக் font Icon Preview"
                      className={`w-full h-full object-cover ${
                        cropPos === 'top'
                          ? 'object-[center_20%]'
                          : cropPos === 'bottom'
                            ? 'object-[center_80%]'
                            : 'object-center'
                      }`}
                    />
                  ) : (
                    <span className="text-2xl font-bold text-white">த</span>
                  )}
                </div>
                <span className="text-xs font-semibold text-white mt-2.5 text-center leading-tight">
                  சஷ்டிக் font
                </span>
              </div>

              {/* Upload & Shape Controls */}
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoSelect}
                  className="hidden"
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="tap-target px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{selectedPhoto ? 'வேறு புகைப்படம் மாற்று' : 'புகைப்படம் தேர்ந்தெடு'}</span>
                  </button>

                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => setIconShape('rounded')}
                      className={`tap-target px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        iconShape === 'rounded'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      வளைந்த Icon
                    </button>
                    <button
                      type="button"
                      onClick={() => setIconShape('square')}
                      className={`tap-target px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        iconShape === 'square'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      சதுர Icon
                    </button>
                  </div>

                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => setCropPos('top')}
                      className={`tap-target px-2.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        cropPos === 'top'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      மேல்
                    </button>
                    <button
                      type="button"
                      onClick={() => setCropPos('center')}
                      className={`tap-target px-2.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        cropPos === 'center'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      நடு
                    </button>
                    <button
                      type="button"
                      onClick={() => setCropPos('bottom')}
                      className={`tap-target px-2.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        cropPos === 'bottom'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      கீழ்
                    </button>
                  </div>
                </div>

                {selectedPhoto && (
                  <p className="text-xs text-slate-600 truncate">
                    தேர்ந்தெடுக்கப்பட்டது: <strong>{selectedPhoto.name}</strong>
                  </p>
                )}

                <button
                  type="button"
                  disabled={!selectedPhoto || isBuildingApk}
                  onClick={handleBuildCustomApk}
                  className="tap-target w-full sm:w-auto px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-slate-200 disabled:text-slate-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
                >
                  {isBuildingApk ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>APK உருவாக்கப்படுகிறது...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 shrink-0" />
                      <span>புகைப்படத்துடன் புதிய APK உருவாக்கு</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Card 1: Direct Signed Android APK Download */}
            <div className="bg-indigo-800 text-white rounded-2xl p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">
                      1. சஷ்டிக் font — Android APK (.apk)
                    </h2>
                    <p className="text-xs text-indigo-100 mt-1 leading-relaxed">
                      முழுச் செயலியும் Offline-ல் இயங்கும் வகையில் Signed Android `.apk` கோப்பாகத் தயாரிக்கப்பட்டுள்ளது (Android 7.0+).
                    </p>
                  </div>
                  <Package className="w-6 h-6 text-amber-300 shrink-0" />
                </div>

                <div className="rounded-xl bg-white/10 p-3 text-xs text-indigo-50 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>App பெயர்: சஷ்டிக் font (100% Offline)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>Android Native தமிழ் குரல் மைக் &amp; WhatsApp பகிர்வு</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>Google Sheet Sync &amp; CSV/JSON Downloads</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <a
                  href="/sashtik-font.apk"
                  download="sastik font.apk"
                  className="tap-target w-full flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-3 text-sm font-bold text-slate-950 transition whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download சஷ்டிக் font (.apk)</span>
                </a>
                <p className="text-[11px] text-indigo-100 leading-relaxed">
                  <strong>நிறுவும் முறை:</strong> Download ஆன `.apk` கோப்பைத் தட்டி <strong>Install</strong> அழுத்தவும். Chrome கேட்டால் <strong>Allow from this source</strong> இயக்கவும்.
                </p>
              </div>
            </div>

            {/* Card 2: Chrome WebAPK Alternative */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      2. Chrome மூலம் நேரடி App நிறுவல் (WebAPK)
                    </h2>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      APK கோப்பு பதிவிறக்காமல் Chrome வழியாகவும் உங்கள் போன் Home Screen-ல் <strong>சஷ்டிக் font</strong> ஆப்-ஆகச் சேர்க்கலாம்.
                    </p>
                  </div>
                  <Smartphone className="w-6 h-6 text-indigo-700 shrink-0" />
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Web Manifest:{' '}
                      <strong>{manifestOk === null ? 'சோதனை...' : manifestOk ? 'தயார் ✓' : 'இல்லை'}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Service Worker:{' '}
                      <strong>{swOk === null ? 'சோதனை...' : swOk ? 'இயக்கத்தில் ✓' : 'தயார்'}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <PWAInstallButton variant="card" />
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  <strong>Samsung / Android Chrome:</strong> வலது மேல் <strong>⋮ &gt; Add to Home screen &gt; Install app</strong> ·{' '}
                  <strong>iPhone Safari:</strong> <strong>Share &gt; Add to Home Screen</strong>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Primary Cloud Sync Card: Direct Google Docs (Google Document) Integration */}
      <div className="bg-white rounded-2xl border-2 border-indigo-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-indigo-700 shrink-0" />
              <span>Google Document (Google Docs) நேரடி இணைப்பு</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Apps Script இல்லாமலேயே உங்கள் Google கணக்கின் மூலம் நேரடியாக Google Document-ஐ உருவாக்கவும், படிக்கவும், தமிழ்/ஆங்கிலம்/Font வரிகளைச் சேர்க்கவும்.
            </p>
          </div>
          {hasDocsToken && (
            <button
              type="button"
              onClick={() => void onGoogleSignOut()}
              className="tap-target px-3 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          )}
        </div>

        {!hasDocsToken ? (
          <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-indigo-950 space-y-1">
              <p className="font-bold">1-Click Google Document இணைப்பு</p>
              <p className="text-indigo-800">
                உள்நுழைந்ததும் உங்கள் Google Docs-ல் புதிய ஆவணம் உருவாக்கி நேரடியாகத் தரவுகளைச் சேமிக்கலாம்.
              </p>
            </div>
            <GoogleSignInButton
              onClick={() => void handleDocsSignIn()}
              disabled={isDocBusy}
              className="shrink-0"
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate font-semibold">
                Google Docs இணைக்கப்பட்டது: {googleUserEmail || 'Google Account'}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <p className="text-xs font-bold text-slate-800">
                  புதிய Google Document உருவாக்குக:
                </p>
                <input
                  type="text"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  placeholder="Document தலைப்பு..."
                  className="tap-target w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  disabled={isDocBusy}
                  onClick={() => void handleCreateNewDoc()}
                  className="tap-target w-full rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isDocBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FilePlus2 className="w-4 h-4" />
                  )}
                  <span>புதிய Google Doc உருவாக்கு</span>
                </button>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <label
                  htmlFor="connectGoogleDocUrl"
                  className="block text-xs font-bold text-slate-800"
                >
                  அல்லது ஏற்கனவே உள்ள Google Document URL:
                </label>
                <input
                  id="connectGoogleDocUrl"
                  type="url"
                  value={docUrlInput}
                  onChange={(e) => setDocUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/document/d/.../edit"
                  className="tap-target w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-500 select-text"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isDocBusy}
                    onClick={() => void handleConnectAndReadDoc()}
                    className="tap-target rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    <span>இணை &amp; படி</span>
                  </button>
                  <a
                    href={docUrlInput || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tap-target rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <span>Doc திற</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {config.docTitle && (
              <p className="text-xs text-slate-600">
                தற்போதைய இணைந்த ஆவணம்:{' '}
                <strong className="text-indigo-900">{config.docTitle}</strong>
              </p>
            )}

            {docPreviewText && (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-950">
                    Google Document உள்ளடக்கம்:
                  </span>
                  <button
                    type="button"
                    onClick={() => onLoadTextFromDoc(docPreviewText)}
                    className="tap-target px-3 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>மாற்றியில் ஏற்று</span>
                  </button>
                </div>
                <pre className="text-xs text-slate-800 whitespace-pre-wrap max-h-40 overflow-y-auto bg-white rounded-xl border border-indigo-100 p-3">
                  {docPreviewText}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Card 3 & 4: Optional Google Sheet Connection & Code.gs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Google Sheet &amp; Apps Script இணைப்பு
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              உங்கள் கூகுள் சீட் மற்றும் Apps Script Web App URL-ஐ இணைத்து நேரடியாகத் தரவுகளை அனுப்பவும்.
            </p>
          </div>

          <div>
            <label htmlFor="modalWebAppUrl" className="block text-xs font-semibold text-slate-700 mb-1">
              Apps Script Web App URL (…/exec)
            </label>
            <input
              id="modalWebAppUrl"
              type="url"
              value={webAppUrl}
              onChange={(e) => setWebAppUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 text-sm outline-none focus:border-indigo-500 select-text"
            />
          </div>

          <div>
            <label htmlFor="modalSheetUrl" className="block text-xs font-semibold text-slate-700 mb-1">
              Google Sheet URL
            </label>
            <input
              id="modalSheetUrl"
              type="url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 text-sm outline-none focus:border-indigo-500 select-text"
            />
          </div>

          <div>
            <label htmlFor="modalSheetTabName" className="block text-xs font-semibold text-slate-700 mb-1">
              Sheet Tab பெயர் (விரும்பினால்)
            </label>
            <input
              id="modalSheetTabName"
              type="text"
              value={sheetTabName}
              onChange={(e) => setSheetTabName(e.target.value)}
              placeholder="Sheet1"
              className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 text-sm outline-none focus:border-indigo-500 select-text"
            />
          </div>

          {connectionHint && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium leading-relaxed border ${
                connectionHint.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : connectionHint.type === 'warning'
                    ? 'bg-amber-50 text-amber-900 border-amber-200'
                    : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}
            >
              {connectionHint.text}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={handleSave}
              className="tap-target rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>சேமி</span>
            </button>
            <button
              type="button"
              disabled={isTesting}
              onClick={handleTestConnection}
              className="tap-target rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{isTesting ? 'சோதனை...' : 'சேமி & சோதி'}</span>
            </button>
            <a
              href={sheetUrl || '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="tap-target rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <span>Sheet திற</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600 space-y-1 leading-relaxed">
            <p className="font-bold text-slate-800">சரியான Web App URL பெறுவது எப்படி?</p>
            <p>1. Google Sheet &gt; Extensions &gt; Apps Script திறந்து வலது பக்கம் உள்ள Code.gs-ஐ ஒட்டி Save செய்யவும்.</p>
            <p>2. <strong>Deploy &gt; New deployment &gt; Web app</strong> தேர்வு செய்யவும்.</p>
            <p>3. <strong>Who has access: Anyone</strong> எனக் கட்டாயம் மாற்றவும்.</p>
            <p>4. Deploy செய்தபின் வரும் <strong>.../exec</strong> URL-ஐ மட்டும் மேலே ஒட்டி <strong>சேமி &amp; சோதி</strong> அழுத்தவும்.</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileCode2 className="w-4 h-4 text-indigo-700" />
                <span>Google Apps Script (Code.gs)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Extensions &gt; Apps Script &gt; Deploy as Web App (Anyone)
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onCopyText(UPDATED_CODE_GS, 'முழு Code.gs குறியீடு நகலெடுக்கப்பட்டது!')
              }
              className="tap-target px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Code.gs நகலெடு</span>
            </button>
          </div>

          <div className="bg-slate-950 text-emerald-300 rounded-xl p-3.5 overflow-x-auto max-h-72">
            <pre className="text-[11px] font-mono leading-relaxed whitespace-pre select-text">
              {UPDATED_CODE_GS}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
};
