import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Eraser,
  FileDown,
  FileText,
  FileUp,
  Languages,
  Link2,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  Plus,
  PlusCircle,
  Printer,
  Save,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import {
  analyzeApplicationFormFile,
  ApplicationField,
  ApplicationTemplate,
  applyTemplateEdit,
  buildEnglishValuesWithDefaults,
  BUILTIN_APPLICATION_TEMPLATES,
  createManualApplicationTemplate,
  EMPTY_USER_PROFILE,
  FormFieldType,
  FormProfileHint,
  hasUntranslatedTamilValue,
  loadCustomTemplates,
  loadEditedBuiltinTemplates,
  loadHiddenBuiltinTemplateIds,
  loadUserFormProfile,
  ManualFormFieldDraft,
  renderCombinedApplications,
  resolveBilingualValues,
  saveCustomTemplates,
  saveEditedBuiltinTemplates,
  saveHiddenBuiltinTemplateIds,
  saveUserFormProfile,
  UserFormProfile,
} from '../utils/applicationFormEngine';
import { StructuredDocBlock } from '../utils/paperOcrService';
import {
  buildLegacyClipboardHtml,
  FontRowPayload,
  LegacyFontTarget,
  tamilToBamini,
  tamilToMCLMangai,
  tamilToMCLVaidhegi,
} from '../utils/tamilFontEngine';
import { LegacyMixedText } from './LegacyMixedText';

type PreviewFontKey =
  | 'tamil'
  | 'english'
  | 'sakalBharati'
  | 'mclMangai'
  | 'mclVaidhegi'
  | 'bamini';

const PREVIEW_FONT_TABS: Array<{
  key: PreviewFontKey;
  label: string;
  cssClass: string;
}> = [
  { key: 'tamil', label: 'தமிழ் (Unicode)', cssClass: '' },
  { key: 'english', label: 'English', cssClass: '' },
  { key: 'sakalBharati', label: 'Sakal Bharati', cssClass: 'font-sakal-bharati' },
  { key: 'mclMangai', label: 'MCL Mangai', cssClass: 'font-mcl-mangai' },
  { key: 'mclVaidhegi', label: 'MCL Vaidehi', cssClass: 'font-mcl-vaidhegi' },
  { key: 'bamini', label: 'Bamini', cssClass: 'font-bamini' },
];

interface FieldSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ApplicationFormTabProps {
  onExportWord: (
    blocks: StructuredDocBlock[],
    rowPayload: FontRowPayload,
    title: string,
    englishOnly?: boolean
  ) => void;
  onPrintOrPdf: (
    blocks: StructuredDocBlock[],
    rowPayload: FontRowPayload,
    title: string,
    englishOnly?: boolean
  ) => void;
  onPushToDoc: (rowPayload: FontRowPayload) => void;
  onLoadToConverter: (rowPayload: FontRowPayload) => void;
  onCopyText: (text: string, label: string, htmlContent?: string) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

function buildInitialValues(fields: ApplicationField[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const f of fields) {
    next[f.key] = f.defaultValue || '';
  }
  return next;
}

function getTodayFormatted(): string {
  try {
    return new Date().toLocaleDateString('en-IN');
  } catch {
    return '';
  }
}

export const ApplicationFormTab: React.FC<ApplicationFormTabProps> = ({
  onExportWord,
  onPrintOrPdf,
  onPushToDoc,
  onLoadToConverter,
  onCopyText,
  onNotify,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<FieldSpeechRecognition | null>(null);
  const templateSelectorBoxRef = useRef<HTMLDivElement | null>(null);

  const [customTemplates, setCustomTemplates] = useState<ApplicationTemplate[]>(() =>
    loadCustomTemplates()
  );
  const [hiddenBuiltinIds, setHiddenBuiltinIds] = useState<string[]>(() =>
    loadHiddenBuiltinTemplateIds()
  );
  const [editedBuiltinMap, setEditedBuiltinMap] = useState<Record<string, ApplicationTemplate>>(
    () => loadEditedBuiltinTemplates()
  );

  const visibleBuiltinTemplates = useMemo(
    () =>
      BUILTIN_APPLICATION_TEMPLATES.filter((t) => !hiddenBuiltinIds.includes(t.id)).map(
        (t) => editedBuiltinMap[t.id] || t
      ),
    [hiddenBuiltinIds, editedBuiltinMap]
  );

  const allTemplates = useMemo(
    () => [...customTemplates, ...visibleBuiltinTemplates],
    [customTemplates, visibleBuiltinTemplates]
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    () => {
      const custom = loadCustomTemplates();
      const hidden = loadHiddenBuiltinTemplateIds();
      const firstBuiltin = BUILTIN_APPLICATION_TEMPLATES.find((t) => !hidden.includes(t.id));
      return custom[0]?.id || firstBuiltin?.id || '';
    }
  );
  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedTemplateId) || allTemplates[0] || null,
    [allTemplates, selectedTemplateId]
  );

  const [attachedTemplateIds, setAttachedTemplateIds] = useState<string[]>([]);
  const attachedTemplates = useMemo(
    () =>
      attachedTemplateIds
        .filter((id) => id !== activeTemplate?.id)
        .map((id) => allTemplates.find((t) => t.id === id))
        .filter((t): t is ApplicationTemplate => Boolean(t)),
    [attachedTemplateIds, activeTemplate?.id, allTemplates]
  );
  const activeFormChain = useMemo(
    () => (activeTemplate ? [activeTemplate, ...attachedTemplates] : []),
    [activeTemplate, attachedTemplates]
  );

  const [valuesByTplId, setValuesByTplId] = useState<Record<string, Record<string, string>>>(() => {
    const first =
      customTemplates[0] ||
      visibleBuiltinTemplates[0] ||
      BUILTIN_APPLICATION_TEMPLATES[0];
    return first ? { [first.id]: buildInitialValues(first.fields) } : {};
  });
  const [resolvedTamilByTplId, setResolvedTamilByTplId] = useState<
    Record<string, Record<string, string>>
  >({});
  const [resolvedEnglishByTplId, setResolvedEnglishByTplId] = useState<
    Record<string, Record<string, string>>
  >({});

