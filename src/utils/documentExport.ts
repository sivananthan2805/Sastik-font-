import {
  FontRowPayload,
  LegacyFontTarget,
  splitTamilToLegacyRuns,
  tamilToBamini,
  tamilToMCLMangai,
  tamilToMCLVaidhegi,
} from './tamilFontEngine';
import { StructuredDocBlock } from './paperOcrService';

export interface VideoExportSegment {
  timestamp: string;
  segmentType: 'speech' | 'heading' | 'caption';
  speaker?: string;
  tamilSentence: string;
  englishSentence: string;
  translatedOnlyText: string;
}

export type ExportFieldKey =
  | 'tamil'
  | 'english'
  | 'sakalBharati'
  | 'mclMangai'
  | 'mclVaidhegi'
  | 'bamini';

export const EXPORT_FIELD_OPTIONS: Array<{
  key: ExportFieldKey;
  label: string;
  shortLabel: string;
  wordFont: string;
  color: string;
}> = [
  {
    key: 'tamil',
    label: '1. தமிழ் வார்த்தைகள் (Unicode)',
    shortLabel: 'தமிழ்',
    wordFont: 'Noto Sans Tamil',
    color: '312E81',
  },
  {
    key: 'english',
    label: '2. ஆங்கில மொழிபெயர்ப்பு (English)',
    shortLabel: 'English',
    wordFont: 'Calibri',
    color: '0F172A',
  },
  {
    key: 'sakalBharati',
    label: '3. சகல்பாரதி (Sakal Bharati)',
    shortLabel: 'Sakal Bharati',
    wordFont: 'Sakal Bharati',
    color: '3730A3',
  },
  {
    key: 'mclMangai',
    label: '4. MCL மங்கை (MCL Mangai)',
    shortLabel: 'MCL Mangai',
    wordFont: 'MCL Mangai',
    color: '92400E',
  },
  {
    key: 'mclVaidhegi',
    label: '5. MCL வைதேகி (MCL Vaidehi)',
    shortLabel: 'MCL Vaidehi',
    wordFont: 'MCL Vaidehi',
    color: '6B21A8',
  },
  {
    key: 'bamini',
    label: '6. பாமினி (Bamini)',
    shortLabel: 'Bamini',
    wordFont: 'Bamini',
    color: '065F46',
  },
];

export const ALL_EXPORT_FIELDS: ExportFieldKey[] = EXPORT_FIELD_OPTIONS.map((o) => o.key);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU16(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
}

function writeU32(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
}

function concatArrays(parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildStoredZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const cdChunks: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const sum = crc32(f.data);
    const size = f.data.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    writeU32(lfh, 0, 0x04034b50);
    writeU16(lfh, 4, 20);
    writeU16(lfh, 6, 0x0800);
    writeU16(lfh, 8, 0);
    writeU16(lfh, 10, 0);
    writeU16(lfh, 12, 0x5421);
    writeU32(lfh, 14, sum);
    writeU32(lfh, 18, size);
    writeU32(lfh, 22, size);
    writeU16(lfh, 26, nameBytes.length);
    writeU16(lfh, 28, 0);
    lfh.set(nameBytes, 30);

    localChunks.push(lfh, f.data);

    const cdh = new Uint8Array(46 + nameBytes.length);
    writeU32(cdh, 0, 0x02014b50);
    writeU16(cdh, 4, 20);
    writeU16(cdh, 6, 20);
    writeU16(cdh, 8, 0x0800);
    writeU16(cdh, 10, 0);
    writeU16(cdh, 12, 0);
    writeU16(cdh, 14, 0x5421);
    writeU32(cdh, 16, sum);
    writeU32(cdh, 20, size);
    writeU32(cdh, 24, size);
    writeU16(cdh, 28, nameBytes.length);
    writeU16(cdh, 30, 0);
    writeU16(cdh, 32, 0);
    writeU16(cdh, 34, 0);
    writeU16(cdh, 36, 0);
    writeU32(cdh, 38, 0);
    writeU32(cdh, 42, offset);
    cdh.set(nameBytes, 46);

    cdChunks.push(cdh);
    offset += lfh.length + size;
  }

  const cdBytes = concatArrays(cdChunks);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, 0);
  writeU16(eocd, 6, 0);
  writeU16(eocd, 8, files.length);
  writeU16(eocd, 10, files.length);
  writeU32(eocd, 12, cdBytes.length);
  writeU32(eocd, 16, offset);
  writeU16(eocd, 20, 0);

  return concatArrays([...localChunks, cdBytes, eocd]);
}

function escapeXml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function makeParagraph(
  text: string,
  options?: {
    bold?: boolean;
    underline?: boolean;
    sizeHalfPt?: number;
    color?: string;
    font?: string;
    legacyTarget?: LegacyFontTarget;
    spacingBefore?: number;
    spacingAfter?: number;
    align?: 'left' | 'center' | 'right';
    justify?: boolean;
    indentLeft?: number;
    firstLineIndent?: number;
    firstLineBold?: boolean;
    shadingFill?: string;
    borderBottomColor?: string;
  }
): string {
  const underlineXml = options?.underline ? '<w:u w:val="single"/>' : '';
  const size = options?.sizeHalfPt ?? 22;
  const colorXml = options?.color ? `<w:color w:val="${options.color}"/>` : '';
  const font = options?.font ?? 'Noto Sans Tamil';
  const legacyFontXml = `<w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}" w:cs="${escapeXml(font)}"/>`;
  const englishFontXml = `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>`;
  const spacingBefore = options?.spacingBefore ?? 0;
  const spacingAfter = options?.spacingAfter ?? 120;
  const jcVal = options?.justify
    ? 'both'
    : options?.align && options.align !== 'left'
      ? options.align
      : '';
  const jcXml = jcVal ? `<w:jc w:val="${jcVal}"/>` : '';
  const indAttrs: string[] = [];
  if (options?.indentLeft) indAttrs.push(`w:left="${options.indentLeft}"`);
  if (options?.firstLineIndent) indAttrs.push(`w:firstLine="${options.firstLineIndent}"`);
  const indXml = indAttrs.length > 0 ? `<w:ind ${indAttrs.join(' ')}/>` : '';
  const shdXml = options?.shadingFill
    ? `<w:shd w:val="clear" w:color="auto" w:fill="${options.shadingFill}"/>`
    : '';
  const pBdrXml = options?.borderBottomColor
    ? `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="${options.borderBottomColor}"/></w:pBdr>`
    : '';

  const buildRunContentXml = (str: string, leadingBr = false): string => {
    const tabParts = str.split('\t');
    return tabParts
      .map((seg, tIdx) => {
        const prefix = `${leadingBr && tIdx === 0 ? '<w:br/>' : ''}${tIdx > 0 ? '<w:tab/>' : ''}`;
        return `${prefix}<w:t xml:space="preserve">${escapeXml(seg)}</w:t>`;
      })
      .join('');
  };

  const buildLineRunsXml = (line: string, leadingBr: boolean, lineBoldXml: string): string => {
    if (options?.legacyTarget && line) {
      const mixedRuns = splitTamilToLegacyRuns(line, options.legacyTarget);
      if (mixedRuns.length > 0) {
        return mixedRuns
          .map((mr, rIdx) => {
            const rf = mr.isEnglish ? englishFontXml : legacyFontXml;
            const br = leadingBr && rIdx === 0;
            return `<w:r><w:rPr>${rf}${lineBoldXml}${underlineXml}${colorXml}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>${buildRunContentXml(mr.text, br)}</w:r>`;
          })
          .join('');
      }
    }
    return `<w:r><w:rPr>${legacyFontXml}${lineBoldXml}${underlineXml}${colorXml}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>${buildRunContentXml(line, leadingBr)}</w:r>`;
  };

  const lines = String(text || '').split(/\r?\n/);

  // In OOXML, <w:br/> inside a justified paragraph (<w:jc w:val="both"/>) forces Word
  // to stretch short lines across the full page width. Emit separate <w:p> elements instead.
  if (options?.justify && lines.length > 1) {
    return lines
      .map((line, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === lines.length - 1;
        const lineBefore = isFirst ? spacingBefore : 0;
        const lineAfter = isLast ? spacingAfter : 40;
        const lineIndAttrs: string[] = [];
        if (options?.indentLeft) lineIndAttrs.push(`w:left="${options.indentLeft}"`);
        if (isFirst && options?.firstLineIndent) {
          lineIndAttrs.push(`w:firstLine="${options.firstLineIndent}"`);
        }
        const lineIndXml = lineIndAttrs.length > 0 ? `<w:ind ${lineIndAttrs.join(' ')}/>` : '';
        const lineBdrXml = isLast ? pBdrXml : '';
        const lineBoldXml =
          options?.bold || (options?.firstLineBold && isFirst) ? '<w:b/>' : '';
        const lineJcXml = line.trim().length > 0 ? jcXml : '';
        return `<w:p><w:pPr>${lineBdrXml}${shdXml}<w:spacing w:before="${lineBefore}" w:after="${lineAfter}" w:line="276" w:lineRule="auto"/>${lineIndXml}${lineJcXml}</w:pPr>${buildLineRunsXml(line, false, lineBoldXml)}</w:p>`;
      })
      .join('');
  }

  const runs = lines
    .map((line, idx) => {
      const lineBoldXml =
        options?.bold || (options?.firstLineBold && idx === 0) ? '<w:b/>' : '';
      return buildLineRunsXml(line, idx > 0, lineBoldXml);
    })
    .join('');

  return `<w:p><w:pPr>${pBdrXml}${shdXml}<w:spacing w:before="${spacingBefore}" w:after="${spacingAfter}" w:line="276" w:lineRule="auto"/>${indXml}${jcXml}</w:pPr>${runs}</w:p>`;
}

