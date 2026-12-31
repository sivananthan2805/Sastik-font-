import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ClipboardList,
  FileText,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { ConverterFields, ConverterTab } from './components/ConverterTab';
import { ApplicationFormTab } from './components/ApplicationFormTab';
import { BulkTab } from './components/BulkTab';
import { SavedTab } from './components/SavedTab';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  baminiToTamil,
  buildRowPayload,
  FontColumnKey,
  FontRowPayload,
  mclMangaiToTamil,
  mclVaidhegiToTamil,
  SheetConfig,
  tamilToBamini,
  tamilToMCLMangai,
  tamilToMCLVaidhegi,
  translateBiDirectional,
} from './utils/tamilFontEngine';
import { isRunningInAndroidApk } from './utils/androidBridge';
import {
  initGoogleDocsAuth,
  signInWithGoogleDocs,
  signOutGoogleDocs,
} from './utils/googleDocsService';
import { PaperOcrResult, StructuredDocBlock } from './utils/paperOcrService';
import { VideoExportSegment } from './utils/documentExport';
import { VideoTranslationResult } from './utils/videoTranslateService';
import { ExportPrintModal } from './components/ExportPrintModal';
import { GoogleDocModal } from './components/GoogleDocModal';
import { ApkDownloadModal } from './components/ApkDownloadModal';

type AppTab = 'converter' | 'forms' | 'bulk' | 'saved';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    [index: number]: { transcript: string };
  }>;
}

const STORAGE_KEYS = {
  HISTORY: 'tmf_mobile_pwa_history_v1',
  CONFIG: 'tmf_mobile_pwa_config_v1',
};

const DEFAULT_CONFIG: SheetConfig = {
  webAppUrl: '',
  sheetUrl:
    'https://docs.google.com/spreadsheets/d/10hPgy_Hh5lNn615bWJ76F_KxaQxI27NrjWyQCJZsMAU/edit',
  sheetTabName: '',
  docUrl: '',
  docTitle: '',
};

