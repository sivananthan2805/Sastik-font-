import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileText,
  Printer,
  Square,
  X,
} from 'lucide-react';
import { FontRowPayload, LegacyFontTarget } from '../utils/tamilFontEngine';
import { StructuredDocBlock } from '../utils/paperOcrService';
import { LegacyMixedText } from './LegacyMixedText';
import {
  ALL_EXPORT_FIELDS,
  convertTextForExportField,
  EXPORT_FIELD_OPTIONS,
  ExportFieldKey,
  exportRowsToPdf,
  exportRowsToWordDocx,
  exportStructuredLayoutToPdf,
  exportStructuredLayoutToWordDocx,
  exportVideoTranslationToPdf,
  exportVideoTranslationToWordDocx,
  triggerNativeOrBrowserPrint,
  VideoExportSegment,
} from '../utils/documentExport';

const FIELD_CSS_CLASS: Record<ExportFieldKey, string> = {
  tamil: '',
  english: '',
  sakalBharati: 'font-sakal-bharati',
  mclMangai: 'font-mcl-mangai',
  mclVaidhegi: 'font-mcl-vaidhegi',
  bamini: 'font-bamini',
};

interface ExportPrintModalProps {
  isOpen: boolean;
  initialMode: 'word' | 'print';
  title: string;
  filenameBase: string;
  rows: FontRowPayload[];
  structuredBlocks?: StructuredDocBlock[];
  videoSegments?: VideoExportSegment[];
  defaultSelectedFields?: ExportFieldKey[];
  onClose: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ExportPrintModal: React.FC<ExportPrintModalProps> = ({
  isOpen,
  initialMode,
  title,
  filenameBase,
  rows,
  structuredBlocks,
  videoSegments,
  defaultSelectedFields,
  onClose,
  onNotify,
}) => {
  const [selectedFields, setSelectedFields] = useState<ExportFieldKey[]>(
    () => (defaultSelectedFields && defaultSelectedFields.length > 0 ? defaultSelectedFields : ALL_EXPORT_FIELDS)
  );
  const [preserveLayout, setPreserveLayout] = useState(true);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedFields(
        defaultSelectedFields && defaultSelectedFields.length > 0
          ? defaultSelectedFields
          : ALL_EXPORT_FIELDS
      );
    }
  }, [isOpen, defaultSelectedFields]);

  if (!isOpen) return null;

  const activePreviewField: ExportFieldKey = selectedFields[0] || 'tamil';
  const activeLegacyTarget: LegacyFontTarget | null =
    activePreviewField === 'mclMangai' ||
    activePreviewField === 'mclVaidhegi' ||
    activePreviewField === 'bamini'
      ? activePreviewField
      : null;
  const isEnglishOnly = selectedFields.length === 1 && selectedFields[0] === 'english';
  const hasStructured = Boolean(structuredBlocks && structuredBlocks.length > 0);
  const hasVideo = Boolean(videoSegments && videoSegments.length > 0);

  const renderPreviewCell = (tamilSrc: string, englishSrc: string): React.ReactNode => {
    if (activeLegacyTarget && tamilSrc) {
      return <LegacyMixedText unicodeTamil={tamilSrc} target={activeLegacyTarget} />;
    }
    return convertTextForExportField(tamilSrc, englishSrc, activePreviewField);
  };

  const toggleField = (key: ExportFieldKey) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveWord = async () => {
    if (selectedFields.length === 0) {
      onNotify('குறைந்தது ஒரு Font/பகுதியையாவது தேர்ந்தெடுக்கவும்.', 'warning');
      return;
    }
    if (hasVideo && videoSegments) {
      exportVideoTranslationToWordDocx(
        videoSegments,
        `${filenameBase}.docx`,
        selectedFields,
        title
      );
    } else if (hasStructured && preserveLayout && structuredBlocks) {
      await exportStructuredLayoutToWordDocx(
        structuredBlocks,
        `${filenameBase}.docx`,
        selectedFields,
        title
      );
    } else {
      exportRowsToWordDocx(rows, `${filenameBase}.docx`, selectedFields, title);
    }
    onNotify('Word (.docx) கோப்பு சேமிக்கப்பட்டது!', 'success');
    onClose();
  };

  const handleDownloadPdf = async () => {
    if (selectedFields.length === 0) {
      onNotify('குறைந்தது ஒரு Font/பகுதியையாவது தேர்ந்தெடுக்கவும்.', 'warning');
      return;
    }
    setIsGeneratingPdf(true);
    onNotify('PDF தயாரிக்கப்படுகிறது...', 'info');
    try {
      if (hasVideo && videoSegments) {
        await exportVideoTranslationToPdf(
          videoSegments,
          `${filenameBase}.pdf`,
          selectedFields,
          title
        );
      } else if (hasStructured && preserveLayout && structuredBlocks) {
        await exportStructuredLayoutToPdf(
          structuredBlocks,
          `${filenameBase}.pdf`,
          selectedFields,
          title
        );
      } else {
        await exportRowsToPdf(rows, `${filenameBase}.pdf`, selectedFields, title);
      }
      onNotify('PDF கோப்பு பதிவிறக்கப்பட்டது! இதைத் திறந்து பிரிண்ட் செய்யலாம்.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF error';
      onNotify(`PDF பிழை: ${msg}`, 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDirectPrint = () => {
    const launched = triggerNativeOrBrowserPrint(filenameBase);
    if (!launched) {
      onNotify(
        'இந்த Preview திரையில் நேரடி Print தடுக்கப்பட்டுள்ளது. கீழே உள்ள "PDF பதிவிறக்கு" அழுத்தி பிரிண்ட் செய்யவும்!',
        'info'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Word மற்றும் Print முன்னோட்டம்"
    >
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl border border-slate-200 flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {initialMode === 'print'
                ? 'பிரிண்ட் & PDF முன்னோட்டம்'
                : 'Word (.docx) & பிரிண்ட் தேர்வுகள்'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {hasVideo && videoSegments
                ? `வீடியோ வாக்கியங்கள்: ${videoSegments.length} · அனைத்து Font-களிலும் சேமிக்கலாம்`
                : hasStructured && structuredBlocks
                  ? `ஆவணப் பகுதிகள்: ${structuredBlocks.length} · அதே வடிவமைப்பில் Word & PDF`
                  : `மொத்த பதிவுகள்: ${rows.length} · தேவையான Font-களை மட்டும் தேர்வு செய்யலாம்`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="மூடு"
            className="tap-target px-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body: Field Filter + A4 Document Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Selective Field / Font Picker */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                சேமிக்க / பிரிண்ட் செய்ய வேண்டியவை:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedFields(ALL_EXPORT_FIELDS)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  அனைத்தும்
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFields(['tamil', 'english'])}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  தமிழ் + English
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {EXPORT_FIELD_OPTIONS.map((opt) => {
                const checked = selectedFields.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleField(opt.key)}
                    className={`tap-target px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 text-left transition cursor-pointer ${
                      checked
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {hasStructured && !hasVideo && (
              <label className="pt-2 border-t border-slate-200 flex items-center gap-2 text-xs font-semibold text-indigo-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveLayout}
                  onChange={(e) => setPreserveLayout(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-700"
                />
                <span>பேப்பரில் உள்ள அதே வடிவமைப்பில் (தலைப்பு, அட்டவணை, வரிசை) Word / PDF உருவாக்குக</span>
              </label>
            )}
          </div>

          {/* Live A4 Printable Preview */}
          <div className="rounded-2xl border border-slate-300 bg-white p-4 sm:p-5 space-y-4">
            <div className="space-y-4 max-h-64 overflow-y-auto pr-1">
              {hasStructured && preserveLayout && structuredBlocks && !hasVideo ? (
                <div
                  className={`space-y-2.5 text-xs sm:text-sm text-slate-900 ${FIELD_CSS_CLASS[activePreviewField]}`}
                >
                  {structuredBlocks.map((b, bIdx) => {
                    if (b.blockType === 'image' && b.imageUrl) {
                      const imgAlignCls =
                        b.align === 'left'
                          ? 'mr-auto'
                          : b.align === 'right'
                            ? 'ml-auto'
                            : 'mx-auto';
                      return (
                        <div key={bIdx} className="pt-1 pb-0.5">
                          <img
                            src={b.imageUrl}
                            alt="Police Emblem"
                            style={{ width: `${b.imageWidthPx || 96}px`, height: 'auto' }}
                            className={`${imgAlignCls} block object-contain`}
                          />
                        </div>
                      );
                    }
                    if (b.blockType === 'table') {
                      const headers = isEnglishOnly
                        ? b.tableHeadersEnglish?.length
                          ? b.tableHeadersEnglish
                          : b.tableHeadersTamil || []
                        : b.tableHeadersTamil?.length
                          ? b.tableHeadersTamil
                          : b.tableHeadersEnglish || [];
                      const tRows = isEnglishOnly
                        ? b.tableRowsEnglish?.length
                          ? b.tableRowsEnglish
                          : b.tableRowsTamil || []
                        : b.tableRowsTamil?.length
                          ? b.tableRowsTamil
                          : b.tableRowsEnglish || [];
                      const isNoBorder = Boolean(b.tableNoBorder);
                      const disableZebra = Boolean(b.tableDisableZebra || isNoBorder);
                      return (
                        <div
                          key={bIdx}
                          className={`overflow-x-auto ${isNoBorder ? '' : 'rounded-lg border border-slate-300'}`}
                        >
                          <table className="w-full table-fixed text-xs border-collapse">
                            {headers.some((h) => h.trim() !== '') && (
                              <thead className={isNoBorder ? '' : 'bg-slate-100 text-slate-900'}>
                                <tr>
                                  {headers.map((h, hi) => {
                                    const ca = b.tableColAligns?.[hi];
                                    const thAlign =
                                      ca === 'center'
                                        ? 'text-center'
                                        : ca === 'right'
                                          ? 'text-right'
                                          : 'text-left';
                                    const wPct = b.tableColWidthsPct?.[hi];
                                    return (
                                      <th
                                        key={hi}
                                        style={wPct ? { width: `${wPct}%` } : undefined}
                                        className={`${isNoBorder ? 'px-2 py-1' : 'border-b border-r last:border-r-0 border-slate-300 px-2.5 py-1.5'} ${thAlign} font-bold whitespace-pre-wrap break-words`}
                                      >
                                        {renderPreviewCell(
                                          b.tableHeadersTamil?.[hi] || h,
                                          b.tableHeadersEnglish?.[hi] || h
                                        )}
                                      </th>
                                    );
                                  })}
                                </tr>
                              </thead>
                            )}
                            <tbody>
                              {tRows.map((tr, ri) => (
                                <tr
                                  key={ri}
                                  className={`${isNoBorder ? '' : 'border-t border-slate-200'} ${!disableZebra && ri % 2 === 1 ? 'bg-slate-50' : ''}`}
                                >
                                  {tr.map((cell, ci) => {
                                    const ca = b.tableColAligns?.[ci];
                                    const tdAlign =
                                      ca === 'center'
                                        ? 'text-center'
                                        : ca === 'right'
                                          ? 'text-right'
                                          : 'text-left';
                                    const wPct = b.tableColWidthsPct?.[ci];
                                    const colBold = b.tableColBold?.[ci] ? 'font-bold' : '';
                                    const colUl = b.tableColUnderline?.[ci]
                                      ? 'underline underline-offset-4'
                                      : '';
                                    const colIndent = b.tableColFirstLineIndent?.[ci]
                                      ? 'indent-8'
                                      : '';
                                    const colJustify = b.tableColJustify?.[ci]
                                      ? 'text-justify'
                                      : tdAlign;
                                    const colVAlignCls =
                                      b.tableColVAligns?.[ci] === 'center'
                                        ? 'align-middle'
                                        : b.tableColVAligns?.[ci] === 'bottom'
                                          ? 'align-bottom'
                                          : 'align-top';
                                    return (
                                      <td
                                        key={ci}
                                        style={wPct ? { width: `${wPct}%` } : undefined}
                                        className={`${isNoBorder ? 'px-2 py-1' : 'border-r last:border-r-0 border-slate-300 px-2.5 py-1.5'} ${colJustify} ${colBold} ${colUl} ${colIndent} whitespace-pre-wrap break-words ${colVAlignCls}`}
                                      >
                                        {renderPreviewCell(
                                          b.tableRowsTamil?.[ri]?.[ci] || cell,
                                          b.tableRowsEnglish?.[ri]?.[ci] || cell
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }

                    if (b.blockType === 'key_value') {
                      const rawKTa = b.keyTamil || b.tamilText;
                      const rawKEn = b.keyEnglish || b.englishText;
                      const rawVTa = b.valueTamil || '';
                      const rawVEn = b.valueEnglish || '';
                      const k = convertTextForExportField(rawKTa, rawKEn, activePreviewField);
                      const v = convertTextForExportField(rawVTa, rawVEn, activePreviewField);
                      if (k && v) {
                        return (
                          <div key={bIdx} className="space-y-1">
                            <div
                              className={`grid grid-cols-[180px_1fr] gap-2 text-xs sm:text-sm ${b.noBorderBox ? 'py-0.5' : 'border-b border-slate-200 py-1'}`}
                            >
                              <div className="font-semibold text-slate-900 whitespace-pre-wrap">
                                {renderPreviewCell(rawKTa, rawKEn)}
                              </div>
                              <div className="whitespace-pre-wrap text-slate-900">
                                {':  '}
                                {renderPreviewCell(rawVTa, rawVEn)}
                              </div>
                            </div>
                            {b.trailingBlankLine && (
                              <div className="border-b border-slate-300 h-3" />
                            )}
                          </div>
                        );
                      }
                    }

                    const txt = convertTextForExportField(
                      b.tamilText,
                      b.englishText,
                      activePreviewField
                    );
                    const rightTxt =
                      b.rightTamilText || b.rightEnglishText
                        ? convertTextForExportField(
                            b.rightTamilText || '',
                            b.rightEnglishText || '',
                            activePreviewField
                          )
                        : '';
                    if (!txt && !rightTxt) return null;

                    const alignCls =
                      b.align === 'center'
                        ? 'text-center'
                        : b.align === 'right'
                          ? 'text-right'
                          : 'text-left';
                    const indentCls =
                      b.indentLevel && b.indentLevel >= 2
                        ? 'pl-10'
                        : b.indentLevel === 1
                          ? 'pl-5'
                          : '';
                    const firstLineCls = b.firstLineIndent ? 'indent-8' : '';
                    const justifyCls = b.justify ? 'text-justify' : alignCls;
                    const underlineCls = b.underline ? 'underline underline-offset-4' : '';
                    const borderBottomCls = b.borderBottom ? 'border-b border-slate-300 pb-1' : '';

                    if (rightTxt) {
                      const rAlignCls =
                        b.rightAlign === 'right'
                          ? 'text-right'
                          : b.rightAlign === 'left'
                            ? 'text-left'
                            : 'text-center';
                      return (
                        <div
                          key={bIdx}
                          className="grid grid-cols-[48%_52%] gap-3 items-start pt-2"
                        >
                          <div className={`whitespace-pre-wrap ${alignCls} ${indentCls}`}>
                            {renderPreviewCell(b.tamilText, b.englishText)}
                          </div>
                          <div
                            className={`whitespace-pre-wrap ${rAlignCls} ${b.bold ? 'font-bold' : ''}`}
                          >
                            {renderPreviewCell(b.rightTamilText || '', b.rightEnglishText || '')}
                          </div>
                        </div>
                      );
                    }

                    const styleCls =
                      b.blockType === 'title'
                        ? `font-bold text-slate-900 text-sm sm:text-base ${borderBottomCls || 'pb-1'}`
                        : b.blockType === 'heading'
                          ? `${b.bold === false ? 'font-semibold' : 'font-bold'} text-slate-900`
                          : b.blockType === 'list_item'
                            ? 'pl-4'
                            : b.blockType === 'signature'
                              ? `${b.bold ? 'font-bold' : 'font-semibold'} text-slate-900 pt-2`
                              : `${b.bold ? 'font-bold' : ''}`;
                    const pageBreakDivider = b.pageBreakBefore ? (
                      <div
                        style={{ pageBreakBefore: 'always', breakBefore: 'page' }}
                        className="my-4 pt-3 border-t-2 border-dashed border-indigo-300 print:my-0 print:pt-0 print:border-0"
                      >
                        <div className="print:hidden flex justify-center -mt-5 mb-1">
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700">
                            {isEnglishOnly ? 'Page 2' : 'பக்கம் 2'}
                          </span>
                        </div>
                      </div>
                    ) : null;
                    return (
                      <React.Fragment key={bIdx}>
                        {pageBreakDivider}
                        <div
                          className={`whitespace-pre-wrap ${justifyCls} ${indentCls} ${firstLineCls} ${underlineCls} ${borderBottomCls} ${styleCls}`}
                        >
                          {renderPreviewCell(b.tamilText, b.englishText)}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              ) : (
                rows.map((row, idx) => (
                  <div
                    key={row.id || idx}
                    className="space-y-2 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
                  >
                    {EXPORT_FIELD_OPTIONS.filter(
                      (o) => selectedFields.includes(o.key) && row[o.key]?.trim()
                    ).map((o) => {
                      const lt: LegacyFontTarget | null =
                        o.key === 'mclMangai' || o.key === 'mclVaidhegi' || o.key === 'bamini'
                          ? o.key
                          : null;
                      return (
                        <div
                          key={o.key}
                          className={`text-xs sm:text-sm text-slate-900 whitespace-pre-wrap break-words bg-slate-50 rounded-lg px-2.5 py-1.5 ${FIELD_CSS_CLASS[o.key]}`}
                        >
                          {lt && row.tamil ? (
                            <LegacyMixedText unicodeTamil={row.tamil} target={lt} />
                          ) : (
                            row[o.key]
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={handleSaveWord}
            className="tap-target rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Word சேமி (.docx)</span>
          </button>

          <button
            type="button"
            disabled={isGeneratingPdf}
            onClick={handleDownloadPdf}
            className="tap-target rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isGeneratingPdf ? 'PDF உருவாகிறது...' : 'PDF பதிவிறக்கு (.pdf)'}</span>
          </button>

          <button
            type="button"
            onClick={handleDirectPrint}
            className="tap-target rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>நேரடி பிரிண்ட் (Print)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