function makePageBreakParagraph(): string {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

function makeWordTable(
  headers: string[],
  rows: string[][],
  options?: {
    font?: string;
    legacyTarget?: LegacyFontTarget;
    sizeHalfPt?: number;
    headerBg?: string;
    borderColor?: string;
    hideHeader?: boolean;
    boldFirstCol?: boolean;
    colWidthsPct?: number[];
    colAligns?: ('left' | 'center' | 'right')[];
    colBold?: boolean[];
    colUnderline?: boolean[];
    colFirstLineIndent?: boolean[];
    colJustify?: boolean[];
    colVAligns?: ('top' | 'center' | 'bottom')[];
    noBorder?: boolean;
    disableZebra?: boolean;
    vAlign?: 'top' | 'center' | 'bottom';
  }
): string {
  const font = options?.font ?? 'Noto Sans Tamil';
  const size = options?.sizeHalfPt ?? 20;
  const headerBg = options?.headerBg ?? '312E81';
  const borderColor = options?.borderColor ?? '475569';
  const noBorder = Boolean(options?.noBorder);
  const disableZebra = Boolean(options?.disableZebra);
  const vAlign = options?.vAlign ?? 'top';
  const totalWidth = 9638; // ~17cm printable width on A4 with 2cm margins
  const colCount = Math.max(
    headers.length,
    ...rows.map((r) => r.length),
    1
  );

  const widths: number[] = [];
  if (options?.colWidthsPct && options.colWidthsPct.length === colCount) {
    for (const pct of options.colWidthsPct) {
      widths.push(Math.max(500, Math.round((totalWidth * pct) / 100)));
    }
  } else {
    const each = Math.floor(totalWidth / colCount);
    for (let i = 0; i < colCount; i++) widths.push(each);
  }

  const gridCols = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');

  const buildCell = (
    text: string,
    colIdx: number,
    opts: { isHeader?: boolean; isBold?: boolean; bg?: string; color?: string }
  ) => {
    const w = widths[colIdx] ?? Math.floor(totalWidth / colCount);
    const shd = opts.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.bg}"/>` : '';
    const para = makeParagraph(text, {
      font,
      legacyTarget: options?.legacyTarget,
      sizeHalfPt: opts.isHeader ? Math.max(20, size) : size,
      bold: Boolean(opts.isHeader || opts.isBold || options?.colBold?.[colIdx]),
      underline: Boolean(!opts.isHeader && options?.colUnderline?.[colIdx]),
      color: opts.color || (opts.isHeader ? 'FFFFFF' : '0F172A'),
      align: options?.colAligns?.[colIdx] || 'left',
      justify: Boolean(!opts.isHeader && options?.colJustify?.[colIdx]),
      firstLineIndent: !opts.isHeader && options?.colFirstLineIndent?.[colIdx] ? 540 : undefined,
      spacingAfter: noBorder ? 40 : 60,
    });
    const marTop = noBorder ? 30 : 90;
    const marSide = noBorder ? 60 : 130;
    const cellVAlign = (!opts.isHeader && options?.colVAligns?.[colIdx]) || vAlign;
    return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="${marTop}" w:type="dxa"/><w:bottom w:w="${marTop}" w:type="dxa"/><w:left w:w="${marSide}" w:type="dxa"/><w:right w:w="${marSide}" w:type="dxa"/></w:tcMar><w:vAlign w:val="${cellVAlign}"/></w:tcPr>${para}</w:tc>`;
  };

  const rowXmls: string[] = [];
  if (!options?.hideHeader && headers.some((h) => String(h || '').trim() !== '')) {
    const cells = Array.from({ length: colCount }, (_, i) =>
      buildCell(headers[i] ?? '', i, { isHeader: true, bg: headerBg, color: 'FFFFFF' })
    ).join('');
    rowXmls.push(`<w:tr><w:trPr><w:tblHeader/></w:trPr>${cells}</w:tr>`);
  }

  rows.forEach((r, rIdx) => {
    const bg = disableZebra || noBorder ? '' : rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    const cells = Array.from({ length: colCount }, (_, i) =>
      buildCell(r[i] ?? '', i, {
        bg: bg || undefined,
        isBold: Boolean(options?.boldFirstCol && i === 0),
        color: options?.boldFirstCol && i === 0 ? '1E1B4B' : '0F172A',
      })
    ).join('');
    rowXmls.push(`<w:tr>${cells}</w:tr>`);
  });

  const bordersXml = noBorder
    ? `<w:tblBorders>
        <w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>
      </w:tblBorders>`
    : `<w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
        <w:left w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
        <w:right w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
        <w:insideH w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
        <w:insideV w:val="single" w:sz="6" w:space="0" w:color="${borderColor}"/>
      </w:tblBorders>`;

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalWidth}" w:type="dxa"/>
      <w:tblLayout w:type="fixed"/>
      ${bordersXml}
    </w:tblPr>
    <w:tblGrid>${gridCols}</w:tblGrid>
    ${rowXmls.join('')}
  </w:tbl>`;
}

function stripOuterEmptyLinesPreserveIndent(raw: string): string {
  return String(raw || '')
    .replace(/^(?:[ \t]*\r?\n)+/, '')
    .replace(/(?:\r?\n[ \t]*)+$/, '')
    .replace(/[ \t]+$/, '');
}

export function convertTextForExportField(
  tamilText: string,
  englishText: string,
  fieldKey: ExportFieldKey
): string {
  if (fieldKey === 'english') {
    const raw = englishText || tamilText || '';
    return raw.trim() ? stripOuterEmptyLinesPreserveIndent(raw) : '';
  }
  const taRaw = tamilText || '';
  if (!taRaw.trim()) {
    const enRaw = englishText || '';
    return enRaw.trim() ? stripOuterEmptyLinesPreserveIndent(enRaw) : '';
  }
  const ta = stripOuterEmptyLinesPreserveIndent(taRaw);
  if (fieldKey === 'tamil' || fieldKey === 'sakalBharati') return ta;
  if (fieldKey === 'mclMangai') return tamilToMCLMangai(ta);
  if (fieldKey === 'mclVaidhegi') return tamilToMCLVaidhegi(ta);
  return tamilToBamini(ta);
}

interface WordMediaAsset {
  rId: string;
  fileName: string;
  ext: 'jpeg' | 'png';
  bytes: Uint8Array;
  cx: number;
  cy: number;
}

function makeWordImageParagraph(
  asset: WordMediaAsset,
  align: 'left' | 'center' | 'right' = 'center',
  docPrId = 1
): string {
  return `<w:p>
    <w:pPr><w:jc w:val="${align}"/><w:spacing w:before="40" w:after="100"/></w:pPr>
    <w:r>
      <w:drawing>
        <wp:inline distT="0" distB="0" distL="0" distR="0">
          <wp:extent cx="${asset.cx}" cy="${asset.cy}"/>
          <wp:docPr id="${docPrId}" name="Emblem ${docPrId}"/>
          <wp:cNvGraphicFramePr>
            <a:graphicFrameLocks noChangeAspect="1"/>
          </wp:cNvGraphicFramePr>
          <a:graphic>
            <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
              <pic:pic>
                <pic:nvPicPr>
                  <pic:cNvPr id="0" name="${asset.fileName}"/>
                  <pic:cNvPicPr/>
                </pic:nvPicPr>
                <pic:blipFill>
                  <a:blip r:embed="${asset.rId}"/>
                  <a:stretch><a:fillRect/></a:stretch>
                </pic:blipFill>
                <pic:spPr>
                  <a:xfrm>
                    <a:off x="0" y="0"/>
                    <a:ext cx="${asset.cx}" cy="${asset.cy}"/>
                  </a:xfrm>
                  <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                </pic:spPr>
              </pic:pic>
            </a:graphicData>
          </a:graphic>
        </wp:inline>
      </w:drawing>
    </w:r>
  </w:p>`;
}

function wrapDocumentXml(bodyParts: string[], mediaAssets: WordMediaAsset[] = []): Uint8Array {
  const encoder = new TextEncoder();
  const hasMedia = mediaAssets.length > 0;
  const docNs = hasMedia
    ? `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`
    : `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${docNs}>
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1000" w:right="1134" w:bottom="1000" w:left="1134"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const extraContentTypes = hasMedia
    ? `\n  <Default Extension="jpeg" ContentType="image/jpeg"/>\n  <Default Extension="png" ContentType="image/png"/>`
    : '';

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>${extraContentTypes}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const zipFiles: Array<{ name: string; data: Uint8Array }> = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(relsXml) },
    { name: 'word/document.xml', data: encoder.encode(documentXml) },
  ];

  if (hasMedia) {
    const docRelsItems = mediaAssets
      .map(
        (m) =>
          `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.fileName}"/>`
      )
      .join('\n  ');
    const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${docRelsItems}