const EMPTY_FIELDS: ConverterFields = {
  tamil: '',
  english: '',
  sakal: '',
  mangai: '',
  vaidhegi: '',
  bamini: '',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('converter');
  const [fields, setFields] = useState<ConverterFields>(EMPTY_FIELDS);
  const [displayMode, setDisplayMode] = useState<'preview' | 'raw'>('preview');
  const [fallbackSim, setFallbackSim] = useState(false);
  const [translationStatus, setTranslationStatus] = useState('English ↔ Tamil Auto Sync');
  const [voiceStatusLabel, setVoiceStatusLabel] = useState('Voice: தயார் (ta-IN)');
  const [isListening, setIsListening] = useState(false);

  const [banner, setBanner] = useState<{
    message: string;
    type: 'info' | 'success' | 'warning' | 'error';
  } | null>(null);
  const [converterExportModal, setConverterExportModal] = useState<{
    mode: 'word' | 'print';
    rows: FontRowPayload[];
    structuredBlocks?: StructuredDocBlock[];
    videoSegments?: VideoExportSegment[];
    title?: string;
    filenameBase?: string;
    defaultSelectedFields?: Array<'tamil' | 'english' | 'sakalBharati' | 'mclMangai' | 'mclVaidhegi' | 'bamini'>;
  } | null>(null);
  const [lastOcrBlocks, setLastOcrBlocks] = useState<StructuredDocBlock[] | undefined>(undefined);
  const [lastVideoSegments, setLastVideoSegments] = useState<VideoExportSegment[] | undefined>(
    undefined
  );
  const [googleUserEmail, setGoogleUserEmail] = useState<string | null>(null);
  const [hasDocsToken, setHasDocsToken] = useState(false);
  const [docModalRows, setDocModalRows] = useState<FontRowPayload[] | null>(null);

  const dedupeHistoryItems = useCallback((items: FontRowPayload[]): FontRowPayload[] => {
    const seen = new Set<string>();
    const result: FontRowPayload[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push(item);
    }
    return result;
  }, []);

  const [historyItems, setHistoryItems] = useState<FontRowPayload[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (!Array.isArray(parsed)) return [];
      const seen = new Set<string>();
      return (parsed as FontRowPayload[]).filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const id = String(item.id || '').trim();
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    } catch {
      return [];
    }
  });

  const prependHistoryItems = useCallback(
    (incoming: FontRowPayload[]) => {
      if (incoming.length === 0) return;
      setHistoryItems((prev) => dedupeHistoryItems([...incoming, ...prev]));
    },
    [dedupeHistoryItems]
  );

  const [sheetConfig, setSheetConfig] = useState<SheetConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (raw) {
        return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<SheetConfig>) };
      }
    } catch {
      // fallback to default
    }
    return DEFAULT_CONFIG;
  });

  const [isApkModalOpen, setIsApkModalOpen] = useState(false);

  const translateTimerRef = useRef<number | null>(null);
  const translateRequestIdRef = useRef(0);
  const recognizerRef = useRef<SpeechRecognitionInstance | null>(null);
  const voicePrefixRef = useRef('');

  useEffect(() => {
    document.body.classList.remove('mode-font-preview', 'mode-raw-code');
    document.body.classList.add(displayMode === 'raw' ? 'mode-raw-code' : 'mode-font-preview');
  }, [displayMode]);

  useEffect(() => {
    document.body.classList.toggle('fallback-sim', fallbackSim);
  }, [fallbackSim]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(historyItems));
  }, [historyItems]);

  useEffect(() => {
    return initGoogleDocsAuth(({ user, hasToken }) => {
      setGoogleUserEmail(user?.email || user?.displayName || null);
      setHasDocsToken(hasToken);
    });
  }, []);

  const showBanner = useCallback(
    (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      setBanner({ message, type });
    },
    []
  );

  const copyTextSafe = useCallback(
    async (text: string, message = 'நகலெடுக்கப்பட்டது!', htmlContent?: string) => {
      if (!text) {
        showBanner(message.includes('WhatsApp') ? message : 'நகலெடுக்க எந்த உரையும் இல்லை.', 'warning');
        return;
      }
      if (htmlContent && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && window.isSecureContext) {
        try {
          const item = new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([htmlContent], { type: 'text/html' }),
          });
          await navigator.clipboard.write([item]);
          showBanner(message, 'success');
          return;
        } catch {
          // Fall back to plain text clipboard below
        }
      }
      if (window.AndroidApkBridge?.copyText) {
        try {
          window.AndroidApkBridge.copyText(text);
          showBanner(message, 'success');
          return;
        } catch {
          // Fallback to Web Clipboard
        }
      }
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          showBanner(message, 'success');
          return;
        }
      } catch {
        // Fallback below
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showBanner(message, 'success');
      } catch {
        showBanner('நகலெடுக்க முடியவில்லை.', 'error');
      } finally {
        document.body.removeChild(ta);
      }
    },
    [showBanner]
  );

  const applyTamilToFields = useCallback(
    (tamilStr: string, keepKey?: FontColumnKey, overrideRawValue?: string) => {
      setFields((prev) => ({
        tamil: keepKey === 'tamil' && overrideRawValue !== undefined ? overrideRawValue : tamilStr,
        english: prev.english,
        sakal: keepKey === 'sakal' && overrideRawValue !== undefined ? overrideRawValue : tamilStr,
        mangai:
          keepKey === 'mangai' && overrideRawValue !== undefined
            ? overrideRawValue
            : tamilToMCLMangai(tamilStr),
        vaidhegi:
          keepKey === 'vaidhegi' && overrideRawValue !== undefined
            ? overrideRawValue
            : tamilToMCLVaidhegi(tamilStr),
        bamini:
          keepKey === 'bamini' && overrideRawValue !== undefined
            ? overrideRawValue
            : tamilToBamini(tamilStr),
      }));
    },
    []
  );

  const triggerTranslation = useCallback(
    (text: string, fromLang: 'ta' | 'en', toLang: 'ta' | 'en', immediate = false) => {
      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
      }

      const reqId = ++translateRequestIdRef.current;
      const trimmed = text.trim();
      if (!trimmed) {
        if (toLang === 'en') {
          setFields((prev) => ({ ...prev, english: '' }));
        }
        setTranslationStatus('English ↔ Tamil Auto Sync');
        return;
      }

      setTranslationStatus('மொழிபெயர்க்கிறது...');
      const runTranslate = async () => {
        const translated = await translateBiDirectional(trimmed, fromLang, toLang);
        if (reqId !== translateRequestIdRef.current) return;
        if (translated) {
          if (toLang === 'en') {
            setFields((prev) => ({ ...prev, english: translated }));
          } else {
            applyTamilToFields(translated);
          }
          setTranslationStatus('மொழிபெயர்ப்பு தயார்');
        } else {
          setTranslationStatus('ஆஃப்லைன் / கைமுறை');
        }
      };

      if (immediate) {
        void runTranslate();
      } else {
        translateTimerRef.current = window.setTimeout(() => {
          void runTranslate();
        }, 250);
      }
    },
    [applyTamilToFields]
  );

  const handleTranslateNow = useCallback(() => {
    const tamilText = fields.tamil.trim();
    const englishText = fields.english.trim();
    if (tamilText) {
      triggerTranslation(tamilText, 'ta', 'en', true);
    } else if (englishText) {
      triggerTranslation(englishText, 'en', 'ta', true);
    } else {
      showBanner('மொழிபெயர்க்க முதலில் தமிழ் அல்லது ஆங்கில உரையை உள்ளிடவும்.', 'warning');
    }
  }, [fields.english, fields.tamil, showBanner, triggerTranslation]);

  const handleFieldChange = useCallback(
    (key: FontColumnKey, value: string) => {
      if (!value.trim()) {
        setFields(EMPTY_FIELDS);
        setTranslationStatus('English ↔ Tamil Auto Sync');
        return;
      }

      switch (key) {
        case 'tamil':
          applyTamilToFields(value, 'tamil', value);
          triggerTranslation(value, 'ta', 'en');
          break;
        case 'sakal':
          applyTamilToFields(value, 'sakal', value);
          triggerTranslation(value, 'ta', 'en');
          break;
        case 'mangai': {
          const decoded = mclMangaiToTamil(value);
          applyTamilToFields(decoded, 'mangai', value);
          triggerTranslation(decoded, 'ta', 'en');
          break;
        }
        case 'vaidhegi': {
          const decoded = mclVaidhegiToTamil(value);
          applyTamilToFields(decoded, 'vaidhegi', value);
          triggerTranslation(decoded, 'ta', 'en');
          break;
        }
        case 'bamini': {
          const decoded = baminiToTamil(value);
          applyTamilToFields(decoded, 'bamini', value);
          triggerTranslation(decoded, 'ta', 'en');
          break;
        }
        case 'english':
          setFields((prev) => ({ ...prev, english: value }));
          triggerTranslation(value, 'en', 'ta');
          break;
      }
    },
    [applyTamilToFields, triggerTranslation]
  );

  const handleClearAll = useCallback(() => {
    setFields(EMPTY_FIELDS);
    setLastOcrBlocks(undefined);
    setLastVideoSegments(undefined);
    setTranslationStatus('English ↔ Tamil Auto Sync');
    showBanner('அனைத்துக் கட்டங்களும் காலி செய்யப்பட்டன.', 'info');
  }, [showBanner]);

  const handleSpeakTamil = useCallback(() => {
    const text = fields.tamil.trim();
    if (!text) {
      showBanner('வாசிப்பதற்குத் தமிழ் வார்த்தைகளை உள்ளிடவும்.', 'warning');
      return;
    }
    if (window.AndroidApkBridge?.speakTamil) {
      window.AndroidApkBridge.speakTamil(text);
      return;
    }
    if (!('speechSynthesis' in window)) {
      showBanner('இந்த உலாவியில் வாசிப்பு ஆதரவு இல்லை.', 'warning');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ta-IN';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }, [fields.tamil, showBanner]);

  // Register Android Native Voice Callback + Browser SpeechRecognition (ta-IN)
  useEffect(() => {
    window.__onAndroidVoiceResult = (spokenText: string) => {
      const clean = (spokenText || '').trim();
      if (!clean) return;
      const base = voicePrefixRef.current;
      const merged = `${base}${clean}`.trim();
      voicePrefixRef.current = '';
      applyTamilToFields(merged);
      triggerTranslation(merged, 'ta', 'en');
      showBanner('குரல் உரை மாற்றப்பட்டது!', 'success');
    };

    if (window.AndroidApkBridge?.startTamilVoice) {
      setVoiceStatusLabel('Voice: Android தமிழ் மைக் தயார் (ta-IN)');
      return () => {
        delete window.__onAndroidVoiceResult;
      };
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceStatusLabel('Voice Typing: Chrome உலாவி தேவை');
      return () => {
        delete window.__onAndroidVoiceResult;
      };
    }

    const rec = new SpeechRec();
    rec.lang = 'ta-IN';
    rec.interimResults = true;
    rec.continuous = true;

    rec.onstart = () => {
      setIsListening(true);
      setVoiceStatusLabel('கேட்கிறது... தமிழில் பேசுங்கள்');
    };

    rec.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const txt = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalChunk += `${txt} `;
        else interimChunk += txt;
      }

      const base = voicePrefixRef.current;
      const merged = `${base}${finalChunk}${interimChunk}`.trim();
      applyTamilToFields(merged);

      if (finalChunk.trim()) {
        voicePrefixRef.current = `${base}${finalChunk}`;
        triggerTranslation(merged, 'ta', 'en');
      }
    };

    rec.onerror = (e) => {
      setVoiceStatusLabel(`Voice பிழை: ${e.error}`);
      showBanner(`மைக் பிழை (${e.error}). அனுமதியைச் சரிபார்க்கவும்.`, 'warning');
    };

    rec.onend = () => {
      setIsListening(false);
      setVoiceStatusLabel('Voice: தயார் (ta-IN)');
      voicePrefixRef.current = '';
    };

    recognizerRef.current = rec;
    return () => {
      delete window.__onAndroidVoiceResult;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    };
  }, [applyTamilToFields, showBanner, triggerTranslation]);

  const toggleVoiceMic = () => {
    setActiveTab('converter');
    if (window.AndroidApkBridge?.startTamilVoice) {
      const existing = fields.tamil.trim();
      voicePrefixRef.current = existing ? `${existing} ` : '';
      window.AndroidApkBridge.startTamilVoice();
      return;
    }

    const rec = recognizerRef.current;
    if (!rec) {
      showBanner('உங்கள் உலாவியில் Voice Typing இல்லை. Android Chrome அல்லது APK பயன்படுத்தவும்.', 'warning');
      return;
    }
    if (isListening) {
      rec.stop();
    } else {
      const existing = fields.tamil.trim();
      voicePrefixRef.current = existing ? `${existing} ` : '';
      try {
        rec.start();
      } catch {
        rec.stop();
      }
    }
  };

  const sendRowsToGoogleSheet = useCallback(
    async (rows: FontRowPayload[]) => {
      if (!Array.isArray(rows) || rows.length === 0) {
        showBanner('அனுப்புவதற்குத் தரவுகள் இல்லை.', 'warning');
        return;
      }
      const cleanUrl = (sheetConfig.webAppUrl || '').replace(/\s+/g, '');
      if (!cleanUrl) {
        showBanner(
          'பதிவு மொபைலில் சேமிக்கப்பட்டது! Google Sheet Web App URL அமைக்கப்படவில்லை.',
          'warning'
        );
        return;
      }
      if (!cleanUrl.includes('/exec')) {
        showBanner(
          'தவறான Web App URL! Apps Script-ல் Deploy > Web App செய்து கிடைக்கும் ".../exec" URL-ஐ இணைக்கவும்.',
          'error'
        );
        return;
      }

      showBanner(`${rows.length} வரி(கள்) Google Sheet-க்கு அனுப்பப்படுகின்றன...`, 'info');
      const reqBody = {
        sheetTabName: sheetConfig.sheetTabName || '',
        rows,
      };
      const payload = JSON.stringify(reqBody);

      if (!isRunningInAndroidApk()) {
        try {
          const proxyResp = await fetch('/api/apps-script', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: cleanUrl, method: 'POST', payload: reqBody }),
          });
          if (proxyResp.ok) {
            const data = (await proxyResp.json()) as {
              ok?: boolean;
              body?: string;
              error?: string;
            };
            if (!data.ok) {
              showBanner(data.error || 'Apps Script இணைப்புப் பிழை.', 'error');
              return;
            }
            try {
              const inner = JSON.parse(data.body || '{}') as { ok?: boolean; error?: string };
              if (inner && inner.ok === false) {
                showBanner(`Apps Script பிழை: ${inner.error || 'Unknown error'}`, 'error');
                return;
              }
            } catch {
              // ignore non-JSON body
            }
            showBanner(`${rows.length} வரி(கள்) Google Sheet-க்கு அனுப்பப்பட்டன!`, 'success');
            return;
          }
        } catch {
          // Fall through to direct browser fetch
        }
      }

      try {
        // Use text/plain to prevent CORS OPTIONS preflight (Apps Script Web Apps reject OPTIONS)
        const resp = await fetch(cleanUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: payload,
        });
        const text = await resp.text();
        if (text.includes('ServiceLogin') || text.includes('accounts.google.com')) {
          showBanner(
            'Apps Script அனுமதி "Only myself" என உள்ளது! Deploy > Who has access: "Anyone" என மாற்றவும்.',
            'error'
          );
          return;
        }
        try {
          const json = JSON.parse(text) as { ok?: boolean; error?: string };
          if (json && json.ok === false) {
            showBanner(`Apps Script பிழை: ${json.error || 'Unknown error'}`, 'error');
            return;
          }
        } catch {
          // Non-JSON success text
        }
        showBanner(`${rows.length} வரி(கள்) Google Sheet-க்கு அனுப்பப்பட்டன!`, 'success');
      } catch {
        // Retry with no-cors in case browser/WebView blocks cross-origin redirect response reading
        try {
          await fetch(cleanUrl, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: payload,
          });
          showBanner(`${rows.length} வரி(கள்) Google Sheet-க்கு அனுப்பப்பட்டன!`, 'success');
        } catch (err2) {
          const msg = err2 instanceof Error ? err2.message : 'Network error';
          showBanner(`Google Sheet பிழை: ${msg}`, 'error');
        }
      }
    },
    [sheetConfig, showBanner]
  );

  const handleGoogleSignIn = useCallback(async () => {
    const res = await signInWithGoogleDocs();
    setGoogleUserEmail(res.user.email || res.user.displayName || null);
    setHasDocsToken(true);
    return res.accessToken;
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    await signOutGoogleDocs();
    setGoogleUserEmail(null);
    setHasDocsToken(false);
    showBanner('Google கணக்கிலிருந்து வெளியேறினீர்கள்.', 'info');
  }, [showBanner]);

  const openGoogleDocWithRows = useCallback(
    (rows: FontRowPayload[]) => {
      if (!Array.isArray(rows) || rows.length === 0) {
        showBanner('Google Document-ல் சேர்க்கத் தரவுகள் இல்லை.', 'warning');
        return;
      }
      setDocModalRows(rows);
    },
    [showBanner]
  );

  const handleSaveToHistory = () => {
    const row = buildRowPayload(fields.tamil, fields.english);
    if (!row.tamil && !row.english) {
      showBanner('சேமிப்பதற்கு முன்பு வார்த்தையை உள்ளிடவும்.', 'warning');
      return;
    }
    prependHistoryItems([row]);
    showBanner('பதிவு சேமிக்கப்பட்டது!', 'success');
  };

  const handlePushCurrent = async () => {
    const row = buildRowPayload(fields.tamil, fields.english);
    if (!row.tamil && !row.english) {
      showBanner('முதலில் வார்த்தை அல்லது வாக்கியத்தை உள்ளிடவும்.', 'warning');
      return;
    }
    prependHistoryItems([row]);
    openGoogleDocWithRows([row]);
  };

  const handleExportCurrentWord = () => {
    const row = buildRowPayload(fields.tamil, fields.english);
    if (!row.tamil && !row.english && !row.mclMangai && !row.bamini) {
      showBanner('Word கோப்பாகச் சேமிக்க முதலில் உரையை உள்ளிடவும்.', 'warning');
      return;
    }
    setConverterExportModal({
      mode: 'word',
      rows: [row],
      structuredBlocks: lastOcrBlocks,
      videoSegments: lastVideoSegments,
      title: lastVideoSegments
        ? 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு'
        : lastOcrBlocks
          ? 'சஷ்டிக் font — பேப்பர் ஆவணம் (அதே வடிவம்)'
          : undefined,
      filenameBase: lastVideoSegments
        ? 'Sashtik-Video-Translation'
        : lastOcrBlocks
          ? 'Sashtik-Paper-Layout'
          : 'Sashtik-Font-Tamil',
    });
  };

  const handlePrintCurrent = () => {
    const row = buildRowPayload(fields.tamil, fields.english);
    if (!row.tamil && !row.english && !row.mclMangai && !row.bamini) {
      showBanner('பிரிண்ட் செய்ய முதலில் உரையை உள்ளிடவும்.', 'warning');
      return;
    }
    setConverterExportModal({
      mode: 'print',
      rows: [row],
      structuredBlocks: lastOcrBlocks,
      videoSegments: lastVideoSegments,
      title: lastVideoSegments
        ? 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு'
        : lastOcrBlocks
          ? 'சஷ்டிக் font — பேப்பர் ஆவணம் (அதே வடிவம்)'
          : undefined,
      filenameBase: lastVideoSegments
        ? 'Sashtik-Video-Translation'
        : lastOcrBlocks
          ? 'Sashtik-Paper-Layout'
          : 'Sashtik-Font-Tamil',
    });
  };

  const handleBulkRowsConvertedAndPush = async (rows: FontRowPayload[]) => {
    prependHistoryItems(rows);
    openGoogleDocWithRows(rows);
  };

  const handlePaperOcrResult = useCallback(
    (result: PaperOcrResult) => {
      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
      }
      translateRequestIdRef.current += 1;
      setLastOcrBlocks(result.structuredBlocks?.length ? result.structuredBlocks : undefined);
      setLastVideoSegments(undefined);

      if (result.detectedLanguage === 'en') {
        const en = (result.extractedText || result.englishText).trim();
        const ta = result.tamilText.trim();
        setFields({
          tamil: ta,
          english: en,
          sakal: ta,
          mangai: tamilToMCLMangai(ta),
          vaidhegi: tamilToMCLVaidhegi(ta),
          bamini: tamilToBamini(ta),
        });
        if (!ta && en) {
          triggerTranslation(en, 'en', 'ta', true);
        } else {
          setTranslationStatus('பேப்பர்: English → தமிழ்');
        }
        showBanner(
          'பேப்பரில் ஆங்கில எழுத்துக்கள் கண்டறியப்பட்டு அதே வடிவமைப்பில் Word & அனைத்து Font-களிலும் உருவாக்கப்பட்டன!',
          'success'
        );
        return;
      }

      const ta = (result.tamilText || result.extractedText).trim();
      const en = result.englishText.trim();
      setFields({
        tamil: ta,
        english: en,
        sakal: ta,
        mangai: tamilToMCLMangai(ta),
        vaidhegi: tamilToMCLVaidhegi(ta),
        bamini: tamilToBamini(ta),
      });
      if (!en && ta) {
        triggerTranslation(ta, 'ta', 'en', true);
      } else {
        setTranslationStatus('பேப்பர்: தமிழ் → English');
      }
      showBanner(
        result.detectedLanguage === 'mixed'
          ? 'பேப்பரில் தமிழ் & ஆங்கில எழுத்துக்கள் கண்டறியப்பட்டு அதே வடிவமைப்பில் உருவாக்கப்பட்டன!'
          : 'பேப்பரில் தமிழ் எழுத்துக்கள் கண்டறியப்பட்டு அதே வடிவமைப்பில் அனைத்து Font-களிலும் உருவாக்கப்பட்டன!',
        'success'
      );
    },
    [showBanner, triggerTranslation]
  );

  const handleOpenStructuredExport = useCallback((result: PaperOcrResult) => {
    const blocks =
      result.structuredBlocks?.length > 0
        ? result.structuredBlocks
        : [
            {
              blockType: 'paragraph' as const,
              align: 'left' as const,
              tamilText: result.tamilText || result.extractedText,
              englishText: result.englishText || result.extractedText,
            },
          ];
    const row = buildRowPayload(
      result.tamilText || result.extractedText,
      result.englishText || result.extractedText
    );
    setConverterExportModal({
      mode: 'word',
      rows: [row],
      structuredBlocks: blocks,
      title: result.documentTitle || 'சஷ்டிக் font — பேப்பர் ஆவணம் (அதே வடிவம்)',
      filenameBase: 'Sashtik-Paper-Layout-AllFonts',
    });
  }, []);

  const handleVideoResult = useCallback(
    (result: VideoTranslationResult) => {
      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
      }
      translateRequestIdRef.current += 1;
      setLastOcrBlocks(undefined);
      setLastVideoSegments(result.segments);

      const ta = result.plainTamil || result.combinedTamil || result.plainEnglish || result.combinedEnglish;
      const en = result.plainEnglish || result.combinedEnglish || ta;
      setFields({
        tamil: ta,
        english: en,
        sakal: ta,
        mangai: tamilToMCLMangai(ta),
        vaidhegi: tamilToMCLVaidhegi(ta),
        bamini: tamilToBamini(ta),
      });
      const isAudio = result.mediaKind === 'audio';
      setTranslationStatus(
        `${isAudio ? 'ஆடியோ' : 'வீடியோ'}: ${result.segments.length} வாக்கியங்கள்`
      );
      showBanner(
        isAudio
          ? `ஆடியோவில் உள்ள ${result.segments.length} வாக்கியங்களும் வார்த்தைகளாக மாற்றப்பட்டு அனைத்து Font-களிலும் உருவாக்கப்பட்டன!`
          : `வீடியோவில் உள்ள ${result.segments.length} வாக்கியங்களும் அதே வடிவத்தில் மொழிபெயர்க்கப்பட்டு அனைத்து Font-களிலும் உருவாக்கப்பட்டன!`,
        'success'
      );
    },
    [showBanner]
  );

  const handleOpenVideoExportModal = useCallback((result: VideoTranslationResult) => {
    const isAudio = result.mediaKind === 'audio';
    setConverterExportModal({
      mode: 'word',
      rows: result.segments.map((s) => s.rowPayload),
      videoSegments: result.segments,
      title:
        result.videoTitle ||
        (isAudio
          ? 'சஷ்டிக் font — ஆடியோ எழுத்துக்கள்'
          : 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு'),
      filenameBase: isAudio
        ? 'Sashtik-Audio-Words-AllFonts'
        : 'Sashtik-Video-Translation-AllFonts',
    });
  }, []);

  const handleLoadFromHistory = (item: FontRowPayload) => {
    setFields({
      tamil: item.tamil || '',
      english: item.english || '',
      sakal: item.sakalBharati || '',
      mangai: item.mclMangai || '',
      vaidhegi: item.mclVaidhegi || '',
      bamini: item.bamini || '',
    });
    setActiveTab('converter');
    showBanner('பதிவு மாற்றியில் ஏற்றப்பட்டது!', 'info');
  };

  const bannerColors = {
    info: 'bg-indigo-50 text-indigo-950 border-indigo-200',
    success: 'bg-emerald-50 text-emerald-950 border-emerald-200',
    warning: 'bg-amber-50 text-amber-950 border-amber-200',
    error: 'bg-rose-50 text-rose-950 border-rose-200',
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Compact Sticky Mobile Top App Bar (<= 56px, single row) */}
      <header className="bg-indigo-800 text-white sticky top-0 z-30 border-b border-indigo-700/80 no-print">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="சஷ்டிக் font"
              className="w-8 h-8 rounded-lg object-cover shrink-0 ring-1 ring-white/25"
            />
            <span className="text-sm sm:text-base font-bold truncate whitespace-nowrap">
              சஷ்டிக் font
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-indigo-100">
            <button
              type="button"
              onClick={() => setActiveTab('converter')}
              className={`hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'converter' ? 'text-white underline underline-offset-4' : ''
              }`}
            >
              மாற்றி
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('forms')}
              className={`hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'forms' ? 'text-white underline underline-offset-4' : ''
              }`}
            >
              விண்ணப்பம்
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bulk')}
              className={`hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'bulk' ? 'text-white underline underline-offset-4' : ''
              }`}
            >
              மொத்தமாக
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                activeTab === 'saved' ? 'text-white underline underline-offset-4' : ''
              }`}
            >
              சேமிப்பு ({historyItems.length})
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isRunningInAndroidApk() && (
              <button
                type="button"
                onClick={() => setIsApkModalOpen(true)}
                className="tap-target px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>APK ↓</span>
              </button>
            )}
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={handlePushCurrent}
              className="tap-target px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Doc</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification Banner */}
      {banner && (
        <div className="max-w-6xl w-full mx-auto px-4 pt-3 no-print">
          <div
            role="status"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border ${
              bannerColors[banner.type]
            }`}
          >
            <span className="leading-snug">{banner.message}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Close notification"
              className="tap-target px-2 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4 space-y-4">
        {activeTab === 'converter' && (
          <ConverterTab
            fields={fields}
            onFieldChange={handleFieldChange}
            onClearAll={handleClearAll}
            onSpeakTamil={handleSpeakTamil}
            onTranslateNow={handleTranslateNow}
            onCopyText={copyTextSafe}
            onSaveToHistory={handleSaveToHistory}
            onPushCurrentToSheet={handlePushCurrent}
            onExportWord={handleExportCurrentWord}
            onPrint={handlePrintCurrent}
            onPaperOcrResult={handlePaperOcrResult}
            onOpenStructuredExport={handleOpenStructuredExport}
            onVideoResult={handleVideoResult}
            onPushVideoToDoc={(rows) => openGoogleDocWithRows(rows)}
            onOpenVideoExportModal={handleOpenVideoExportModal}
            onNotify={showBanner}
            voiceStatusLabel={voiceStatusLabel}
            translationStatus={translationStatus}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            fallbackSim={fallbackSim}
            onFallbackSimChange={setFallbackSim}
          />
        )}

        {activeTab === 'forms' && (
          <ApplicationFormTab
            onExportWord={(filledBlocks, rowPayload, title, englishOnly) => {
              prependHistoryItems([rowPayload]);
              setConverterExportModal({
                mode: 'word',
                rows: [rowPayload],
                structuredBlocks: filledBlocks,
                title,
                filenameBase: englishOnly ? 'Sashtik-Application-Form-English' : 'Sashtik-Application-Form',
                defaultSelectedFields: englishOnly ? ['english'] : undefined,
              });
            }}
            onPrintOrPdf={(filledBlocks, rowPayload, title, englishOnly) => {
              prependHistoryItems([rowPayload]);
              setConverterExportModal({
                mode: 'print',
                rows: [rowPayload],
                structuredBlocks: filledBlocks,
                title,
                filenameBase: englishOnly ? 'Sashtik-Application-Form-English' : 'Sashtik-Application-Form',
                defaultSelectedFields: englishOnly ? ['english'] : undefined,
              });
            }}
            onPushToDoc={(rowPayload) => {
              prependHistoryItems([rowPayload]);
              openGoogleDocWithRows([rowPayload]);
            }}
            onLoadToConverter={(rowPayload) => {
              prependHistoryItems([rowPayload]);
              setLastOcrBlocks(undefined);
              setLastVideoSegments(undefined);
              setFields({
                tamil: rowPayload.tamil || '',
                english: rowPayload.english || '',
                sakal: rowPayload.sakalBharati || '',
                mangai: rowPayload.mclMangai || '',
                vaidhegi: rowPayload.mclVaidhegi || '',
                bamini: rowPayload.bamini || '',
              });
              setTranslationStatus('விண்ணப்பம் → அனைத்து Font-கள்');
              setActiveTab('converter');
              showBanner('பூர்த்தி செய்த விண்ணப்பம் மாற்றியில் ஏற்றப்பட்டு சேமிக்கப்பட்டது!', 'success');
            }}
            onCopyText={copyTextSafe}
            onNotify={showBanner}
          />
        )}

        {activeTab === 'bulk' && (
          <BulkTab
            onCopyText={copyTextSafe}
            onNotify={showBanner}
            onBulkRowsConvertedAndPush={handleBulkRowsConvertedAndPush}
          />
        )}

        {activeTab === 'saved' && (
          <SavedTab
            items={historyItems}
            onLoadItem={handleLoadFromHistory}
            onRemoveItem={(id) => {
              setHistoryItems((prev) => prev.filter((x) => x.id !== id));
              showBanner('பதிவு நீக்கப்பட்டது.', 'info');
            }}
            onClearAll={() => {
              if (historyItems.length === 0) return;
              setHistoryItems([]);
              showBanner('சேமிப்புப் பட்டியல் காலி செய்யப்பட்டது.', 'info');
            }}
            onCopyText={copyTextSafe}
            onPushAllToSheet={(rows) => openGoogleDocWithRows(rows)}
            onNotify={showBanner}
          />
        )}
      </main>

      <OfflineIndicator />

      <ExportPrintModal
        isOpen={converterExportModal !== null}
        initialMode={converterExportModal?.mode ?? 'word'}
        title={converterExportModal?.title || 'சஷ்டிக் font — தமிழ் & ஆங்கிலம்'}
        filenameBase={converterExportModal?.filenameBase || 'Sashtik-Font-Tamil'}
        rows={converterExportModal?.rows ?? []}
        structuredBlocks={converterExportModal?.structuredBlocks}
        videoSegments={converterExportModal?.videoSegments}
        defaultSelectedFields={converterExportModal?.defaultSelectedFields}
        onClose={() => setConverterExportModal(null)}
        onNotify={showBanner}
      />

      <GoogleDocModal
        isOpen={docModalRows !== null}
        rows={docModalRows ?? []}
        docUrl={sheetConfig.docUrl || ''}
        docTitle={sheetConfig.docTitle || ''}
        userEmail={googleUserEmail}
        hasToken={hasDocsToken}
        onSignIn={handleGoogleSignIn}
        onSignOut={handleGoogleSignOut}
        onUpdateDocConfig={(nextUrl, nextTitle) => {
          const next = { ...sheetConfig, docUrl: nextUrl, docTitle: nextTitle };
          setSheetConfig(next);
          localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(next));
        }}
        onSendToSheet={
          sheetConfig.webAppUrl
            ? () => sendRowsToGoogleSheet(docModalRows ?? [])
            : undefined
        }
        onClose={() => setDocModalRows(null)}
        onNotify={showBanner}
      />

      <ApkDownloadModal
        isOpen={isApkModalOpen}
        onClose={() => setIsApkModalOpen(false)}
        onCopyText={copyTextSafe}
        onNotify={showBanner}
      />

      {/* Floating Tamil Voice Mic Button */}
      <button
        type="button"
        onClick={toggleVoiceMic}
        aria-label="தமிழ் குரல் தட்டச்சு மைக்"
        className={`no-print fixed right-4 bottom-20 z-40 h-13 px-4 rounded-full text-white font-bold shadow-lg flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
          isListening ? 'mic-listening bg-rose-700' : 'bg-rose-600 hover:bg-rose-700'
        }`}
      >
        {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        <span className="text-xs sm:text-sm">{isListening ? 'நிறுத்து' : 'தமிழ் பேசு'}</span>
      </button>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 bottom-nav-safe">
        <div className="grid grid-cols-4 gap-1 px-1.5 pt-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('converter')}
            className={`tap-target rounded-xl flex flex-col items-center justify-center py-1 transition cursor-pointer ${
              activeTab === 'converter'
                ? 'text-indigo-700 bg-indigo-50 font-bold'
                : 'text-slate-600 hover:bg-slate-50 font-medium'
            }`}
          >
            <RefreshCw className="w-5 h-5" />
            <span className="text-[11px] mt-1 whitespace-nowrap">மாற்றி</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('forms')}
            className={`tap-target rounded-xl flex flex-col items-center justify-center py-1 transition cursor-pointer ${
              activeTab === 'forms'
                ? 'text-indigo-700 bg-indigo-50 font-bold'
                : 'text-slate-600 hover:bg-slate-50 font-medium'
            }`}
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-[11px] mt-1 whitespace-nowrap">விண்ணப்பம்</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bulk')}
            className={`tap-target rounded-xl flex flex-col items-center justify-center py-1 transition cursor-pointer ${
              activeTab === 'bulk'
                ? 'text-indigo-700 bg-indigo-50 font-bold'
                : 'text-slate-600 hover:bg-slate-50 font-medium'
            }`}
          >
            <FileText className="w-5 h-5" />
            <span className="text-[11px] mt-1 whitespace-nowrap">மொத்தமாக</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`tap-target rounded-xl flex flex-col items-center justify-center py-1 transition cursor-pointer ${
              activeTab === 'saved'
                ? 'text-indigo-700 bg-indigo-50 font-bold'
                : 'text-slate-600 hover:bg-slate-50 font-medium'
            }`}
          >
            <Bookmark className="w-5 h-5" />
            <span className="text-[11px] mt-1 whitespace-nowrap tabular-nums">
              சேமிப்பு{historyItems.length > 0 ? ` (${historyItems.length})` : ''}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