  const [profile, setProfile] = useState<UserFormProfile>(() => loadUserFormProfile());
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);

  const [isScanningForm, setIsScanningForm] = useState(false);
  const [uploadedPreview, setUploadedPreview] = useState<{
    name: string;
    kind: 'image' | 'pdf' | 'word';
    thumbUrl?: string;
  } | null>(null);
  const [isManualBuilderOpen, setIsManualBuilderOpen] = useState(false);
  const [manualTitleTa, setManualTitleTa] = useState('');
  const [manualTitleEn, setManualTitleEn] = useState('');
  const [manualSubtitleTa, setManualSubtitleTa] = useState('');
  const [manualLayoutMode, setManualLayoutMode] = useState<'table' | 'key_value'>('key_value');
  const [manualIncludeSignature, setManualIncludeSignature] = useState(true);
  const [manualFieldDrafts, setManualFieldDrafts] = useState<ManualFormFieldDraft[]>([
    { labelTamil: 'பெயர் மற்றும் முகவரி', labelEnglish: 'Name and Address', fieldType: 'textarea', profileHint: 'accusedName' },
    { labelTamil: 'காவல் நிலையம் / குற்ற எண்', labelEnglish: 'Station / Crime No', fieldType: 'text', profileHint: 'crimeNo' },
    { labelTamil: 'விவரம் / கோரிக்கை', labelEnglish: 'Details / Request', fieldType: 'textarea', profileHint: '' },
  ]);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);

  const [isEditingTemplate, setIsEditingTemplate] = useState(false);
  const [editTitleTa, setEditTitleTa] = useState('');
  const [editTitleEn, setEditTitleEn] = useState('');
  const [editFieldsDraft, setEditFieldsDraft] = useState<ApplicationField[]>([]);
  const [isTranslating, setIsTranslating] = useState(false);
  const [activePreviewFont, setActivePreviewFont] = useState<PreviewFontKey>('tamil');
  const [listeningFieldKey, setListeningFieldKey] = useState<string | null>(null);
  const lastAutoTranslatedSigRef = useRef<string>('');
  const translationRequestIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const prevAndroidVoiceRef = useRef<((spokenText: string) => void) | undefined>(undefined);
  const hasSpeechSupport =
    typeof window !== 'undefined' &&
    Boolean(
      window.AndroidApkBridge?.startTamilVoice ||
        (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  useEffect(() => {
    return () => {
      if (uploadedPreview?.thumbUrl) {
        URL.revokeObjectURL(uploadedPreview.thumbUrl);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [uploadedPreview]);

  const ensureTplValuesInitialized = (template: ApplicationTemplate) => {
    setValuesByTplId((prev) => {
      const existing = prev[template.id];
      const nextTpl = existing ? { ...existing } : buildInitialValues(template.fields);
      for (const f of template.fields) {
        if (nextTpl[f.key] === undefined) {
          nextTpl[f.key] = f.defaultValue || '';
        }
      }
      return { ...prev, [template.id]: nextTpl };
    });
  };

  const selectTemplate = (template: ApplicationTemplate) => {
    lastAutoTranslatedSigRef.current = '';
    setSelectedTemplateId(template.id);
    setAttachedTemplateIds((prev) => prev.filter((id) => id !== template.id));
    ensureTplValuesInitialized(template);
    setResolvedTamilByTplId((prev) => {
      const copy = { ...prev };
      delete copy[template.id];
      return copy;
    });
    setResolvedEnglishByTplId((prev) => {
      const copy = { ...prev };
      delete copy[template.id];
      return copy;
    });
  };

  const handleFieldValueChange = (tplId: string, key: string, value: string) => {
    lastAutoTranslatedSigRef.current = '';
    setValuesByTplId((prev) => ({
      ...prev,
      [tplId]: {
        ...(prev[tplId] || {}),
        [key]: value,
      },
    }));
    setResolvedTamilByTplId((prev) => {
      if (!prev[tplId]) return prev;
      const copy = { ...prev };
      delete copy[tplId];
      return copy;
    });
    setResolvedEnglishByTplId((prev) => {
      if (!prev[tplId]) return prev;
      const copy = { ...prev };
      delete copy[tplId];
      return copy;
    });
  };

  const handleAttachTemplate = (tpl: ApplicationTemplate) => {
    if (!activeTemplate || tpl.id === activeTemplate.id || attachedTemplateIds.includes(tpl.id)) {
      setIsAttachMenuOpen(false);
      return;
    }
    ensureTplValuesInitialized(tpl);
    setAttachedTemplateIds((prev) => [...prev, tpl.id]);
    setIsAttachMenuOpen(false);
    onNotify(`"${tpl.categoryLabel}" படிவம் இதனுடன் இணைக்கப்பட்டது!`, 'success');
  };

  const handleDetachTemplate = (tplId: string) => {
    setAttachedTemplateIds((prev) => prev.filter((id) => id !== tplId));
    onNotify('இணைக்கப்பட்ட படிவம் நீக்கப்பட்டது.', 'info');
  };

  const handleSaveManualTemplate = () => {
    const cleanTitle = manualTitleTa.trim();
    if (!cleanTitle) {
      onNotify('புதிய படிவத்தின் தலைப்பை உள்ளிடவும்.', 'warning');
      return;
    }
    const validDrafts = manualFieldDrafts.filter((f) => f.labelTamil.trim());
    if (validDrafts.length === 0) {
      onNotify('குறைந்தது ஒரு கட்டத்தையாவது (Field) சேர்க்கவும்.', 'warning');
      return;
    }

    const created = createManualApplicationTemplate({
      formTitleTamil: cleanTitle,
      formTitleEnglish: manualTitleEn.trim() || cleanTitle,
      subtitleTamil: manualSubtitleTa.trim(),
      layoutMode: manualLayoutMode,
      includeSignature: manualIncludeSignature,
      fields: validDrafts,
    });

    setCustomTemplates((prev) => {
      const next = [created, ...prev];
      saveCustomTemplates(next);
      return next;
    });
    setValuesByTplId((prev) => ({
      ...prev,
      [created.id]: buildInitialValues(created.fields),
    }));
    setSelectedTemplateId(created.id);
    setAttachedTemplateIds([]);
    setIsManualBuilderOpen(false);
    setManualTitleTa('');
    setManualTitleEn('');
    setManualSubtitleTa('');
    onNotify(
      `புதிய படிவம் "${created.categoryLabel}" (${created.fields.length} இடங்கள்) உருவாக்கப்பட்டு சேமிக்கப்பட்டது!`,
      'success'
    );
  };

  const handleApplyProfileToFields = (sourceProfile: UserFormProfile = profile) => {
    const today = getTodayFormatted();
    let appliedCount = 0;

    setValuesByTplId((prev) => {
      const nextAll = { ...prev };
      for (const tpl of activeFormChain) {
        const next = { ...(nextAll[tpl.id] || buildInitialValues(tpl.fields)) };
        for (const f of tpl.fields) {
          let mapped = '';
          if (f.key === 'fir_ps_offence') {
            mapped = [sourceProfile.crimeNo, sourceProfile.station, sourceProfile.sections]
              .filter((x) => x && x.trim())
              .join(', ');
          } else if (f.key === 'station_crime_sections') {
            mapped = [sourceProfile.station, sourceProfile.crimeNo, sourceProfile.sections]
              .filter((x) => x && x.trim())
              .join('; ');
          } else if (f.key === 'case_nature_crime_no') {
            mapped = [sourceProfile.station, sourceProfile.crimeNo]
              .filter((x) => x && x.trim())
              .join(', ');
          } else if (f.key === 'seized_by') {
            mapped = [sourceProfile.officerName, sourceProfile.officerRank]
              .filter((x) => x && x.trim())
              .join(', ');
          } else if (f.profileHint === 'station') {
            mapped = sourceProfile.station;
          } else if (f.profileHint === 'crimeNo') {
            mapped = sourceProfile.crimeNo;
          } else if (f.profileHint === 'sections') {
            mapped = sourceProfile.sections;
          } else if (f.profileHint === 'accusedName') {
            mapped = sourceProfile.accusedName;
          } else if (f.profileHint === 'officerName') {
            mapped = sourceProfile.officerName;
          } else if (f.profileHint === 'officerRank') {
            mapped = sourceProfile.officerRank;
          } else if (f.profileHint === 'place') {
            mapped = sourceProfile.place;
          } else if (f.profileHint === 'date') {
            mapped = today;
          }

          if (mapped && mapped.trim()) {
            next[f.key] = mapped.trim();
            appliedCount += 1;
          }
        }
        nextAll[tpl.id] = next;
      }
      return nextAll;
    });

    setResolvedTamilByTplId({});
    setResolvedEnglishByTplId({});

    if (appliedCount === 0) {
      setIsProfileOpen(true);
      onNotify(
        'முதலில் "வழக்கு & அதிகாரி விவரம்" பகுதியில் காவல் நிலையம், குற்ற எண், அதிகாரி பெயரைச் சேமிக்கவும்.',
        'warning'
      );
    } else {
      onNotify(`${appliedCount} இடங்களில் வழக்கு & அதிகாரி விவரங்கள் நிரப்பப்பட்டன!`, 'success');
    }
  };

  const handleSaveProfile = () => {
    saveUserFormProfile(profile);
    setProfileSavedFlash(true);
    window.setTimeout(() => setProfileSavedFlash(false), 1800);
    onNotify('வழக்கு & அதிகாரி விவரங்கள் சேமிக்கப்பட்டன!', 'success');
  };

  const handleAnalyzeFormFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const isPdf = mime === 'application/pdf' || lower.endsWith('.pdf');
    const isWord =
      lower.endsWith('.docx') ||
      lower.endsWith('.doc') ||
      lower.endsWith('.rtf') ||
      lower.endsWith('.txt') ||
      mime ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mime === 'application/msword' ||
      mime === 'application/rtf' ||
      mime === 'text/rtf' ||
      mime === 'text/plain' ||
      mime === 'application/zip' ||
      mime === 'application/octet-stream';
    const isImage =
      mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|heif)$/i.test(lower);

    if (!isPdf && !isWord && !isImage) {
      onNotify(
        'தயவுசெய்து PDF, Word (.docx/.doc) அல்லது புகைப்படக் கோப்பை (JPG/PNG) தேர்ந்தெடுக்கவும்.',
        'warning'
      );
      return;
    }

    if (uploadedPreview?.thumbUrl) {
      URL.revokeObjectURL(uploadedPreview.thumbUrl);
    }

    const kind: 'image' | 'pdf' | 'word' = isPdf ? 'pdf' : isWord && !isImage ? 'word' : 'image';
    const thumbUrl = kind === 'image' ? URL.createObjectURL(file) : undefined;
    setUploadedPreview({ name: file.name, kind, thumbUrl });
    setIsScanningForm(true);
    onNotify(
      kind === 'pdf'
        ? 'PDF படிவத்திலிருந்து விவரங்கள் & மாதிரி உருவாக்கப்படுகின்றன...'
        : kind === 'word'
          ? 'Word (.docx) கோப்பிலிருந்து விவரங்கள் ஏற்றுக்கொள்ளப்படுகின்றன...'
          : 'புகைப்படப் படிவத்திலிருந்து மாதிரி விண்ணப்பம் உருவாக்கப்படுகிறது...',
      'info'
    );

    try {
      const created = await analyzeApplicationFormFile(file);
      setCustomTemplates((prev) => {
        const next = [created, ...prev];
        saveCustomTemplates(next);
        return next;
      });
      setSelectedTemplateId(created.id);
      setAttachedTemplateIds([]);
      setIsEditingTemplate(false);
      setValuesByTplId((prev) => ({
        ...prev,
        [created.id]: buildInitialValues(created.fields),
      }));
      setResolvedTamilByTplId({});
      setResolvedEnglishByTplId({});
      const prefilledCount = created.fields.filter(
        (f) => (f.defaultValue || '').trim().length > 0
      ).length;
      onNotify(
        `புதிய மாதிரி விண்ணப்பம் "${created.categoryLabel}" (${created.fields.length} இடங்கள்${
          prefilledCount > 0 ? `, ${prefilledCount} விவரங்கள் ஏற்றுக்கொள்ளப்பட்டன` : ''
        }) சேமிக்கப்பட்டது!`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'விண்ணப்பப் படிவத்தைப் படிக்க முடியவில்லை.';
      onNotify(msg, 'error');
    } finally {
      setIsScanningForm(false);
    }
  };

  const handleRemoveTemplate = (tpl: ApplicationTemplate) => {
    const isBuiltin = BUILTIN_APPLICATION_TEMPLATES.some((b) => b.id === tpl.id);
    if (isBuiltin) {
      const nextHidden = hiddenBuiltinIds.includes(tpl.id)
        ? hiddenBuiltinIds
        : [...hiddenBuiltinIds, tpl.id];
      setHiddenBuiltinIds(nextHidden);
      saveHiddenBuiltinTemplateIds(nextHidden);
      const remaining = [
        ...customTemplates,
        ...BUILTIN_APPLICATION_TEMPLATES.filter((b) => !nextHidden.includes(b.id)).map(
          (b) => editedBuiltinMap[b.id] || b
        ),
      ];
      if (selectedTemplateId === tpl.id) {
        if (remaining[0]) {
          selectTemplate(remaining[0]);
        } else {
          setSelectedTemplateId('');
        }
      }
    } else {
      const nextCustom = customTemplates.filter((t) => t.id !== tpl.id);
      setCustomTemplates(nextCustom);
      saveCustomTemplates(nextCustom);
      const remaining = [...nextCustom, ...visibleBuiltinTemplates];
      if (selectedTemplateId === tpl.id) {
        if (remaining[0]) {
          selectTemplate(remaining[0]);
        } else {
          setSelectedTemplateId('');
        }
      }
    }
    setAttachedTemplateIds((prev) => prev.filter((id) => id !== tpl.id));
    setIsEditingTemplate(false);
    onNotify(`"${tpl.categoryLabel}" படிவம் ரிமூவ் செய்யப்பட்டது.`, 'info');
  };

  const handleRestoreBuiltinTemplates = () => {
    if (BUILTIN_APPLICATION_TEMPLATES.length === 0) {
      return;
    }
    setHiddenBuiltinIds([]);
    saveHiddenBuiltinTemplateIds([]);
    if (!activeTemplate) {
      const firstRaw = BUILTIN_APPLICATION_TEMPLATES[0];
      if (firstRaw) {
        const first = editedBuiltinMap[firstRaw.id] || firstRaw;
        selectTemplate(first);
      }
    }
    onNotify('நீக்கப்பட்ட மூலப் படிவங்கள் மீண்டும் கொண்டு வரப்பட்டன!', 'success');
  };

  const openTemplateEditor = (tpl: ApplicationTemplate) => {
    setEditTitleTa(tpl.formTitleTamil);
    setEditTitleEn(tpl.formTitleEnglish);
    setEditFieldsDraft(tpl.fields.map((f) => ({ ...f })));
    setIsManualBuilderOpen(false);
    setIsEditingTemplate(true);
    window.setTimeout(() => {
      templateSelectorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleSaveTemplateEdit = () => {
    if (!activeTemplate) {
      setIsEditingTemplate(false);
      return;
    }
    const cleanTitle = editTitleTa.trim();
    if (!cleanTitle) {
      onNotify('படிவத்தின் தலைப்பை உள்ளிடவும்.', 'warning');
      return;
    }
    const validFields = editFieldsDraft.filter(
      (f) => f.labelTamil.trim() || f.labelEnglish.trim()
    );
    if (validFields.length === 0) {
      onNotify('குறைந்தது ஒரு கட்டத்தையாவது (Field) வைத்திருக்கவும்.', 'warning');
      return;
    }

    const updatedTpl = applyTemplateEdit(activeTemplate, {
      formTitleTamil: cleanTitle,
      formTitleEnglish: editTitleEn.trim() || cleanTitle,
      fields: validFields,
    });

    const isBuiltin = BUILTIN_APPLICATION_TEMPLATES.some((b) => b.id === activeTemplate.id);
    if (isBuiltin) {
      const nextMap = { ...editedBuiltinMap, [activeTemplate.id]: updatedTpl };
      setEditedBuiltinMap(nextMap);
      saveEditedBuiltinTemplates(nextMap);
    } else {
      setCustomTemplates((prev) => {
        const next = prev.map((t) => (t.id === activeTemplate.id ? updatedTpl : t));
        saveCustomTemplates(next);
        return next;
      });
    }

    ensureTplValuesInitialized(updatedTpl);
    setIsEditingTemplate(false);
    onNotify(`"${updatedTpl.categoryLabel}" படிவம் திருத்தப்பட்டுச் சேமிக்கப்பட்டது!`, 'success');
  };

  const handleUseExactWords = () => {
    setResolvedTamilByTplId({});
    setResolvedEnglishByTplId({});
    onNotify(
      'நீங்கள் கொடுத்த வார்த்தைகள் எந்த மாற்றமும் இன்றி அப்படியே படிவத்தில் நிரப்பப்பட்டன!',
      'success'
    );
  };

  const handleTranslateAndFill = async () => {
    const hasAnyValue = activeFormChain.some((tpl) => {
      const vals = valuesByTplId[tpl.id] || {};
      return tpl.fields.some((f) => (vals[f.key] || '').trim());
    });
    if (!hasAnyValue) {
      onNotify('குறைந்தது ஒரு தகவலையாவது உள்ளிடவும்.', 'warning');
      return;
    }

    setIsTranslating(true);
    try {
      const nextTa: Record<string, Record<string, string>> = {};
      const nextEn: Record<string, Record<string, string>> = {};
      for (const tpl of activeFormChain) {
        const vals = valuesByTplId[tpl.id] || {};
        const { tamilValues, englishValues } = await resolveBilingualValues(tpl.fields, vals);
        nextTa[tpl.id] = tamilValues;
        nextEn[tpl.id] = englishValues;
      }
      setResolvedTamilByTplId(nextTa);
      setResolvedEnglishByTplId(nextEn);
      onNotify(
        'தமிழ் & ஆங்கிலத்தில் மொழிபெயர்க்கப்பட்டு அனைத்து Font-களிலும் தயார்!',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'மொழிபெயர்ப்பு பிழை';
      onNotify(msg, 'error');
    } finally {
      setIsTranslating(false);
    }
  };

  const handleClearFields = () => {
    setValuesByTplId((prev) => {
      const nextAll = { ...prev };
      for (const tpl of activeFormChain) {
        const cleared: Record<string, string> = {};
        for (const f of tpl.fields) {
          cleared[f.key] = f.profileHint === 'date' ? getTodayFormatted() : '';
        }
        nextAll[tpl.id] = cleared;
      }
      return nextAll;
    });
    setResolvedTamilByTplId({});
    setResolvedEnglishByTplId({});
    onNotify('படிவத்தின் அனைத்துப் புலங்களும் காலி செய்யப்பட்டன.', 'info');
  };

  const toggleFieldMic = (tplId: string, fieldKey: string) => {
    const listenKey = `${tplId}::${fieldKey}`;
    if (!hasSpeechSupport) {
      onNotify('இந்த உலாவியில் குரல் தட்டச்சு வசதி இல்லை.', 'warning');
      return;
    }
    if (listeningFieldKey === listenKey && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListeningFieldKey(null);
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }

    if (window.AndroidApkBridge?.startTamilVoice) {
      prevAndroidVoiceRef.current = window.__onAndroidVoiceResult;
      setListeningFieldKey(listenKey);
      window.__onAndroidVoiceResult = (spokenText: string) => {
        const clean = (spokenText || '').trim();
        if (clean) {
          setValuesByTplId((prev) => {
            const curTpl = prev[tplId] || {};
            const existing = (curTpl[fieldKey] || '').trim();
            return {
              ...prev,
              [tplId]: {
                ...curTpl,
                [fieldKey]: existing ? `${existing} ${clean}` : clean,
              },
            };
          });
          setResolvedTamilByTplId({});
          setResolvedEnglishByTplId({});
        }
        setListeningFieldKey(null);
        window.__onAndroidVoiceResult = prevAndroidVoiceRef.current;
      };
      window.AndroidApkBridge.startTamilVoice();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => FieldSpeechRecognition;
      webkitSpeechRecognition?: new () => FieldSpeechRecognition;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'ta-IN';
    rec.interimResults = false;
    rec.continuous = false;

    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) {
        if (ev.results[i]?.[0]?.transcript) {
          transcript += ev.results[i][0].transcript + ' ';
        }
      }
      const clean = transcript.trim();
      if (clean) {
        setValuesByTplId((prev) => {
          const curTpl = prev[tplId] || {};
          const existing = (curTpl[fieldKey] || '').trim();
          return {
            ...prev,
            [tplId]: {
              ...curTpl,
              [fieldKey]: existing ? `${existing} ${clean}` : clean,
            },
          };
        });
        setResolvedTamilByTplId({});
        setResolvedEnglishByTplId({});
      }
    };
    rec.onerror = () => {
      setListeningFieldKey(null);
    };
    rec.onend = () => {
      setListeningFieldKey(null);
    };

    recognitionRef.current = rec;
    setListeningFieldKey(listenKey);
    try {
      rec.start();
    } catch {
      setListeningFieldKey(null);
    }
  };

  useEffect(() => {
    if (activePreviewFont !== 'english' || activeFormChain.length === 0) {
      return;
    }
    const needingTranslation = activeFormChain.filter((tpl) => {
      const raw = valuesByTplId[tpl.id] || {};
      return hasUntranslatedTamilValue(tpl.fields, raw, resolvedEnglishByTplId[tpl.id]);
    });
    if (needingTranslation.length === 0) return;

    const sig = needingTranslation
      .map((t) => `${t.id}:${JSON.stringify(valuesByTplId[t.id] || {})}`)
      .join('|');
    if (lastAutoTranslatedSigRef.current === sig) return;

    const timer = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      if (lastAutoTranslatedSigRef.current === sig) return;
      lastAutoTranslatedSigRef.current = sig;

      const reqId = ++translationRequestIdRef.current;
      setIsTranslating(true);
      (async () => {
        try {
          const results = await Promise.all(
            needingTranslation.map(async (tpl) => {
              const vals = valuesByTplId[tpl.id] || {};
              const resolved = await resolveBilingualValues(tpl.fields, vals);
              return { id: tpl.id, ...resolved };
            })
          );
          if (!isMountedRef.current || translationRequestIdRef.current !== reqId) return;
          const nextTa: Record<string, Record<string, string>> = {};
          const nextEn: Record<string, Record<string, string>> = {};
          for (const item of results) {
            nextTa[item.id] = item.tamilValues;
            nextEn[item.id] = item.englishValues;
          }
          setResolvedTamilByTplId((prev) => ({ ...prev, ...nextTa }));
          setResolvedEnglishByTplId((prev) => ({ ...prev, ...nextEn }));
        } catch {
          // Allow retry on next interaction if translation failed transiently
          if (lastAutoTranslatedSigRef.current === sig) {
            lastAutoTranslatedSigRef.current = '';
          }
        } finally {
          if (isMountedRef.current && translationRequestIdRef.current === reqId) {
            setIsTranslating(false);
          }
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activePreviewFont, activeFormChain, valuesByTplId, resolvedEnglishByTplId]);

  const rendered = useMemo(() => {
    if (activeFormChain.length === 0) {
      return {
        filledBlocks: [],
        fullTamilText: '',
        fullEnglishText: '',
        rowPayload: {
          id: 'empty_form',
          createdAt: new Date().toISOString(),
          tamil: '',
          english: '',
          sakalBharati: '',
          mclMangai: '',
          mclVaidhegi: '',
          bamini: '',
        },
      };
    }
    return renderCombinedApplications(
      activeFormChain.map((tpl) => {
        const raw = valuesByTplId[tpl.id] || {};
        return {
          template: tpl,
          tamilValues: resolvedTamilByTplId[tpl.id] ?? raw,
          englishValues: buildEnglishValuesWithDefaults(
            tpl.fields,
            raw,
            resolvedEnglishByTplId[tpl.id]
          ),
        };
      })
    );
  }, [activeFormChain, valuesByTplId, resolvedTamilByTplId, resolvedEnglishByTplId]);

  const prepareBilingualRenderForAction = async () => {
    if (activeFormChain.length === 0) return rendered;

    const needingTranslation = activeFormChain.filter((tpl) => {
      const raw = valuesByTplId[tpl.id] || {};
      return hasUntranslatedTamilValue(tpl.fields, raw, resolvedEnglishByTplId[tpl.id]);
    });

    if (needingTranslation.length === 0) {
      return rendered;
    }

    const reqId = ++translationRequestIdRef.current;
    setIsTranslating(true);
    try {
      const results = await Promise.all(
        needingTranslation.map(async (tpl) => {
          const raw = valuesByTplId[tpl.id] || {};
          const resolved = await resolveBilingualValues(tpl.fields, raw);
          return { id: tpl.id, ...resolved };
        })
      );

      const mergedTa: Record<string, Record<string, string>> = { ...resolvedTamilByTplId };
      const mergedEn: Record<string, Record<string, string>> = { ...resolvedEnglishByTplId };
      for (const item of results) {
        mergedTa[item.id] = item.tamilValues;
        mergedEn[item.id] = item.englishValues;
      }

      if (isMountedRef.current) {
        setResolvedTamilByTplId(mergedTa);
        setResolvedEnglishByTplId(mergedEn);
      }

      const sig = needingTranslation
        .map((t) => `${t.id}:${JSON.stringify(valuesByTplId[t.id] || {})}`)
        .join('|');
      lastAutoTranslatedSigRef.current = sig;

      const stillUntranslated = needingTranslation.some((tpl) =>
        hasUntranslatedTamilValue(tpl.fields, valuesByTplId[tpl.id] || {}, mergedEn[tpl.id])
      );
      if (stillUntranslated) {
        onNotify(
          'சில தமிழ் வார்த்தைகளை ஆங்கிலத்திற்கு மாற்ற இணைய இணைப்பைச் சரிபார்க்கவும்.',
          'warning'
        );
      }

      return renderCombinedApplications(
        activeFormChain.map((tpl) => {
          const raw = valuesByTplId[tpl.id] || {};
          return {
            template: tpl,
            tamilValues: mergedTa[tpl.id] ?? raw,
            englishValues: buildEnglishValuesWithDefaults(tpl.fields, raw, mergedEn[tpl.id]),
          };
        })
      );
    } catch {
      onNotify('ஆங்கில மொழிபெயர்ப்பில் பிழை — இணைய இணைப்பைச் சரிபார்க்கவும்.', 'warning');
      return rendered;
    } finally {
      if (isMountedRef.current && translationRequestIdRef.current === reqId) {
        setIsTranslating(false);
      }
    }
  };

  const convertTamilTextForPreview = (tamilStr: string, fontKey: PreviewFontKey): string => {
    if (!tamilStr) return '';
    if (fontKey === 'mclMangai') return tamilToMCLMangai(tamilStr);
    if (fontKey === 'mclVaidhegi') return tamilToMCLVaidhegi(tamilStr);
    if (fontKey === 'bamini') return tamilToBamini(tamilStr);
    return tamilStr;
  };

  const activePreviewText = useMemo(() => {
    if (activePreviewFont === 'english') return rendered.fullEnglishText;
    return convertTamilTextForPreview(rendered.fullTamilText, activePreviewFont);
  }, [activePreviewFont, rendered]);

  const activeFontMeta = useMemo(
    () => PREVIEW_FONT_TABS.find((t) => t.key === activePreviewFont) || PREVIEW_FONT_TABS[0],
    [activePreviewFont]
  );

  const activeLegacyTarget: LegacyFontTarget | null =
    activePreviewFont === 'mclMangai' ||
    activePreviewFont === 'mclVaidhegi' ||
    activePreviewFont === 'bamini'
      ? activePreviewFont
      : null;

  const renderPreviewNode = (rawText: string): React.ReactNode => {
    if (!rawText) return '';
    if (activeLegacyTarget) {
      return <LegacyMixedText unicodeTamil={rawText} target={activeLegacyTarget} />;
    }
    return rawText;
  };

  const isEnglishPreviewActive = activePreviewFont === 'english';

  const docTitle = !activeTemplate
    ? isEnglishPreviewActive
      ? 'Application Form'
      : 'விண்ணப்பப் படிவம்'
    : activeFormChain.length > 1
      ? activeFormChain
          .map((t) => (isEnglishPreviewActive ? t.formTitleEnglish : t.formTitleTamil))
          .join(' + ')
      : isEnglishPreviewActive
        ? activeTemplate.formTitleEnglish
        : activeTemplate.formTitleTamil;

  const availableToAttach = useMemo(
    () =>
      activeTemplate
        ? allTemplates.filter(
            (t) => t.id !== activeTemplate.id && !attachedTemplateIds.includes(t.id)
          )
        : [],
    [allTemplates, activeTemplate, attachedTemplateIds]
  );

  return (
    <div className="space-y-4 pb-6">
      {/* 1. Scan Any Form + Create New Form + Template Library Card */}
      <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-700 text-white flex items-center justify-center shrink-0">
              {isScanningForm ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <ClipboardList className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                விண்ணப்பப் படிவங்கள் மற்றும் புதிய படிவம் சேர்த்தல்
              </h2>
              <p className="text-xs text-slate-600 leading-snug">
                உங்கள் தேவைக்கேற்ப புதிய விண்ணப்பப் படிவங்களை <strong>PDF, Word அல்லது புகைப்படமாகப்</strong> பதிவேற்றலாம்; அல்லது நீங்களே புதிய படிவத்தை உருவாக்கி எளிதாகப் பூர்த்தி செய்யலாம்.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleAnalyzeFormFile}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*,.pdf,.docx,.doc,.rtf,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
              onChange={handleAnalyzeFormFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={isScanningForm}
              onClick={() => galleryInputRef.current?.click()}
              className="tap-target px-3 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>PDF / Word / படம் சேர்</span>
            </button>
            <button
              type="button"
              disabled={isScanningForm}
              onClick={() => cameraInputRef.current?.click()}
              className="tap-target px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 disabled:opacity-60 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>படம் எடு</span>
            </button>
            <button
              type="button"
              onClick={() => setIsManualBuilderOpen((v) => !v)}
              className={`tap-target px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border ${
                isManualBuilderOpen
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              <span>புதிய படிவம் உருவாக்கு</span>
            </button>
          </div>
        </div>

        {/* Manual Form Builder Drawer */}
        {isManualBuilderOpen && (
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50/50 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-emerald-950">
                  புதிய விண்ணப்பப் படிவம் உருவாக்குதல்
                </h3>
                <p className="text-[11px] text-emerald-800">
                  உங்கள் படிவத்தின் தலைப்பு மற்றும் கட்டங்களைச் சேர்த்துச் சேமித்தால் எப்போது வேண்டுமானாலும் நிரப்பி Word / PDF-ஆகப் பெறலாம்.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsManualBuilderOpen(false)}
                className="p-1.5 rounded-lg hover:bg-emerald-100 text-emerald-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  படிவத்தின் தலைப்பு (தமிழ்) *
                </label>
                <input
                  type="text"
                  value={manualTitleTa}
                  onChange={(e) => setManualTitleTa(e.target.value)}
                  placeholder="எ.கா: பிணை மனு / சான்றிதழ் / பொது விண்ணப்பம்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  தலைப்பு (English - விருப்பம்)
                </label>
                <input
                  type="text"
                  value={manualTitleEn}
                  onChange={(e) => setManualTitleEn(e.target.value)}
                  placeholder="e.g. Bail Memo / General Application"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  முதல் குறிப்பு / துணை வரி (விருப்பம்)
                </label>
                <input
                  type="text"
                  value={manualSubtitleTa}
                  onChange={(e) => setManualSubtitleTa(e.target.value)}
                  placeholder="எ.கா: காவல் நிலையம் சார்பாகத் தயார் செய்யப்படும் விவரம்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-emerald-950">படிவ வடிவம்:</span>
              <button
                type="button"
                onClick={() => setManualLayoutMode('key_value')}
                className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer ${
                  manualLayoutMode === 'key_value'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-emerald-900 border-emerald-300'
                }`}
              >
                வரிசை வடிவம் (1, 2, 3...)
              </button>
              <button
                type="button"
                onClick={() => setManualLayoutMode('table')}
                className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer ${
                  manualLayoutMode === 'table'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-emerald-900 border-emerald-300'
                }`}
              >
                அட்டவணை வடிவம் (Table)
              </button>
              <label className="flex items-center gap-1.5 font-semibold text-emerald-950 cursor-pointer ml-auto">
                <input
                  type="checkbox"
                  checked={manualIncludeSignature}
                  onChange={(e) => setManualIncludeSignature(e.target.checked)}
                  className="rounded border-emerald-400 text-emerald-700"
                />
                <span>கீழே கையொப்பம் சேர்</span>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-950">
                  படிவக் கட்டங்கள் (Fields)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setManualFieldDrafts((prev) => [
                      ...prev,
                      { labelTamil: '', labelEnglish: '', fieldType: 'text', profileHint: '' },
                    ])
                  }
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>புதிய கட்டம் சேர்</span>
                </button>
              </div>

              {manualFieldDrafts.map((draft, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_130px_150px_auto] gap-2 items-center bg-white rounded-xl border border-emerald-200 p-2"
                >
                  <input
                    type="text"
                    value={draft.labelTamil}
                    onChange={(e) =>
                      setManualFieldDrafts((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, labelTamil: e.target.value } : item
                        )
                      )
                    }
                    placeholder={`கட்டம் ${idx + 1} பெயர் (எ.கா: தேதி / பெயர் / விவரம்)`}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <select
                    value={draft.fieldType}
                    onChange={(e) =>
                      setManualFieldDrafts((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, fieldType: e.target.value as FormFieldType }
                            : item
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-800 bg-white"
                  >
                    <option value="text">சிறிய வரி</option>
                    <option value="textarea">பெரிய பத்தி</option>
                    <option value="date">தேதி</option>
                    <option value="phone">தொலைபேசி</option>
                  </select>
                  <select
                    value={draft.profileHint || ''}
                    onChange={(e) =>
                      setManualFieldDrafts((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, profileHint: e.target.value as FormProfileHint }
                            : item
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-800 bg-white"
                  >
                    <option value="">Auto-Fill: இல்லை</option>
                    <option value="station">காவல் நிலையம்</option>
                    <option value="crimeNo">குற்ற எண்</option>
                    <option value="sections">சட்டப்பிரிவு</option>
                    <option value="accusedName">நபர் பெயர்/முகவரி</option>
                    <option value="officerName">அதிகாரி பெயர்</option>
                    <option value="officerRank">பதவி</option>
                    <option value="place">இடம்</option>
                    <option value="date">இன்றைய தேதி</option>
                  </select>
                  <button
                    type="button"
                    disabled={manualFieldDrafts.length <= 1}
                    onClick={() =>
                      setManualFieldDrafts((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer justify-self-end"
                    aria-label="Remove field"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsManualBuilderOpen(false)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                ரத்து
              </button>
              <button
                type="button"
                onClick={handleSaveManualTemplate}
                className="tap-target px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>படிவத்தைச் சேமி &amp; திற</span>
              </button>
            </div>
          </div>
        )}

        {uploadedPreview && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-indigo-50/70 border border-indigo-200 p-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {uploadedPreview.thumbUrl ? (
                <img
                  src={uploadedPreview.thumbUrl}
                  alt="Uploaded form"
                  className="w-12 h-12 rounded-lg object-cover border border-indigo-200 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-lg bg-indigo-700 text-white flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-indigo-950 truncate">
                  {isScanningForm
                    ? `"${uploadedPreview.name}" — படிவ வடிவமைப்பு & இடங்கள் உருவாக்கப்படுகின்றன...`
                    : `${uploadedPreview.kind === 'pdf' ? 'PDF' : uploadedPreview.kind === 'word' ? 'Word' : 'புகைப்படம்'}: ${uploadedPreview.name}`}
                </p>
                <p className="text-[11px] text-indigo-700">
                  {isScanningForm
                    ? 'சற்றுப் பொறுக்கவும்...'
                    : 'புதிய மாதிரி விண்ணப்பமாகச் சேமிக்கப்பட்டது · அனைத்து Font-களிலும் Word / PDF பெறலாம்'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (uploadedPreview.thumbUrl) {
                  URL.revokeObjectURL(uploadedPreview.thumbUrl);
                }
                setUploadedPreview(null);
              }}
              aria-label="Clear upload preview"
              className="p-1.5 rounded-lg hover:bg-indigo-100 text-indigo-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Template Selector Box (Dropdown + Edit + Remove) */}
        <div
          ref={templateSelectorBoxRef}
          className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="app-template-select"
              className="text-xs font-bold text-slate-800"
            >
              விண்ணப்பப் படிவத்தைத் தேர்ந்தெடுக்கவும் ({allTemplates.length})
            </label>
            {BUILTIN_APPLICATION_TEMPLATES.length > 0 && hiddenBuiltinIds.length > 0 && (
              <button
                type="button"
                onClick={handleRestoreBuiltinTemplates}
                className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
              >
                நீக்கிய படிவங்களை மீட்டெடு ({hiddenBuiltinIds.length})
              </button>
            )}
          </div>

          {allTemplates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                தற்போது எந்த விண்ணப்பப் படிவமும் இல்லை. மேலே உள்ள பொத்தான்கள் மூலம் புதிய படிவம் சேர்க்கவும் அல்லது உருவாக்கவும்.
              </p>
              {BUILTIN_APPLICATION_TEMPLATES.length > 0 && hiddenBuiltinIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreBuiltinTemplates}
                  className="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold cursor-pointer"
                >
                  மூலப் படிவங்களை மீட்டெடு
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <select
                  id="app-template-select"
                  value={activeTemplate?.id || ''}
                  onChange={(e) => {
                    const found = allTemplates.find((t) => t.id === e.target.value);
                    if (found) {
                      setIsEditingTemplate(false);
                      selectTemplate(found);
                    }
                  }}
                  className="w-full appearance-none rounded-xl border border-indigo-300 bg-white pl-3.5 pr-9 py-2.5 text-sm font-bold text-indigo-950 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  {allTemplates.map((tpl) => {
                    const tag =
                      tpl.sourceType === 'pdf'
                        ? ' [PDF]'
                        : tpl.sourceType === 'word'
                          ? ' [Word]'
                          : tpl.sourceType === 'image'
                            ? ' [படம்]'
                            : tpl.sourceType === 'manual'
                              ? ' [புதியது]'
                              : '';
                    return (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.categoryLabel}{tag}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown className="w-4 h-4 text-indigo-700 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
              </div>

              {activeTemplate && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      isEditingTemplate
                        ? setIsEditingTemplate(false)
                        : openTemplateEditor(activeTemplate)
                    }
                    className={`tap-target flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                      isEditingTemplate
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border-indigo-200'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{isEditingTemplate ? 'எடிட் மூடு' : 'எடிட்'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveTemplate(activeTemplate)}
                    className="tap-target flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ரிமூவ்</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inline Full Form Editor Drawer */}
          {isEditingTemplate && activeTemplate && (
            <div className="rounded-2xl border border-indigo-300 bg-white p-3.5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-indigo-950">
                    படிவத்தைத் திருத்துதல் (Edit Form)
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    தலைப்பு மற்றும் கட்டங்களைத் திருத்தலாம், புதிய கட்டம் சேர்க்கலாம் அல்லது தேவையற்ற கட்டத்தை நீக்கலாம்.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingTemplate(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                  aria-label="Close form editor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    படிவத்தின் தலைப்பு (தமிழ்) *
                  </label>
                  <input
                    type="text"
                    value={editTitleTa}
                    onChange={(e) => setEditTitleTa(e.target.value)}
                    className="w-full rounded-xl border border-indigo-200 bg-slate-50/50 focus:bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    தலைப்பு (English)
                  </label>
                  <input
                    type="text"
                    value={editTitleEn}
                    onChange={(e) => setEditTitleEn(e.target.value)}
                    className="w-full rounded-xl border border-indigo-200 bg-slate-50/50 focus:bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-800">
                    படிவக் கட்டங்கள் ({editFieldsDraft.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditFieldsDraft((prev) => [
                        ...prev,
                        {
                          key: `custom_edit_${Date.now()}_${prev.length + 1}`,
                          labelTamil: '',
                          labelEnglish: '',
                          fieldType: 'text',
                          placeholder: '',
                          defaultValue: '',
                          profileHint: '',
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>கட்டம் சேர்</span>
                  </button>
                </div>

                {editFieldsDraft.map((field, idx) => (
                  <div
                    key={field.key}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_130px_150px_auto] gap-2 items-center bg-slate-50 rounded-xl border border-slate-200 p-2"
                  >
                    <input
                      type="text"
                      value={field.labelTamil}
                      onChange={(e) =>
                        setEditFieldsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  labelTamil: e.target.value,
                                  labelEnglish: item.labelEnglish || e.target.value,
                                }
                              : item
                          )
                        )
                      }
                      placeholder={`கட்டம் ${idx + 1} பெயர்`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <select
                      value={field.fieldType}
                      onChange={(e) =>
                        setEditFieldsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, fieldType: e.target.value as FormFieldType }
                              : item
                          )
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-800 bg-white"
                    >
                      <option value="text">சிறிய வரி</option>
                      <option value="textarea">பெரிய பத்தி</option>
                      <option value="date">தேதி</option>
                      <option value="phone">தொலைபேசி</option>
                    </select>
                    <select
                      value={field.profileHint || ''}
                      onChange={(e) =>
                        setEditFieldsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, profileHint: e.target.value as FormProfileHint }
                              : item
                          )
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-800 bg-white"
                    >
                      <option value="">Auto-Fill: இல்லை</option>
                      <option value="station">காவல் நிலையம்</option>
                      <option value="crimeNo">குற்ற எண்</option>
                      <option value="sections">சட்டப்பிரிவு</option>
                      <option value="accusedName">நபர் பெயர்/முகவரி</option>
                      <option value="officerName">அதிகாரி பெயர்</option>
                      <option value="officerRank">பதவி</option>
                      <option value="place">இடம்</option>
                      <option value="date">இன்றைய தேதி</option>
                    </select>
                    <button
                      type="button"
                      disabled={editFieldsDraft.length <= 1}
                      onClick={() =>
                        setEditFieldsDraft((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer justify-self-end"
                      aria-label="Remove field"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingTemplate(false)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  ரத்து
                </button>
                <button
                  type="button"
                  onClick={handleSaveTemplateEdit}
                  className="tap-target px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>மாற்றங்களைச் சேமி</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. Quick Case & Officer Auto-Fill Bar & Collapsible Drawer */}
      <section className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsProfileOpen((v) => !v)}
            className="flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-950 cursor-pointer"
          >
            <UserCheck className="w-4 h-4 text-emerald-700" />
            <span>வழக்கு &amp; அதிகாரி விவரம் (1-Tap Auto-Fill)</span>
            {isProfileOpen ? (
              <ChevronUp className="w-4 h-4 text-emerald-700" />
            ) : (
              <ChevronDown className="w-4 h-4 text-emerald-700" />
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleApplyProfileToFields()}
              className="tap-target px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>படிவத்தில் நிரப்பு</span>
            </button>
            <button
              type="button"
              onClick={() => setIsProfileOpen((v) => !v)}
              className="tap-target px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-semibold transition cursor-pointer"
            >
              {isProfileOpen ? 'மூடு' : 'திருத்து'}
            </button>
          </div>
        </div>

        {isProfileOpen && (
          <div className="pt-2 border-t border-emerald-200/80 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  காவல் நிலையம் (Police Station)
                </label>
                <input
                  type="text"
                  value={profile.station}
                  onChange={(e) => setProfile((p) => ({ ...p, station: e.target.value }))}
                  placeholder="காவல் நிலையத்தின் பெயர்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  குற்ற எண் (Cr.No / FIR No)
                </label>
                <input
                  type="text"
                  value={profile.crimeNo}
                  onChange={(e) => setProfile((p) => ({ ...p, crimeNo: e.target.value }))}
                  placeholder="எ.கா: Cr.No. 124/2026"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  சட்டப்பிரிவுகள் (Sections)
                </label>
                <input
                  type="text"
                  value={profile.sections}
                  onChange={(e) => setProfile((p) => ({ ...p, sections: e.target.value }))}
                  placeholder="U/s ..."
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  காவல் அதிகாரி பெயர் (Officer Name)
                </label>
                <input
                  type="text"
                  value={profile.officerName}
                  onChange={(e) => setProfile((p) => ({ ...p, officerName: e.target.value }))}
                  placeholder="அதிகாரி பெயர்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  பதவி (Rank)
                </label>
                <input
                  type="text"
                  value={profile.officerRank}
                  onChange={(e) => setProfile((p) => ({ ...p, officerRank: e.target.value }))}
                  placeholder="காவல் உதவி ஆய்வாளர் / ஆய்வாளர்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  இடம் (Place)
                </label>
                <input
                  type="text"
                  value={profile.place}
                  onChange={(e) => setProfile((p) => ({ ...p, place: e.target.value }))}
                  placeholder="கைது / கைப்பற்றிய இடம்"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[11px] font-bold text-emerald-950 mb-1">
                  கைது செய்யப்பட்ட நபர் பெயர் &amp; முகவரி (Arrested Person Name &amp; Address)
                </label>
                <textarea
                  rows={2}
                  value={profile.accusedName}
                  onChange={(e) => setProfile((p) => ({ ...p, accusedName: e.target.value }))}
                  placeholder="பெயர், த/பெ, முழு முகவரி"
                  className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setProfile(EMPTY_USER_PROFILE);
                  saveUserFormProfile(EMPTY_USER_PROFILE);
                  onNotify('வழக்கு & அதிகாரி விவரம் அழிக்கப்பட்டது.', 'info');
                }}
                className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-50 cursor-pointer"
              >
                விவரம் நீக்கு
              </button>
              <button
                type="button"
                onClick={handleSaveProfile}
                className="tap-target px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                {profileSavedFlash ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                <span>{profileSavedFlash ? 'சேமிக்கப்பட்டது!' : 'விவரம் சேமி'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. Interactive Form Fields */}
      {activeTemplate && (
      <>
      <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm sm:text-base font-bold text-indigo-950">
              {activeTemplate.formTitleTamil}
            </h3>
            <p className="text-xs text-slate-500">{activeTemplate.formTitleEnglish}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                isEditingTemplate
                  ? setIsEditingTemplate(false)
                  : openTemplateEditor(activeTemplate)
              }
              className="tap-target px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{isEditingTemplate ? 'எடிட் மூடு' : 'எடிட்'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleRemoveTemplate(activeTemplate)}
              className="tap-target px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>படிவம் ரிமூவ்</span>
            </button>
            <button
              type="button"
              onClick={handleClearFields}
              className="tap-target px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>காலி செய்</span>
            </button>
          </div>
        </div>

        <div className="space-y-5">
          {activeFormChain.map((tpl, formIdx) => {
            const tplValues = valuesByTplId[tpl.id] || {};
            const isAttached = formIdx > 0;
            return (
              <div
                key={tpl.id}
                className={
                  isAttached
                    ? 'rounded-xl border border-indigo-200 bg-indigo-50/30 p-3.5 space-y-3'
                    : 'space-y-3'
                }
              >
                {isAttached && (
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-indigo-200/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <Link2 className="w-4 h-4 text-indigo-700 shrink-0" />
                      <span className="text-xs sm:text-sm font-bold text-indigo-950 truncate">
                        இணைக்கப்பட்ட படிவம் {formIdx}: {tpl.formTitleTamil}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDetachTemplate(tpl.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>நீக்கு</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {tpl.fields.map((field) => {
                    const isTextarea = field.fieldType === 'textarea';
                    const listenKey = `${tpl.id}::${field.key}`;
                    const isMicActive = listeningFieldKey === listenKey;
                    return (
                      <div
                        key={listenKey}
                        className={isTextarea ? 'md:col-span-2' : ''}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor={`app-field-${tpl.id}-${field.key}`}
                            className="text-xs font-bold text-slate-800"
                          >
                            {field.labelTamil}{' '}
                            <span className="font-normal text-slate-500">
                              ({field.labelEnglish})
                            </span>
                          </label>
                          {hasSpeechSupport && (
                            <button
                              type="button"
                              onClick={() => toggleFieldMic(tpl.id, field.key)}
                              title="தமிழ் குரல் மூலம் நிரப்பவும்"
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                                isMicActive
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-100 hover:bg-indigo-50 text-slate-700'
                              }`}
                            >
                              {isMicActive ? (
                                <>
                                  <MicOff className="w-3 h-3" />
                                  <span>நிறுத்து</span>
                                </>
                              ) : (
                                <>
                                  <Mic className="w-3 h-3" />
                                  <span>பேசு</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {isTextarea ? (
                          <textarea
                            id={`app-field-${tpl.id}-${field.key}`}
                            rows={3}
                            value={tplValues[field.key] || ''}
                            onChange={(e) =>
                              handleFieldValueChange(tpl.id, field.key, e.target.value)
                            }
                            placeholder={field.placeholder}
                            className="w-full rounded-xl border border-slate-300 bg-slate-50/50 focus:bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        ) : (
                          <input
                            id={`app-field-${tpl.id}-${field.key}`}
                            type={field.fieldType === 'phone' ? 'tel' : 'text'}
                            value={tplValues[field.key] || ''}
                            onChange={(e) =>
                              handleFieldValueChange(tpl.id, field.key, e.target.value)
                            }
                            placeholder={field.placeholder}
                            className="w-full rounded-xl border border-slate-300 bg-slate-50/50 focus:bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Attach Additional Form Bar */}
        {availableToAttach.length > 0 && (
          <div className="rounded-xl bg-slate-50 border border-dashed border-indigo-300 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
                <Link2 className="w-4 h-4 text-indigo-700" />
                <span>இதனுடன் மற்றொரு படிவத்தை இணைக்க வேண்டுமா?</span>
              </div>
              <button
                type="button"
                onClick={() => setIsAttachMenuOpen((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAttachMenuOpen ? 'மூடு' : 'கூடுதல் படிவம் இணை'}</span>
              </button>
            </div>
            {isAttachMenuOpen && (
              <div className="flex flex-wrap gap-2 pt-1">
                {availableToAttach.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleAttachTemplate(tpl)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-indigo-700" />
                    <span>{tpl.categoryLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <p className="text-[11px] text-slate-600 font-medium">
            நீங்கள் உள்ளிடும் வார்த்தைகள் மாற்றமின்றி <strong>அப்படியே</strong> வடிவத்தில் நிரப்பப்படும்.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseExactWords}
              className="tap-target px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>கொடுத்த வார்த்தைகள் அப்படியே</span>
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={handleTranslateAndFill}
              className="tap-target px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              {isTranslating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Languages className="w-4 h-4" />
              )}
              <span>
                {isTranslating ? 'மொழிபெயர்க்கிறது...' : 'விருப்பம்: மொழிபெயர்'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 4. Live Multi-Font Layout Preview & Export */}
      <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              பூர்த்தி செய்யப்பட்ட விண்ணப்பம் — நேரடி வடிவமைப்பு
            </h3>
            <p className="text-xs text-slate-500">
              நீங்கள் தேர்ந்தெடுக்கும் Font-ல் விண்ணப்பம் அதே வரிசை மற்றும் அட்டவணை வடிவில் தோன்றும்.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const html =
                activeLegacyTarget && rendered.fullTamilText
                  ? buildLegacyClipboardHtml(rendered.fullTamilText, activeLegacyTarget)
                  : undefined;
              onCopyText(activePreviewText, activeFontMeta.label, html);
            }}
            className="tap-target px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer self-start sm:self-auto"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>நகல் ({activeFontMeta.label})</span>
          </button>
        </div>

        {/* Font Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {PREVIEW_FONT_TABS.map((tab) => {
            const active = tab.key === activePreviewFont;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  lastAutoTranslatedSigRef.current = '';
                  setActivePreviewFont(tab.key);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          {isEnglishPreviewActive && isTranslating && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 text-[11px] font-semibold">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>ஆங்கிலத்திற்கு மாற்றுகிறது...</span>
            </span>
          )}
        </div>

        {/* Preserved Paper Document Preview */}
        <div
          className={`rounded-xl border border-slate-300 bg-white p-5 sm:p-7 print:border-0 print:shadow-none print:p-0 shadow-inner space-y-2.5 text-slate-900 ${activeFontMeta.cssClass}`}
        >
          {rendered.filledBlocks.map((block, idx) => {
            const pageBreakEl = block.pageBreakBefore ? (
              <div
                style={{ pageBreakBefore: 'always', breakBefore: 'page' }}
                className="my-5 pt-4 border-t-2 border-dashed border-indigo-300 print:my-0 print:pt-0 print:border-0"
              >
                <div className="print:hidden flex justify-center -mt-6 mb-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700">
                    {activePreviewFont === 'english' ? 'Page 2' : 'பக்கம் 2'}
                  </span>
                </div>
              </div>
            ) : null;
            const isEnglish = activePreviewFont === 'english';
            const rawBlockText = isEnglish ? block.englishText : block.tamilText;
            const displayBlockText = isEnglish
              ? rawBlockText
              : convertTamilTextForPreview(rawBlockText, activePreviewFont);
            const rawRightText = isEnglish ? block.rightEnglishText : block.rightTamilText;
            const displayRightText = rawRightText
              ? isEnglish
                ? rawRightText
                : convertTamilTextForPreview(rawRightText, activePreviewFont)
              : '';

            const alignClass =
              block.align === 'center'
                ? 'text-center'
                : block.align === 'right'
                  ? 'text-right'
                  : 'text-left';
            const indentClass =
              block.indentLevel && block.indentLevel >= 2
                ? 'pl-10 sm:pl-14 print:pl-14'
                : block.indentLevel === 1
                  ? 'pl-5 sm:pl-8 print:pl-8'
                  : '';
            const firstLineClass = block.firstLineIndent ? 'indent-8 sm:indent-10 print:indent-10' : '';
            const justifyClass = block.justify ? 'text-justify' : alignClass;
            const underlineClass = block.underline ? 'underline underline-offset-4' : '';
            const borderBottomClass = block.borderBottom ? 'border-b border-slate-400 pb-1.5' : '';

            if (block.blockType === 'image' && block.imageUrl) {
              const imgAlign =
                block.align === 'left'
                  ? 'mr-auto'
                  : block.align === 'right'
                    ? 'ml-auto'
                    : 'mx-auto';
              return (
                <div key={idx} className="pt-1 pb-0.5">
                  <img
                    src={block.imageUrl}
                    alt="Police Emblem"
                    style={{ width: `${block.imageWidthPx || 104}px`, height: 'auto' }}
                    className={`${imgAlign} block object-contain`}
                  />
                </div>
              );
            }

            if (block.blockType === 'title') {
              const titleAlignClass =
                block.align === 'left'
                  ? 'text-left'
                  : block.align === 'right'
                    ? 'text-right'
                    : 'text-center';
              return (
                <div
                  key={idx}
                  className={`${titleAlignClass} text-base sm:text-lg font-bold ${underlineClass} ${borderBottomClass || 'pb-1.5'} whitespace-pre-wrap`}
                >
                  {isEnglish ? displayBlockText : renderPreviewNode(rawBlockText)}
                </div>
              );
            }

            if (block.blockType === 'heading') {
              if (!displayBlockText.trim()) return null;
              return (
                <React.Fragment key={idx}>
                  {pageBreakEl}
                  <div
                    className={`text-sm ${block.bold === false ? 'font-semibold' : 'font-bold'} pt-1 text-slate-900 whitespace-pre-wrap ${alignClass} ${indentClass} ${underlineClass} ${borderBottomClass}`}
                  >
                    {isEnglish ? displayBlockText : renderPreviewNode(rawBlockText)}
                  </div>
                </React.Fragment>
              );
            }

            if (block.blockType === 'key_value') {
              const rawKey = isEnglish ? block.keyEnglish : block.keyTamil;
              const rawVal = isEnglish ? block.valueEnglish : block.valueTamil;
              const displayKey = isEnglish
                ? rawKey || ''
                : convertTamilTextForPreview(rawKey || '', activePreviewFont);
              const displayVal = isEnglish
                ? rawVal || ''
                : convertTamilTextForPreview(rawVal || '', activePreviewFont);

              if (displayKey && displayVal) {
                if (block.noBorderBox) {
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="grid grid-cols-1 sm:grid-cols-[240px_1fr] print:grid-cols-[240px_1fr] gap-1 sm:gap-2 print:gap-2 py-0.5 text-xs sm:text-sm">
                        <div className="font-semibold text-slate-900 whitespace-pre-wrap">
                          {isEnglish ? displayKey : renderPreviewNode(rawKey || '')}
                        </div>
                        <div className="whitespace-pre-wrap text-slate-900">
                          {':  '}
                          {isEnglish ? displayVal : renderPreviewNode(rawVal || '')}
                        </div>
                      </div>
                      {block.trailingBlankLine && (
                        <div className="border-b border-slate-300 h-4 mt-1" />
                      )}
                    </div>
                  );
                }
                return (
                  <div key={idx} className="space-y-1">
                    <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] print:grid-cols-[200px_1fr] gap-1 sm:gap-3 print:gap-3 border-b border-slate-200 py-1 text-xs sm:text-sm">
                      <div className="font-bold text-slate-700 whitespace-pre-wrap">
                        {isEnglish ? displayKey : renderPreviewNode(rawKey || '')}
                      </div>
                      <div className="whitespace-pre-wrap text-slate-900">
                        {isEnglish ? displayVal : renderPreviewNode(rawVal || '')}
                      </div>
                    </div>
                    {block.trailingBlankLine && (
                      <div className="border-b border-slate-300 h-4 mt-1" />
                    )}
                  </div>
                );
              }
            }

            if (block.blockType === 'table') {
              const headers = isEnglish ? block.tableHeadersEnglish : block.tableHeadersTamil;
              const rows = isEnglish ? block.tableRowsEnglish : block.tableRowsTamil;
              if (headers?.length || rows?.length) {
                const isNoBorder = Boolean(block.tableNoBorder);
                const disableZebra = Boolean(block.tableDisableZebra || isNoBorder);
                return (
                  <div key={idx} className="overflow-x-auto py-1">
                    <table
                      className={`w-full table-fixed border-collapse text-xs sm:text-sm ${isNoBorder ? '' : 'border border-slate-400'}`}
                    >
                      {headers && headers.some((h) => h.trim() !== '') && (
                        <thead>
                          <tr className={isNoBorder ? '' : 'bg-slate-100'}>
                            {headers.map((h, hIdx) => {
                              const colAlign = block.tableColAligns?.[hIdx];
                              const thAlign =
                                colAlign === 'center'
                                  ? 'text-center'
                                  : colAlign === 'right'
                                    ? 'text-right'
                                    : 'text-left';
                              const widthPct = block.tableColWidthsPct?.[hIdx];
                              return (
                                <th
                                  key={hIdx}
                                  style={widthPct ? { width: `${widthPct}%` } : undefined}
                                  className={`${isNoBorder ? 'px-2 py-1' : 'border border-slate-400 px-2.5 py-1.5'} ${thAlign} font-bold whitespace-pre-wrap`}
                                >
                                  {isEnglish ? h : renderPreviewNode(h)}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                      )}
                      {rows && rows.length > 0 && (
                        <tbody>
                          {rows.map((r, rIdx) => (
                            <tr
                              key={rIdx}
                              className={!disableZebra && rIdx % 2 === 1 ? 'bg-slate-50' : ''}
                            >
                              {r.map((cell, cIdx) => {
                                const colAlign = block.tableColAligns?.[cIdx];
                                const tdAlign =
                                  colAlign === 'center'
                                    ? 'text-center'
                                    : colAlign === 'right'
                                      ? 'text-right'
                                      : 'text-left';
                                const widthPct = block.tableColWidthsPct?.[cIdx];
                                const colBold = block.tableColBold?.[cIdx] ? 'font-bold' : '';
                                const colUl = block.tableColUnderline?.[cIdx]
                                  ? 'underline underline-offset-4'
                                  : '';
                                const colIndent = block.tableColFirstLineIndent?.[cIdx]
                                  ? 'indent-8 sm:indent-10 print:indent-10'
                                  : '';
                                const colJustify = block.tableColJustify?.[cIdx]
                                  ? 'text-justify'
                                  : tdAlign;
                                const colVAlignCls =
                                  block.tableColVAligns?.[cIdx] === 'center'
                                    ? 'align-middle'
                                    : block.tableColVAligns?.[cIdx] === 'bottom'
                                      ? 'align-bottom'
                                      : 'align-top';
                                return (
                                  <td
                                    key={cIdx}
                                    style={widthPct ? { width: `${widthPct}%` } : undefined}
                                    className={`${isNoBorder ? 'px-2 py-1' : 'border border-slate-400 px-2.5 py-1.5'} ${colJustify} ${colBold} ${colUl} ${colIndent} whitespace-pre-wrap ${colVAlignCls}`}
                                  >
                                    {isEnglish ? cell : renderPreviewNode(cell)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      )}
                    </table>
                  </div>
                );
              }
            }

            if (displayRightText) {
              const rightAlignClass =
                block.rightAlign === 'right'
                  ? 'text-right'
                  : block.rightAlign === 'left'
                    ? 'text-left'
                    : 'text-center';
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-[48%_52%] print:grid-cols-[48%_52%] gap-3 items-start pt-3 text-xs sm:text-sm leading-relaxed"
                >
                  <div className={`whitespace-pre-wrap ${alignClass} ${indentClass}`}>
                    {isEnglish ? displayBlockText : renderPreviewNode(rawBlockText)}
                  </div>
                  <div
                    className={`whitespace-pre-wrap ${rightAlignClass} ${block.bold ? 'font-bold' : ''}`}
                  >
                    {isEnglish ? displayRightText : renderPreviewNode(rawRightText || '')}
                  </div>
                </div>
              );
            }

            if (block.blockType === 'signature') {
              const sigAlignClass =
                block.align === 'left'
                  ? 'text-left'
                  : block.align === 'center'
                    ? 'text-center'
                    : 'text-right';
              return (
                <div
                  key={idx}
                  className={`${sigAlignClass} text-xs sm:text-sm ${block.bold ? 'font-bold' : 'font-semibold'} whitespace-pre-wrap pt-4`}
                >
                  {isEnglish ? displayBlockText : renderPreviewNode(rawBlockText)}
                </div>
              );
            }

            if (block.firstLineBold && !block.bold && block.blockType !== 'list_item' && displayBlockText.includes('\n')) {
              const rawSplit = (isEnglish ? displayBlockText : rawBlockText).split('\n');
              return (
                <p
                  key={idx}
                  className={`text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${justifyClass} ${indentClass} ${firstLineClass} ${underlineClass} ${borderBottomClass}`}
                >
                  <strong className="font-bold">
                    {isEnglish ? rawSplit[0] : renderPreviewNode(rawSplit[0])}
                  </strong>
                  {'\n'}
                  {isEnglish ? rawSplit.slice(1).join('\n') : renderPreviewNode(rawSplit.slice(1).join('\n'))}
                </p>
              );
            }

            return (
              <p
                key={idx}
                className={`text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${justifyClass} ${indentClass} ${firstLineClass} ${block.bold ? 'font-bold' : ''} ${underlineClass} ${borderBottomClass}`}
              >
                {block.blockType === 'list_item' ? '• ' : ''}
                {isEnglish ? displayBlockText : renderPreviewNode(rawBlockText)}
              </p>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          <button
            type="button"
            disabled={isTranslating}
            onClick={async () => {
              const latest = await prepareBilingualRenderForAction();
              onExportWord(
                latest.filledBlocks,
                latest.rowPayload,
                docTitle,
                isEnglishPreviewActive
              );
            }}
            className="tap-target px-3 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileDown className="w-4 h-4" />
            )}
            <span>{isTranslating ? 'மாற்றுகிறது...' : 'Word சேமி (.docx)'}</span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={async () => {
              const latest = await prepareBilingualRenderForAction();
              onPrintOrPdf(
                latest.filledBlocks,
                latest.rowPayload,
                docTitle,
                isEnglishPreviewActive
              );
            }}
            className="tap-target px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            <span>{isTranslating ? 'மாற்றுகிறது...' : 'PDF / பிரிண்ட்'}</span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={async () => {
              const latest = await prepareBilingualRenderForAction();
              onPushToDoc(latest.rowPayload);
            }}
            className="tap-target px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>Google Doc அனுப்பு</span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={async () => {
              const latest = await prepareBilingualRenderForAction();
              onLoadToConverter(latest.rowPayload);
            }}
            className="tap-target px-3 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 disabled:opacity-60 text-amber-950 border border-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>மாற்றியில் திற &amp; சேமி</span>
          </button>
        </div>
      </section>
      </>
      )}
    </div>
  );
};