</Relationships>`;
    zipFiles.push({
      name: 'word/_rels/document.xml.rels',
      data: encoder.encode(docRelsXml),
    });
    for (const m of mediaAssets) {
      zipFiles.push({ name: `word/media/${m.fileName}`, data: m.bytes });
    }
  }

  return buildStoredZip(zipFiles);
}

function renderStructuredBlocksForField(
  blocks: StructuredDocBlock[],
  fieldKey: ExportFieldKey,
  font: string,
  accentColor: string,
  mediaByUrl?: Map<string, WordMediaAsset>
): string[] {
  const parts: string[] = [];
  const legacyTarget: LegacyFontTarget | undefined = isLegacyExportField(fieldKey)
    ? (fieldKey as LegacyFontTarget)
    : undefined;
  const pickWordText = (ta: string, en: string): string => {
    if (legacyTarget) {
      const raw = ta || en || '';
      return raw.trim() ? stripOuterEmptyLinesPreserveIndent(raw) : '';
    }
    return convertTextForExportField(ta, en, fieldKey);
  };
  let pendingKeyValues: Array<{ key: string; val: string; trailingBlankLine?: boolean }> = [];
  let pendingNoBorder = false;

  const flushKeyValues = () => {
    if (pendingKeyValues.length === 0) return;
    if (pendingNoBorder) {
      for (const item of pendingKeyValues) {
        parts.push(
          makeWordTable([], [[item.key, `:  ${item.val}`]], {
            font,
            legacyTarget,
            sizeHalfPt: 22,
            hideHeader: true,
            boldFirstCol: false,
            noBorder: true,
            disableZebra: true,
            vAlign: 'top',
            colWidthsPct: [56, 44],
          })
        );
        if (item.trailingBlankLine) {
          parts.push(
            makeParagraph('________________________________________', {
              font,
              sizeHalfPt: 20,
              color: '0F172A',
              spacingBefore: 160,
              spacingAfter: 180,
            })
          );
        }
      }
      parts.push(makeParagraph('', { spacingAfter: 60 }));
    } else {
      parts.push(
        makeWordTable(
          [],
          pendingKeyValues.map((item) => [item.key, item.val]),
          {
            font,
            legacyTarget,
            sizeHalfPt: 22,
            borderColor: '475569',
            hideHeader: true,
            boldFirstCol: true,
            disableZebra: true,
            vAlign: 'top',
            colWidthsPct: [38, 62],
          }
        )
      );
      parts.push(makeParagraph('', { spacingAfter: 80 }));
    }
    pendingKeyValues = [];
    pendingNoBorder = false;
  };

  for (const b of blocks) {
    if (b.pageBreakBefore) {
      flushKeyValues();
      parts.push(makePageBreakParagraph());
    }
    if (b.blockType === 'key_value') {
      const k = pickWordText(b.keyTamil || b.tamilText, b.keyEnglish || b.englishText);
      const v = pickWordText(b.valueTamil || '', b.valueEnglish || '');
      if (k && (v || b.valueTamil !== undefined || b.valueEnglish !== undefined)) {
        const isUnboxed = Boolean(b.noBorderBox);
        if (pendingKeyValues.length > 0 && pendingNoBorder !== isUnboxed) {
          flushKeyValues();
        }
        pendingNoBorder = isUnboxed;
        pendingKeyValues.push({ key: k, val: v || '________', trailingBlankLine: b.trailingBlankLine });
        continue;
      }
    }

    flushKeyValues();

    if (b.blockType === 'table') {
      const headers = (fieldKey === 'english' ? b.tableHeadersEnglish : b.tableHeadersTamil) || [];
      const rows = (fieldKey === 'english' ? b.tableRowsEnglish : b.tableRowsTamil) || [];
      const fallbackHeaders = headers.length > 0 ? headers : b.tableHeadersTamil || b.tableHeadersEnglish || [];
      const fallbackRows = rows.length > 0 ? rows : b.tableRowsTamil || b.tableRowsEnglish || [];

      if (fallbackHeaders.length > 0 || fallbackRows.length > 0) {
        const mappedHeaders = fallbackHeaders.map((h, i) =>
          pickWordText(
            (b.tableHeadersTamil && b.tableHeadersTamil[i]) || h,
            (b.tableHeadersEnglish && b.tableHeadersEnglish[i]) || h
          )
        );
        const mappedRows = fallbackRows.map((row, rIdx) =>
          row.map((cell, cIdx) =>
            pickWordText(
              b.tableRowsTamil?.[rIdx]?.[cIdx] || cell,
              b.tableRowsEnglish?.[rIdx]?.[cIdx] || cell
            )
          )
        );
        parts.push(
          makeWordTable(mappedHeaders, mappedRows, {
            font,
            legacyTarget,
            sizeHalfPt: 21,
            headerBg: accentColor,
            borderColor: '334155',
            noBorder: Boolean(b.tableNoBorder),
            disableZebra: b.tableDisableZebra ?? true,
            vAlign: 'top',
            colWidthsPct: b.tableColWidthsPct,
            colAligns: b.tableColAligns,
            colBold: b.tableColBold,
            colUnderline: b.tableColUnderline,
            colFirstLineIndent: b.tableColFirstLineIndent,
            colJustify: b.tableColJustify,
            colVAligns: b.tableColVAligns,
          })
        );
        parts.push(makeParagraph('', { spacingAfter: 80 }));
        continue;
      }
    }

    if (b.blockType === 'image' && b.imageUrl) {
      const asset = mediaByUrl?.get(b.imageUrl);
      if (asset) {
        parts.push(makeWordImageParagraph(asset, b.align || 'center', parts.length + 1));
      }
      continue;
    }

    const txt = pickWordText(b.tamilText, b.englishText);
    const rightTxt =
      b.rightTamilText || b.rightEnglishText
        ? pickWordText(b.rightTamilText || '', b.rightEnglishText || '')
        : '';

    if (rightTxt || (txt && (b.rightTamilText || b.rightEnglishText))) {
      parts.push(
        makeWordTable([], [[txt, rightTxt]], {
          font,
          legacyTarget,
          sizeHalfPt: 22,
          hideHeader: true,
          noBorder: true,
          disableZebra: true,
          vAlign: 'top',
          colWidthsPct: [48, 52],
          colAligns: [b.align || 'left', b.rightAlign || 'center'],
          colBold: b.bold ? [false, true] : undefined,
        })
      );
      parts.push(makeParagraph('', { spacingAfter: 80 }));
      continue;
    }

    if (!txt) continue;

    const indentLeftDxa = b.indentLevel ? b.indentLevel * 720 : undefined;
    const firstLineDxa = b.firstLineIndent ? 720 : undefined;

    if (b.blockType === 'title') {
      parts.push(
        makeParagraph(txt, {
          font,
          legacyTarget,
          bold: b.bold ?? true,
          underline: b.underline,
          sizeHalfPt: 28,
          color: '0F172A',
          align: b.align || 'center',
          spacingBefore: 60,
          spacingAfter: 160,
          borderBottomColor: b.borderBottom ? 'CBD5E1' : undefined,
        })
      );
    } else if (b.blockType === 'heading') {
      parts.push(
        makeParagraph(txt, {
          font,
          legacyTarget,
          bold: b.bold ?? true,
          underline: b.underline,
          sizeHalfPt: 23,
          color: '0F172A',
          align: b.align || 'left',
          indentLeft: indentLeftDxa,
          spacingBefore: 100,
          spacingAfter: 80,
        })
      );
    } else if (b.blockType === 'list_item') {
      parts.push(
        makeParagraph(txt, {
          font,
          legacyTarget,
          bold: b.bold,
          underline: b.underline,
          sizeHalfPt: 22,
          color: '0F172A',
          align: b.align || 'left',
          justify: b.justify,
          indentLeft: indentLeftDxa ?? 360,
          spacingAfter: 80,
        })
      );
    } else if (b.blockType === 'signature') {
      parts.push(
        makeParagraph(txt, {
          font,
          legacyTarget,
          bold: b.bold ?? false,
          underline: b.underline,
          sizeHalfPt: 22,
          color: '0F172A',
          align: b.align || 'right',
          spacingBefore: 180,
          spacingAfter: 100,
        })
      );
    } else {
      parts.push(
        makeParagraph(txt, {
          font,
          legacyTarget,
          bold: b.bold,
          underline: b.underline,
          sizeHalfPt: 22,
          color: '0F172A',
          align: b.align || 'left',
          justify: b.justify,
          indentLeft: indentLeftDxa,
          firstLineIndent: firstLineDxa,
          firstLineBold: b.firstLineBold,
          spacingAfter: 100,
        })
      );
    }

    if (b.trailingBlankLine) {
      parts.push(
        makeParagraph('________________________________________', {
          font,
          sizeHalfPt: 20,
          color: '0F172A',
          spacingBefore: 120,
          spacingAfter: 140,
        })
      );
    }
  }

  flushKeyValues();
  return parts;
}

export function createStructuredWordDocxBytes(
  blocks: StructuredDocBlock[],
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  _title = '',
  mediaByUrl?: Map<string, WordMediaAsset>
): Uint8Array {
  const activeOpts = EXPORT_FIELD_OPTIONS.filter((o) =>
    (selectedFields.length > 0 ? selectedFields : ALL_EXPORT_FIELDS).includes(o.key)
  );

  const bodyParts: string[] = [];

  activeOpts.forEach((opt, idx) => {
    if (idx > 0) {
      bodyParts.push(makePageBreakParagraph());
    }
    bodyParts.push(
      ...renderStructuredBlocksForField(blocks, opt.key, opt.wordFont, opt.color, mediaByUrl)
    );
  });

  const mediaAssets = mediaByUrl ? Array.from(mediaByUrl.values()) : [];
  return wrapDocumentXml(bodyParts, mediaAssets);
}

async function preloadWordMediaAssets(
  blocks: StructuredDocBlock[]
): Promise<Map<string, WordMediaAsset>> {
  const map = new Map<string, WordMediaAsset>();
  const seen = new Set<string>();
  let idx = 0;

  for (const b of blocks) {
    if (b.blockType !== 'image' || !b.imageUrl || seen.has(b.imageUrl)) continue;
    seen.add(b.imageUrl);
    try {
      const resp = await fetch(b.imageUrl);
      if (!resp.ok) continue;
      const buf = new Uint8Array(await resp.arrayBuffer());
      const isPng = b.imageUrl.toLowerCase().endsWith('.png');
      const ext: 'jpeg' | 'png' = isPng ? 'png' : 'jpeg';
      const widthPx = b.imageWidthPx || 104;
      const heightPx = Math.round(widthPx * 0.97);
      // 1 px = 9525 EMU
      idx += 1;
      map.set(b.imageUrl, {
        rId: `rIdImg${idx}`,
        fileName: `image${idx}.${ext}`,
        ext,
        bytes: buf,
        cx: widthPx * 9525,
        cy: heightPx * 9525,
      });
    } catch {
      // Skip image gracefully if unreachable
    }
  }
  return map;
}

export async function exportStructuredLayoutToWordDocx(
  blocks: StructuredDocBlock[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  title = 'சஷ்டிக் font — புகைப்பட ஆவணம் (அதே வடிவமைப்பு)'
): Promise<void> {
  const mediaByUrl = await preloadWordMediaAssets(blocks);
  const bytes = createStructuredWordDocxBytes(blocks, selectedFields, title, mediaByUrl);
  saveBinaryOrTextFile(
    bytes,
    filename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function createVideoWordDocxBytes(
  segments: VideoExportSegment[],
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  _title = ''
): Uint8Array {
  const activeOpts = EXPORT_FIELD_OPTIONS.filter((o) =>
    (selectedFields.length > 0 ? selectedFields : ALL_EXPORT_FIELDS).includes(o.key)
  );

  const bodyParts: string[] = [];

  const summaryRows = segments.map((seg, i) => [
    `${i + 1}. ${seg.timestamp || ''}`.trim(),
    seg.speaker ? `${seg.speaker}: ${seg.translatedOnlyText}` : seg.translatedOnlyText,
  ]);
  bodyParts.push(
    makeWordTable(['நேரம் (Time)', 'மொழிபெயர்ப்பு வாக்கியம்'], summaryRows, {
      font: 'Noto Sans Tamil',
      sizeHalfPt: 21,
      headerBg: '312E81',
      borderColor: 'CBD5E1',
      boldFirstCol: true,
      colWidthsPct: [24, 76],
    })
  );

  // Every sentence converted into each selected Font without font-name headings
  activeOpts.forEach((opt) => {
    bodyParts.push(makePageBreakParagraph());

    const fontTableRows = segments.map((seg, i) => {
      const converted = convertTextForExportField(
        seg.tamilSentence,
        seg.englishSentence,
        opt.key
      );
      return [`${i + 1}. ${seg.timestamp || ''}`.trim(), converted];
    });

    bodyParts.push(
      makeWordTable(['நேரம்', 'வாக்கியம்'], fontTableRows, {
        font: opt.wordFont,
        sizeHalfPt: 21,
        headerBg: opt.color,
        borderColor: 'CBD5E1',
        boldFirstCol: false,
        colWidthsPct: [22, 78],
      })
    );
  });

  return wrapDocumentXml(bodyParts);
}

export function exportVideoTranslationToWordDocx(
  segments: VideoExportSegment[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  title = 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு'
): void {
  const bytes = createVideoWordDocxBytes(segments, selectedFields, title);
  saveBinaryOrTextFile(
    bytes,
    filename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function createWordDocxBytes(
  rows: FontRowPayload[],
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  _title = ''
): Uint8Array {
  const activeSet = new Set<ExportFieldKey>(
    selectedFields.length > 0 ? selectedFields : ALL_EXPORT_FIELDS
  );

  const bodyParts: string[] = [];

  rows.forEach((row, index) => {
    for (const opt of EXPORT_FIELD_OPTIONS) {
      if (!activeSet.has(opt.key)) continue;
      const val = row[opt.key];
      if (!val || !val.trim()) continue;
      const legacyTarget: LegacyFontTarget | undefined = isLegacyExportField(opt.key)
        ? (opt.key as LegacyFontTarget)
        : undefined;
      bodyParts.push(
        makeParagraph(legacyTarget && row.tamil ? row.tamil : val, {
          sizeHalfPt: 24,
          font: opt.wordFont,
          legacyTarget: legacyTarget && row.tamil ? legacyTarget : undefined,
          color: '0F172A',
          spacingAfter: 160,
        })
      );
    }

    if (index < rows.length - 1) {
      bodyParts.push(
        makeParagraph('────────────────────────────────────────', {
          sizeHalfPt: 18,
          color: 'CBD5E1',
          spacingAfter: 200,
        })
      );
    }
  });

  return wrapDocumentXml(bodyParts);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function saveBinaryOrTextFile(
  data: string | Uint8Array,
  filename: string,
  mimeType: string
): void {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;

  if (window.AndroidApkBridge?.saveFile) {
    window.AndroidApkBridge.saveFile(filename, mimeType, uint8ToBase64(bytes));
    return;
  }

  const exactBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([exactBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function exportRowsToWordDocx(
  rows: FontRowPayload[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  title = 'சஷ்டிக் font — தமிழ் & ஆங்கிலம்'
): void {
  const docxBytes = createWordDocxBytes(rows, selectedFields, title);
  saveBinaryOrTextFile(
    docxBytes,
    filename,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

// --- Pure Browser Canvas-to-PDF Generator (100% reliable Tamil Unicode PDF without fonts issues) ---
export function assemblePdfFromJpegPages(
  pages: Array<{ width: number; height: number; jpegBytes: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // obj 0 is free
  let cursor = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..n-1):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imgObj = 5 + i * 3
  const pageRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');

  offsets[1] = cursor;
  pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  offsets[2] = cursor;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>\nendobj\n`);

  const A4_W = 595.28;
  const A4_H = 841.89;

  pages.forEach((p, i) => {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imgId = 5 + i * 3;
    const imgName = `/Im${i + 1}`;
    const streamStr = `q\n${A4_W} 0 0 ${A4_H} 0 0 cm\n${imgName} Do\nQ\n`;

    offsets[pageId] = cursor;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << ${imgName} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    offsets[contentId] = cursor;
    pushStr(
      `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`
    );

    offsets[imgId] = cursor;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr(`\nendstream\nendobj\n`);
  });

  const xrefOffset = cursor;
  const totalObjs = 2 + pages.length * 3 + 1;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < totalObjs; i++) {
    const offStr = String(offsets[i]).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return concatArrays(chunks);
}

