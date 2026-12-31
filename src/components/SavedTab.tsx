import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Copy,
  Download,
  FileText,
  MessageCircle,
  Printer,
  Send,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { buildLegacyClipboardHtml, FontRowPayload } from '../utils/tamilFontEngine';
import { saveBinaryOrTextFile } from '../utils/documentExport';
import { ExportPrintModal } from './ExportPrintModal';
import { LegacyMixedText } from './LegacyMixedText';

interface SavedTabProps {
  items: FontRowPayload[];
  onLoadItem: (item: FontRowPayload) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onCopyText: (text: string, message?: string, htmlContent?: string) => void;
  onPushAllToSheet: (rows: FontRowPayload[]) => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

function getItemYear(createdAt?: string): string {
  if (!createdAt) return String(new Date().getFullYear());
  const d = new Date(createdAt);
  return Number.isNaN(d.getTime())
    ? String(new Date().getFullYear())
    : String(d.getFullYear());
}

function formatItemDate(createdAt?: string): string {
  if (!createdAt) return '';
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const SavedTab: React.FC<SavedTabProps> = ({
  items,
  onLoadItem,
  onRemoveItem,
  onClearAll,
  onCopyText,
  onPushAllToSheet,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportModalMode, setExportModalMode] = useState<'word' | 'print' | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const item of items) {
      years.add(getItemYear(item.createdAt));
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [items]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedYear !== 'ALL' && getItemYear(item.createdAt) !== selectedYear) {
        return false;
      }
      if (!q) return true;
      return [
        item.tamil,
        item.english,
        item.sakalBharati,
        item.mclMangai,
        item.mclVaidhegi,
        item.bamini,
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [items, searchQuery, selectedYear]);

  const selectedInFiltered = useMemo(
    () => filtered.filter((item) => selectedIds.includes(item.id)),
    [filtered, selectedIds]
  );

  // If user manually checked specific rows, export those; otherwise export all filtered (e.g. selected Year) rows
  const targetRows = selectedInFiltered.length > 0 ? selectedInFiltered : filtered;

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((f) => f.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((f) => f.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleExportCsv = () => {
    if (targetRows.length === 0) {
      onNotify('ஏற்றுமதி செய்ய பதிவுகள் இல்லை.', 'warning');
      return;
    }
    const headers = [
      'Date',
      'Tamil Unicode',
      'English',
      'Sakal Bharati',
      'MCL Mangai',
      'MCL Vaidehi',
      'Bamini',
    ];
    const csvEscape = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const lines = [
      headers.map(csvEscape).join(','),
      ...targetRows.map((r) =>
        [
          formatItemDate(r.createdAt),
          r.tamil,
          r.english,
          r.sakalBharati,
          r.mclMangai,
          r.mclVaidhegi,
          r.bamini,
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    const yearSuffix = selectedYear !== 'ALL' ? `-${selectedYear}` : '';
    saveBinaryOrTextFile(
      '\uFEFF' + lines.join('\r\n'),
      `sashtik-font-saved${yearSuffix}.csv`,
      'text/csv;charset=utf-8;'
    );
    onNotify(`${targetRows.length} பதிவு(கள்) CSV கோப்பாகப் பதிவிறக்கப்பட்டன!`, 'success');
  };

  const handleExportJson = () => {
    if (targetRows.length === 0) {
      onNotify('ஏற்றுமதி செய்ய பதிவுகள் இல்லை.', 'warning');
      return;
    }
    const yearSuffix = selectedYear !== 'ALL' ? `-${selectedYear}` : '';
    saveBinaryOrTextFile(
      JSON.stringify(targetRows, null, 2),
      `sashtik-font-saved${yearSuffix}.json`,
      'application/json;charset=utf-8;'
    );
    onNotify(`${targetRows.length} பதிவு(கள்) JSON கோப்பாகப் பதிவிறக்கப்பட்டன!`, 'success');
  };

  const handleOpenExportModal = (mode: 'word' | 'print') => {
    if (targetRows.length === 0) {
      onNotify(
        mode === 'word'
          ? 'Word கோப்பாகச் சேமிக்கப் பதிவுகள் இல்லை.'
          : 'பிரிண்ட் செய்யப் பதிவுகள் இல்லை.',
        'warning'
      );
      return;
    }
    setExportModalMode(mode);
  };

  const copyAllColumns = (item: FontRowPayload) => {
    const text = [
      `தமிழ்: ${item.tamil}`,
      `English: ${item.english}`,
      `Sakal Bharati: ${item.sakalBharati}`,
      `MCL Mangai: ${item.mclMangai}`,
      `MCL Vaidehi: ${item.mclVaidhegi}`,
      `Bamini: ${item.bamini}`,
    ].join('\n');
    onCopyText(text, '6 நெடுவரிசை விவரங்களும் நகலெடுக்கப்பட்டன!');
  };

  const buildWaText = (item: FontRowPayload) =>
    [
      `*தமிழ்:* ${item.tamil}`,
      item.english ? `*English:* ${item.english}` : '',
      `*MCL Mangai:* ${item.mclMangai}`,
      `*MCL Vaidehi:* ${item.mclVaidhegi}`,
      `*Bamini:* ${item.bamini}`,
    ]
      .filter(Boolean)
      .join('\n');

  const exportSuffix = selectedYear !== 'ALL' ? `-${selectedYear}` : '';
  const exportTitle =
    selectedYear !== 'ALL'
      ? `சஷ்டிக் font — ${selectedYear} பதிவுகள்`
      : 'சஷ்டிக் font — சேமிக்கப்பட்ட பதிவுகள்';

  return (
    <section className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 no-print">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 tabular-nums">
              சேமிக்கப்பட்ட பதிவுகள் ({filtered.length})
            </h2>
            <p className="text-xs text-slate-500">
              {selectedInFiltered.length > 0
                ? `${selectedInFiltered.length} தேர்வு செய்யப்பட்டது · சேமிக்கத் தயார்`
                : selectedYear !== 'ALL'
                  ? `${selectedYear} ஆண்டுப் பதிவுகள் மட்டும்`
                  : 'குறிப்பிட்ட ஆண்டு அல்லது பதிவுகளைத் தேர்ந்தெடுத்து சேமிக்கலாம்'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onPushAllToSheet(targetRows)}
            className="tap-target px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Google Doc</span>
          </button>
        </div>

        {/* Search + Year Filter + Select All */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="தேடுக (தமிழ், English, Mangai, Bamini)..."
            className="tap-target w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-indigo-500 px-3.5 text-sm outline-none select-text"
          />

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 tap-target">
            <Calendar className="w-4 h-4 text-indigo-700 shrink-0" />
            <select
              aria-label="ஆண்டு தேர்வு"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer pr-1"
            >
              <option value="ALL">அனைத்து ஆண்டுகள்</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} ஆண்டு
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={toggleSelectAllFiltered}
            className="tap-target px-3.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {allFilteredSelected ? (
              <CheckSquare className="w-4 h-4 text-indigo-700 shrink-0" />
            ) : (
              <Square className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span>{allFilteredSelected ? 'தேர்வு நீக்கு' : 'அனைத்தும் தேர்ந்தெடு'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() => handleOpenExportModal('word')}
            className="tap-target rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Word (.docx)</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenExportModal('print')}
            className="tap-target rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="tap-target rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="tap-target rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="col-span-2 sm:col-span-1 tap-target rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>அழி</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          {searchQuery || selectedYear !== 'ALL'
            ? 'தேர்ந்தெடுக்கப்பட்ட ஆண்டு / தேடல் வார்த்தைக்குப் பொருந்தும் பதிவுகள் இல்லை.'
            : 'சேமிக்கப்பட்ட பதிவுகள் இல்லை. "மாற்றி" பகுதியில் தட்டச்சு செய்து "சேமிப்பில் வை" என்பதைத் தட்டவும்.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((item, idx) => {
            const waUrl = `https://wa.me/?text=${encodeURIComponent(buildWaText(item))}`;
            const isChecked = selectedIds.includes(item.id);
            const dateStr = formatItemDate(item.createdAt);
            return (
              <article
                key={item.id}
                className={`bg-white rounded-2xl border p-4 space-y-3 transition ${
                  isChecked ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleSelectRow(item.id)}
                      aria-label="பதிவைத் தேர்ந்தெடு"
                      className="no-print mt-0.5 text-indigo-700 cursor-pointer shrink-0"
                    >
                      {isChecked ? (
                        <CheckSquare className="w-5 h-5" />
                      ) : (
                        <Square className="w-5 h-5 text-slate-300 hover:text-slate-500" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-indigo-700 tabular-nums">
                        #{idx + 1} · தமிழ் Unicode{dateStr ? ` · ${dateStr}` : ''}
                      </span>
                      <p className="text-sm font-bold text-slate-900 break-words mt-0.5">
                        {item.tamil}
                      </p>
                      {item.english && (
                        <p className="text-xs text-slate-500 mt-0.5 break-words">{item.english}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 no-print">
                    <button
                      type="button"
                      onClick={() => onLoadItem(item)}
                      className="tap-target px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>ஏற்று</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label="பதிவை நீக்கு"
                      className="tap-target px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="rounded-xl bg-amber-50/70 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-amber-800 block">
                        MCL Mangai
                      </span>
                      {item.tamil ? (
                        <LegacyMixedText
                          unicodeTamil={item.tamil}
                          target="mclMangai"
                          className="font-mcl-mangai text-slate-900 whitespace-pre-wrap break-words"
                        />
                      ) : (
                        <span className="font-mcl-mangai text-slate-900 whitespace-pre-wrap break-words">
                          {item.mclMangai}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          item.mclMangai,
                          'MCL Mangai நகலெடுக்கப்பட்டது!',
                          item.tamil ? buildLegacyClipboardHtml(item.tamil, 'mclMangai') : undefined
                        )
                      }
                      className="tap-target px-3 rounded-lg bg-white text-amber-900 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      நகல்
                    </button>
                  </div>

                  <div className="rounded-xl bg-purple-50/70 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-purple-800 block">
                        MCL Vaidehi
                      </span>
                      {item.tamil ? (
                        <LegacyMixedText
                          unicodeTamil={item.tamil}
                          target="mclVaidhegi"
                          className="font-mcl-vaidhegi text-slate-900 whitespace-pre-wrap break-words"
                        />
                      ) : (
                        <span className="font-mcl-vaidhegi text-slate-900 whitespace-pre-wrap break-words">
                          {item.mclVaidhegi}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          item.mclVaidhegi,
                          'MCL Vaidehi நகலெடுக்கப்பட்டது!',
                          item.tamil
                            ? buildLegacyClipboardHtml(item.tamil, 'mclVaidhegi')
                            : undefined
                        )
                      }
                      className="tap-target px-3 rounded-lg bg-white text-purple-900 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      நகல்
                    </button>
                  </div>

                  <div className="rounded-xl bg-emerald-50/70 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-emerald-800 block">
                        Bamini
                      </span>
                      {item.tamil ? (
                        <LegacyMixedText
                          unicodeTamil={item.tamil}
                          target="bamini"
                          className="font-bamini text-slate-900 whitespace-pre-wrap break-words"
                        />
                      ) : (
                        <span className="font-bamini text-slate-900 whitespace-pre-wrap break-words">
                          {item.bamini}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          item.bamini,
                          'Bamini நகலெடுக்கப்பட்டது!',
                          item.tamil ? buildLegacyClipboardHtml(item.tamil, 'bamini') : undefined
                        )
                      }
                      className="tap-target px-3 rounded-lg bg-white text-emerald-900 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      நகல்
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 no-print">
                  <button
                    type="button"
                    onClick={() => copyAllColumns(item)}
                    className="tap-target px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>அனைத்தும் நகல்</span>
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tap-target px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp பகிர்</span>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ExportPrintModal
        isOpen={exportModalMode !== null}
        initialMode={exportModalMode ?? 'word'}
        title={exportTitle}
        filenameBase={`Sashtik-Font-Saved${exportSuffix}`}
        rows={targetRows}
        onClose={() => setExportModalMode(null)}
        onNotify={onNotify}
      />
    </section>
  );
};