interface WrappedPdfLine {
  text: string;
  extraX: number;
  isLastInPara: boolean;
}

function wrapCanvasLinesWithLayout(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseIndentPx = 0,
  firstLineIndentPx = 0
): WrappedPdfLine[] {
  const out: WrappedPdfLine[] = [];
  const paragraphs = String(text || '').split(/\r?\n/);

  for (const rawPara of paragraphs) {
    if (!rawPara.trim()) {
      out.push({ text: '', extraX: baseIndentPx, isLastInPara: true });
      continue;
    }
    // Preserve horizontal leading spaces/tabs on first line when explicit indent isn't set
    const leadingMatch = rawPara.match(/^([ \t]+)/);
    let leadingPx = 0;
    let cleanPara = rawPara;
    if (leadingMatch) {
      const expanded = leadingMatch[1].replace(/\t/g, '    ');
      if (firstLineIndentPx === 0 && baseIndentPx === 0) {
        const spaceW = Math.max(4, ctx.measureText(' ').width);
        leadingPx = Math.min(maxWidth * 0.45, expanded.length * spaceW);
      }
      cleanPara = rawPara.slice(leadingMatch[1].length);
    }

    const firstIndent = baseIndentPx + firstLineIndentPx + leadingPx;
    const words = cleanPara.trim().split(/\s+/);
    let current = '';
    let isFirstWrappedLine = true;

    const getAvailW = () =>
      Math.max(60, maxWidth - (isFirstWrappedLine ? firstIndent : baseIndentPx));
    const getExtraX = () => (isFirstWrappedLine ? firstIndent : baseIndentPx);

    for (const word of words) {
      const avail = getAvailW();
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= avail) {
        current = candidate;
      } else {
        if (current) {
          out.push({ text: current, extraX: getExtraX(), isLastInPara: false });
          isFirstWrappedLine = false;
        }
        const nextAvail = getAvailW();
        if (ctx.measureText(word).width > nextAvail) {
          let buf = '';
          for (const ch of Array.from(word)) {
            if (ctx.measureText(buf + ch).width > nextAvail) {
              out.push({ text: buf, extraX: getExtraX(), isLastInPara: false });
              isFirstWrappedLine = false;
              buf = ch;
            } else {
              buf += ch;
            }
          }
          current = buf;
        } else {
          current = word;
        }
      }
    }
    if (current) {
      out.push({ text: current, extraX: getExtraX(), isLastInPara: true });
    }
  }
  return out;
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  return wrapCanvasLinesWithLayout(ctx, text, maxWidth).map((l) => l.text);
}

function drawJustifiedPdfLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baselineY: number,
  targetWidth: number
): void {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1) {
    ctx.fillText(text, x, baselineY);
    return;
  }
  const wordsWidth = words.reduce((sum, w) => sum + ctx.measureText(w).width, 0);
  const gapTotal = Math.max(0, targetWidth - wordsWidth);
  const gapEach = gapTotal / (words.length - 1);
  // Avoid stretched rivers if line is almost empty
  if (gapEach > 28) {
    ctx.fillText(text, x, baselineY);
    return;
  }
  let curX = x;
  for (let i = 0; i < words.length; i++) {
    ctx.fillText(words[i], curX, baselineY);
    curX += ctx.measureText(words[i]).width + gapEach;
  }
}

function isLegacyExportField(key: ExportFieldKey): boolean {
  return key === 'mclMangai' || key === 'mclVaidhegi' || key === 'bamini';
}

function isFontLoadedInBrowser(fontName: string): boolean {
  if (typeof document === 'undefined' || !document.fonts?.check) return false;
  try {
    return document.fonts.check(`16px "${fontName}"`);
  } catch {
    return false;
  }
}

function getExportFontMetrics(opt: { key: ExportFieldKey; wordFont: string }): {
  fontStack: string;
  isUnloadedLegacy: boolean;
} {
  if (isLegacyExportField(opt.key)) {
    const loaded = isFontLoadedInBrowser(opt.wordFont);
    return {
      // Legacy Tamil fonts (MCL Mangai, MCL Vaidehi, Bamini) are proportional fonts, NOT monospace.
      // Falling back to monospace makes ASCII-encoded glyphs ~1.4x wider and breaks alignment.
      fontStack: loaded
        ? `"${opt.wordFont}", sans-serif`
        : `"${opt.wordFont}", "Plus Jakarta Sans", "Arial", "Noto Sans Tamil", sans-serif`,
      isUnloadedLegacy: !loaded,
    };
  }
  return {
    fontStack: `"${opt.wordFont}", "Noto Sans Tamil", "Plus Jakarta Sans", sans-serif`,
    isUnloadedLegacy: false,
  };
}

export async function exportRowsToPdf(
  rows: FontRowPayload[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  _title = ''
): Promise<void> {
  const W = 1240;
  const H = 1754;
  const MARGIN = 84;
  const CONTENT_W = W - MARGIN * 2;
  const activeSet = new Set<ExportFieldKey>(
    selectedFields.length > 0 ? selectedFields : ALL_EXPORT_FIELDS
  );

  const pages: Array<{ width: number; height: number; jpegBytes: Uint8Array }> = [];

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    return { canvas, ctx };
  };

  let { canvas, ctx } = createPageCanvas();
  let y = MARGIN;

  const flushPage = async () => {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const jpegBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      jpegBytes[i] = bin.charCodeAt(i);
    }
    pages.push({ width: W, height: H, jpegBytes });
  };

  const ensureSpace = async (neededH: number) => {
    if (y + neededH > H - MARGIN) {
      await flushPage();
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      y = MARGIN;
    }
  };

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];

    for (const opt of EXPORT_FIELD_OPTIONS) {
      if (!activeSet.has(opt.key)) continue;
      const val = row[opt.key];
      if (!val || !val.trim()) continue;

      const { fontStack, isUnloadedLegacy } = getExportFontMetrics(opt);
      const fontSize = isUnloadedLegacy ? 21 : 25;
      const lineStep = isUnloadedLegacy ? 30 : 34;
      const legacyTarget: LegacyFontTarget | undefined = isLegacyExportField(opt.key)
        ? (opt.key as LegacyFontTarget)
        : undefined;
      ctx.fillStyle = '#0f172a';
      ctx.font = `${fontSize}px ${fontStack}`;
      const srcForWrap = legacyTarget && row.tamil ? row.tamil : val;
      const lines = wrapCanvasLines(ctx, srcForWrap, CONTENT_W);
      for (const line of lines) {
        await ensureSpace(lineStep + 2);
        if (legacyTarget && row.tamil) {
          let cursorX = MARGIN;
          const runs = splitTamilToLegacyRuns(line, legacyTarget);
          for (const run of runs) {
            ctx.font = run.isEnglish
              ? `${fontSize}px "Times New Roman", Arial, sans-serif`
              : `${fontSize}px ${fontStack}`;
            ctx.fillText(run.text, cursorX, y + fontSize - 1);
            cursorX += ctx.measureText(run.text).width;
          }
        } else {
          ctx.font = `${fontSize}px ${fontStack}`;
          ctx.fillText(line, MARGIN, y + fontSize - 1);
        }
        y += lineStep;
      }
      y += 18;
    }

    if (idx < rows.length - 1) {
      await ensureSpace(30);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MARGIN, y + 8);
      ctx.lineTo(W - MARGIN, y + 8);
      ctx.stroke();
      y += 28;
    }
  }

  await flushPage();
  const pdfBytes = assemblePdfFromJpegPages(pages);
  saveBinaryOrTextFile(pdfBytes, filename, 'application/pdf');
}

export async function exportStructuredLayoutToPdf(
  blocks: StructuredDocBlock[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  _title = ''
): Promise<void> {
  const W = 1240;
  const H = 1754;
  const MARGIN = 84;
  const CONTENT_W = W - MARGIN * 2;
  const activeOpts = EXPORT_FIELD_OPTIONS.filter((o) =>
    (selectedFields.length > 0 ? selectedFields : ALL_EXPORT_FIELDS).includes(o.key)
  );
  const pages: Array<{ width: number; height: number; jpegBytes: Uint8Array }> = [];

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    return { canvas, ctx };
  };

  let { canvas, ctx } = createPageCanvas();
  let y = MARGIN;

  const flushPage = () => {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const jpegBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) jpegBytes[i] = bin.charCodeAt(i);
    pages.push({ width: W, height: H, jpegBytes });
  };

  const ensureSpace = (neededH: number) => {
    if (y + neededH > H - MARGIN) {
      flushPage();
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      y = MARGIN;
    }
  };

  const measureAndDrawMixedLine = (
    rawUnicodeOrText: string,
    x: number,
    baselineY: number,
    opts: {
      fontStack: string;
      fontSizePx: number;
      bold?: boolean;
      legacyTarget?: LegacyFontTarget;
      measureOnly?: boolean;
    }
  ): number => {
    const boldPrefix = opts.bold ? 'bold ' : '';
    if (!opts.legacyTarget) {
      ctx.font = `${boldPrefix}${opts.fontSizePx}px ${opts.fontStack}`;
      if (!opts.measureOnly) ctx.fillText(rawUnicodeOrText, x, baselineY);
      return ctx.measureText(rawUnicodeOrText).width;
    }
    const runs = splitTamilToLegacyRuns(rawUnicodeOrText, opts.legacyTarget);
    let cursorX = x;
    let totalW = 0;
    for (const run of runs) {
      ctx.font = run.isEnglish
        ? `${boldPrefix}${opts.fontSizePx}px "Times New Roman", Arial, sans-serif`
        : `${boldPrefix}${opts.fontSizePx}px ${opts.fontStack}`;
      if (!opts.measureOnly) ctx.fillText(run.text, cursorX, baselineY);
      const rw = ctx.measureText(run.text).width;
      cursorX += rw;
      totalW += rw;
    }
    return totalW;
  };

  const drawJustifiedMixedLine = (
    rawUnicodeOrText: string,
    x: number,
    baselineY: number,
    targetWidth: number,
    opts: {
      fontStack: string;
      fontSizePx: number;
      bold?: boolean;
      legacyTarget?: LegacyFontTarget;
    }
  ): void => {
    if (!opts.legacyTarget) {
      ctx.font = `${opts.bold ? 'bold ' : ''}${opts.fontSizePx}px ${opts.fontStack}`;
      drawJustifiedPdfLine(ctx, rawUnicodeOrText, x, baselineY, targetWidth);
      return;
    }
    const words = rawUnicodeOrText.trim().split(/\s+/);
    if (words.length <= 1) {
      measureAndDrawMixedLine(rawUnicodeOrText, x, baselineY, opts);
      return;
    }
    const wordsWidth = words.reduce(
      (sum, w) => sum + measureAndDrawMixedLine(w, 0, baselineY, { ...opts, measureOnly: true }),
      0
    );
    const gapTotal = Math.max(0, targetWidth - wordsWidth);
    const gapEach = gapTotal / (words.length - 1);
    if (gapEach > 28) {
      measureAndDrawMixedLine(rawUnicodeOrText, x, baselineY, opts);
      return;
    }
    let curX = x;
    for (let i = 0; i < words.length; i++) {
      const ww = measureAndDrawMixedLine(words[i], curX, baselineY, opts);
      curX += ww + gapEach;
    }
  };

  const drawPdfTable = (
    rowsData: string[][],
    options: {
      fontStack: string;
      fontSizePx?: number;
      legacyTarget?: LegacyFontTarget;
      hasHeaderRow?: boolean;
      headerBg?: string;
      noBorder?: boolean;
      disableZebra?: boolean;
      colWidthsPct?: number[];
      colAligns?: ('left' | 'center' | 'right')[];
      colBold?: boolean[];
      colUnderline?: boolean[];
      colFirstLineIndent?: boolean[];
      colJustify?: boolean[];
      colVAligns?: ('top' | 'center' | 'bottom')[];
    }
  ) => {
    if (rowsData.length === 0) return;
    const colCount = Math.max(...rowsData.map((r) => r.length), 1);
    const colWidths: number[] = [];
    if (options.colWidthsPct && options.colWidthsPct.length === colCount) {
      for (const pct of options.colWidthsPct) {
        colWidths.push((CONTENT_W * pct) / 100);
      }
    } else {
      const each = CONTENT_W / colCount;
      for (let i = 0; i < colCount; i++) colWidths.push(each);
    }

    const tableFontSize = options.fontSizePx ?? 21;
    const padX = options.noBorder ? 6 : 14;
    const padY = options.noBorder ? 6 : 10;
    const lineH = Math.round(tableFontSize * 1.43);

    for (let rIdx = 0; rIdx < rowsData.length; rIdx++) {
      const isHdr = Boolean(options.hasHeaderRow && rIdx === 0);

      const row = rowsData[rIdx];
      const cellWrapped = Array.from({ length: colCount }, (_, cIdx) => {
        const isBoldCell = isHdr || Boolean(options.colBold?.[cIdx]);
        ctx.font = isBoldCell
          ? `bold ${tableFontSize}px ${options.fontStack}`
          : `${tableFontSize}px ${options.fontStack}`;
        const cellText = row[cIdx] ?? '';
        const availW = Math.max(40, colWidths[cIdx] - padX * 2);
        const firstIndentPx = !isHdr && options.colFirstLineIndent?.[cIdx] ? 44 : 0;
        return wrapCanvasLinesWithLayout(ctx, cellText, availW, 0, firstIndentPx);
      });

      const maxLines = Math.max(1, ...cellWrapped.map((c) => c.length));
      const rowH = maxLines * lineH + padY * 2;
      ensureSpace(rowH);

      let curX = MARGIN;
      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const cw = colWidths[cIdx];
        if (isHdr && options.headerBg) {
          ctx.fillStyle = `#${options.headerBg}`;
          ctx.fillRect(curX, y, cw, rowH);
        } else if (!options.noBorder && !options.disableZebra && rIdx % 2 === 1) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(curX, y, cw, rowH);
        }

        if (!options.noBorder) {
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(curX, y, cw, rowH);
        }

        const isBoldCell = isHdr || Boolean(options.colBold?.[cIdx]);
        const isUnderlineCell = !isHdr && Boolean(options.colUnderline?.[cIdx]);
        const isJustifyCell = !isHdr && Boolean(options.colJustify?.[cIdx]);
        ctx.fillStyle = isHdr ? '#ffffff' : '#0f172a';
        const lines = cellWrapped[cIdx];
        const colAlign = options.colAligns?.[cIdx] || 'left';
        const colVAlign = (!isHdr && options.colVAligns?.[cIdx]) || 'top';
        const contentH = lines.length * lineH;
        const innerH = rowH - padY * 2;
        const vOffset =
          colVAlign === 'center'
            ? Math.max(0, (innerH - contentH) / 2)
            : colVAlign === 'bottom'
              ? Math.max(0, innerH - contentH)
              : 0;
        const drawOpts = {
          fontStack: options.fontStack,
          fontSizePx: tableFontSize,
          bold: isBoldCell,
          legacyTarget: options.legacyTarget,
        };
        lines.forEach((wl, lIdx) => {
          if (!wl.text) return;
          const lineY = y + padY + vOffset + tableFontSize + lIdx * lineH;
          let textX = curX + padX + wl.extraX;
          const tw = measureAndDrawMixedLine(wl.text, 0, lineY, { ...drawOpts, measureOnly: true });
          if (colAlign === 'center' && !isJustifyCell) {
            textX = curX + Math.max(padX, (cw - tw) / 2);
          } else if (colAlign === 'right' && !isJustifyCell) {
            textX = curX + Math.max(padX, cw - padX - tw);
          }
          if (isJustifyCell && !wl.isLastInPara) {
            drawJustifiedMixedLine(wl.text, textX, lineY, cw - padX * 2 - wl.extraX, drawOpts);
          } else {
            measureAndDrawMixedLine(wl.text, textX, lineY, drawOpts);
          }
          if (isUnderlineCell && wl.text.trim()) {
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(textX, lineY + 4);
            ctx.lineTo(textX + Math.max(18, tw), lineY + 4);
            ctx.stroke();
          }
        });
        curX += cw;
      }
      y += rowH;
    }
  };

  for (let optIdx = 0; optIdx < activeOpts.length; optIdx++) {
    const opt = activeOpts[optIdx];
    if (optIdx > 0) {
      flushPage();
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      y = MARGIN;
    }

    const { fontStack, isUnloadedLegacy } = getExportFontMetrics(opt);
    const pdfTableFontSize = isUnloadedLegacy ? 18 : 21;
    const legacyTarget: LegacyFontTarget | undefined = isLegacyExportField(opt.key)
      ? (opt.key as LegacyFontTarget)
      : undefined;

    let pendingKvRows: Array<{ key: string; val: string; trailingBlankLine?: boolean }> = [];
    let pendingKvUnboxed = false;

    const flushKvToPdf = () => {
      if (pendingKvRows.length === 0) return;
      if (pendingKvUnboxed) {
        for (const item of pendingKvRows) {
          drawPdfTable([[item.key, `:  ${item.val}`]], {
            fontStack,
            fontSizePx: pdfTableFontSize,
            legacyTarget,
            noBorder: true,
            disableZebra: true,
            colWidthsPct: [56, 44],
            colAligns: ['left', 'left'],
          });
          if (item.trailingBlankLine) {
            ensureSpace(44);
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(MARGIN, y + 32);
            ctx.lineTo(MARGIN + 380, y + 32);
            ctx.stroke();
            y += 46;
          }
        }
        y += 8;
      } else {
        drawPdfTable(
          pendingKvRows.map((item) => [item.key, item.val]),
          {
            fontStack,
            fontSizePx: pdfTableFontSize,
            legacyTarget,
            noBorder: false,
            disableZebra: true,
            colWidthsPct: [38, 62],
            colAligns: ['left', 'left'],
          }
        );
        y += 14;
      }
      pendingKvRows = [];
      pendingKvUnboxed = false;
    };

    for (const b of blocks) {
      if (b.pageBreakBefore) {
        flushKvToPdf();
        flushPage();
        const next = createPageCanvas();
        canvas = next.canvas;
        ctx = next.ctx;
        y = MARGIN;
      }
      if (b.blockType === 'key_value') {
        const rawKTa = b.keyTamil || b.tamilText;
        const rawKEn = b.keyEnglish || b.englishText;
        const rawVTa = b.valueTamil || '';
        const rawVEn = b.valueEnglish || '';
        const k = legacyTarget
          ? rawKTa
          : convertTextForExportField(rawKTa, rawKEn, opt.key);
        const v = legacyTarget
          ? rawVTa
          : convertTextForExportField(rawVTa, rawVEn, opt.key);
        if (k && (v || b.valueTamil !== undefined || b.valueEnglish !== undefined)) {
          const isUnboxed = Boolean(b.noBorderBox);
          if (pendingKvRows.length > 0 && pendingKvUnboxed !== isUnboxed) {
            flushKvToPdf();
          }
          pendingKvUnboxed = isUnboxed;
          pendingKvRows.push({
            key: k,
            val: v || '________',
            trailingBlankLine: b.trailingBlankLine,
          });
          continue;
        }
      }

      flushKvToPdf();

      if (b.blockType === 'table') {
        const headers = (opt.key === 'english' ? b.tableHeadersEnglish : b.tableHeadersTamil) || [];
        const rows = (opt.key === 'english' ? b.tableRowsEnglish : b.tableRowsTamil) || [];
        const fbHeaders =
          headers.length > 0 ? headers : b.tableHeadersTamil || b.tableHeadersEnglish || [];
        const fbRows = rows.length > 0 ? rows : b.tableRowsTamil || b.tableRowsEnglish || [];
        const hasHdr = fbHeaders.some((h) => String(h || '').trim() !== '');
        const allRawRows = hasHdr ? [fbHeaders, ...fbRows] : fbRows;
        if (allRawRows.length > 0) {
          const mappedRows = allRawRows.map((row, rIdx) =>
            row.map((c, cIdx) => {
              const taCell =
                (rIdx === 0 && hasHdr
                  ? b.tableHeadersTamil?.[cIdx]
                  : b.tableRowsTamil?.[rIdx - (hasHdr ? 1 : 0)]?.[cIdx]) || c;
              const enCell =
                (rIdx === 0 && hasHdr
                  ? b.tableHeadersEnglish?.[cIdx]
                  : b.tableRowsEnglish?.[rIdx - (hasHdr ? 1 : 0)]?.[cIdx]) || c;
              return legacyTarget ? taCell : convertTextForExportField(taCell, enCell, opt.key);
            })
          );
          drawPdfTable(mappedRows, {
            fontStack,
            fontSizePx: pdfTableFontSize,
            legacyTarget,
            hasHeaderRow: hasHdr,
            headerBg: opt.color,
            noBorder: Boolean(b.tableNoBorder),
            disableZebra: b.tableDisableZebra ?? true,
            colWidthsPct: b.tableColWidthsPct,
            colAligns: b.tableColAligns,
            colBold: b.tableColBold,
            colUnderline: b.tableColUnderline,
            colFirstLineIndent: b.tableColFirstLineIndent,
            colJustify: b.tableColJustify,
            colVAligns: b.tableColVAligns,
          });
          y += 14;
          continue;
        }
      }

      if (b.blockType === 'image' && b.imageUrl) {
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = 'anonymous';
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Image load failed'));
            el.src = b.imageUrl as string;
          });
          const targetW = Math.min(CONTENT_W, (b.imageWidthPx || 108) * 1.55);
          const ratio = img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 1;
          const targetH = Math.round(targetW * ratio);
          ensureSpace(targetH + 14);
          let imgX = MARGIN + (CONTENT_W - targetW) / 2;
          if (b.align === 'left') imgX = MARGIN;
          else if (b.align === 'right') imgX = MARGIN + CONTENT_W - targetW;
          ctx.drawImage(img, imgX, y, targetW, targetH);
          y += targetH + 14;
        } catch {
          // Skip image gracefully if offline/missing
        }
        continue;
      }

      const text = legacyTarget
        ? b.tamilText
        : convertTextForExportField(b.tamilText, b.englishText, opt.key);
      const rightText =
        b.rightTamilText || b.rightEnglishText
          ? legacyTarget
            ? b.rightTamilText || ''
            : convertTextForExportField(b.rightTamilText || '', b.rightEnglishText || '', opt.key)
          : '';

      if (rightText || (text && (b.rightTamilText || b.rightEnglishText))) {
        drawPdfTable([[text, rightText]], {
          fontStack,
          fontSizePx: pdfTableFontSize,
          legacyTarget,
          noBorder: true,
          disableZebra: true,
          colWidthsPct: [48, 52],
          colAligns: [b.align || 'left', b.rightAlign || 'center'],
          colBold: b.bold ? [false, true] : undefined,
        });
        y += 12;
        continue;
      }

      if (!text) continue;

      const isTitle = b.blockType === 'title';
      const isHeading = b.blockType === 'heading';
      const isBold = b.bold ?? (isTitle || isHeading);
      const fontSize = isUnloadedLegacy
        ? isTitle
          ? 23
          : isHeading
            ? 20
            : 19
        : isTitle
          ? 26
          : isHeading
            ? 23
            : 22;
      ctx.fillStyle = '#0f172a';
      const measureBold = isBold || Boolean(b.firstLineBold);
      ctx.font = `${measureBold ? 'bold ' : ''}${fontSize}px ${fontStack}`;

      const baseIndentPx = b.indentLevel
        ? b.indentLevel * 54
        : b.blockType === 'list_item'
          ? 28
          : 0;
      const firstLinePx = b.firstLineIndent ? 54 : 0;
      const wrapped = wrapCanvasLinesWithLayout(ctx, text, CONTENT_W, baseIndentPx, firstLinePx);
      const lineStep = isTitle ? Math.round(fontSize * 1.4) : Math.round(fontSize * 1.42);
      const baselineOffset = fontSize + 1;

      for (let wlIdx = 0; wlIdx < wrapped.length; wlIdx++) {
        const wl = wrapped[wlIdx];
        const lineIsBold = isBold || Boolean(b.firstLineBold && wlIdx === 0);
        const lineOpts = {
          fontStack,
          fontSizePx: fontSize,
          bold: lineIsBold,
          legacyTarget,
        };
        ensureSpace(lineStep + 6);
        let drawX = MARGIN + wl.extraX;
        const measuredW = measureAndDrawMixedLine(wl.text, 0, y + baselineOffset, {
          ...lineOpts,
          measureOnly: true,
        });
        if (b.align === 'center') {
          drawX = MARGIN + Math.max(0, (CONTENT_W - measuredW) / 2);
        } else if (b.align === 'right') {
          drawX = MARGIN + Math.max(0, CONTENT_W - measuredW);
        }

        if (b.justify && !wl.isLastInPara && b.align !== 'center' && b.align !== 'right') {
          const targetW = CONTENT_W - wl.extraX;
          drawJustifiedMixedLine(wl.text, drawX, y + baselineOffset, targetW, lineOpts);
        } else {
          measureAndDrawMixedLine(wl.text, drawX, y + baselineOffset, lineOpts);
        }

        if (b.underline && wl.text.trim()) {
          const ulW =
            b.justify && !wl.isLastInPara ? CONTENT_W - wl.extraX : Math.max(20, measuredW);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(drawX, y + baselineOffset + 4);
          ctx.lineTo(drawX + ulW, y + baselineOffset + 4);
          ctx.stroke();
        }
        y += lineStep;
      }

      if (b.trailingBlankLine) {
        ensureSpace(42);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(MARGIN, y + 28);
        ctx.lineTo(MARGIN + 380, y + 28);
        ctx.stroke();
        y += 40;
      }
      y += 8;
    }

    flushKvToPdf();
  }

  flushPage();
  const pdfBytes = assemblePdfFromJpegPages(pages);
  saveBinaryOrTextFile(pdfBytes, filename, 'application/pdf');
}

export async function exportVideoTranslationToPdf(
  segments: VideoExportSegment[],
  filename: string,
  selectedFields: ExportFieldKey[] = ALL_EXPORT_FIELDS,
  title = 'சஷ்டிக் font — வீடியோ மொழிபெயர்ப்பு'
): Promise<void> {
  const rows: FontRowPayload[] = segments.map((seg, i) => {
    const labelPrefix = seg.timestamp ? `[${seg.timestamp}] ` : `#${i + 1} `;
    const speakerPrefix = seg.speaker ? `${seg.speaker}: ` : '';
    const ta = `${labelPrefix}${speakerPrefix}${seg.tamilSentence}`.trim();
    const en = `${labelPrefix}${speakerPrefix}${seg.englishSentence}`.trim();
    return {
      id: `vid_${i}`,
      tamil: ta,
      english: en,
      sakalBharati: ta,
      mclMangai: tamilToMCLMangai(ta),
      mclVaidhegi: tamilToMCLVaidhegi(ta),
      bamini: tamilToBamini(ta),
      createdAt: new Date().toISOString(),
    };
  });
  await exportRowsToPdf(rows, filename, selectedFields, title);
}

export function triggerNativeOrBrowserPrint(jobName = 'Sashtik-Font'): boolean {
  if (window.AndroidApkBridge?.printPage) {
    window.AndroidApkBridge.printPage(jobName);
    return true;
  }
  try {
    // Note: in sandboxed iframes without allow-modals, window.print() is ignored
    const inIframe = window.self !== window.top;
    if (!inIframe) {
      window.print();
      return true;
    }
  } catch {
    // Fall through to preview modal
  }
  return false;
}
