export interface FontRowPayload {
  id: string;
  tamil: string;
  english: string;
  sakalBharati: string;
  mclMangai: string;
  mclVaidhegi: string;
  bamini: string;
  createdAt: string;
}

export interface SheetConfig {
  webAppUrl: string;
  sheetUrl: string;
  sheetTabName: string;
  docUrl?: string;
  docTitle?: string;
}

export type FontColumnKey = 'tamil' | 'english' | 'sakal' | 'mangai' | 'vaidhegi' | 'bamini';

export const QUICK_PRESETS: string[] = [
  'காவல் துறை',
  'வண்ணாரப்பேட்டை காவல் நிலையம்',
  'வணக்கம்',
  'நன்றி',
  'புகார் மனு',
  'விசாரணை அறிக்கை',
  'குற்ற எண் 248/2026',
  'பணிவுடன் கேட்டுக்கொள்ளப்படுகிறது',
];

const SMART_DICT_TA_TO_EN: Record<string, string> = {
  'வணக்கம்': 'Vanakkam / Greetings',
  'நன்றி': 'Thank you',
  'காவல் துறை': 'Police Department',
  'காவல் நிலையம்': 'Police Station',
  'வண்ணாரப்பேட்டை காவல் நிலையம்': 'Washermenpet Police Station',
  'புகார் மனு': 'Complaint Petition',
  'விசாரணை அறிக்கை': 'Inquiry Report',
  'குற்ற எண்': 'Crime Number',
  'பார்வை': 'Reference',
  'பொருள்': 'Subject',
  'பணிவுடன் கேட்டுக்கொள்ளப்படுகிறது': 'Humbly requested',
  'அனுப்புநர்': 'From / Sender',
  'பெறுநர்': 'To / Receiver',
  'தேதி': 'Date',
  'உத்தரவு': 'Order',
  'நீதிமன்றம்': 'Court',
};

const SMART_DICT_EN_TO_TA: Record<string, string> = {
  'police department': 'காவல் துறை',
  'police station': 'காவல் நிலையம்',
  'washermenpet police station': 'வண்ணாரப்பேட்டை காவல் நிலையம்',
  'complaint petition': 'புகார் மனு',
  'inquiry report': 'விசாரணை அறிக்கை',
  'crime number': 'குற்ற எண்',
  'reference': 'பார்வை',
  'subject': 'பொருள்',
  'vanakkam': 'வணக்கம்',
  'greetings': 'வணக்கம்',
  'thank you': 'நன்றி',
  'order': 'உத்தரவு',
  'court': 'நீதிமன்றம்',
};

interface LegacyEncodeOptions {
  nga: string;
  ngaPulli?: string;
  nya: string;
  zha: string;
  ja: string;
  sha: string;
  sa: string;
  ha: string;
  sri: string;
  pu?: string;
  puu?: string;
  yu?: string;
  vu?: string;
  zhu?: string;
  muu?: string;
  kuu?: string;
  suu?: string;
  kombuShort?: string;
  kombuLong?: string;
  tiMap?: Record<string, string>;
  tiiMap?: Record<string, string>;
  charMap?: Record<string, string>;
}

export function splitTamilSyllables(text: string): string[] {
  const pulli = '\u0bcd';
  const signs = '[\u0bbe-\u0bcc\u0bd7]';
  const granthaConsonants = '(?:\u0bb8\u0bcd\u0bb0\u0bc0|\u0b95\u0bcd\u0bb7)';
  const baseConsonant = `(?:[\u0b95-\u0bb9](?:${pulli})?)`;
  const vowels = '[\u0b85-\u0b94\u0b83]';
  const regex = new RegExp(
    `${granthaConsonants}|${baseConsonant}(?:${signs})?|${vowels}|\\r\\n|[\\s\\S]`,
    'g'
  );
  return text.match(regex) || [];
}

function convertTamilToLegacy(text: string, options: LegacyEncodeOptions): string {
  if (!text) return '';
  const syllables = splitTamilSyllables(text);
  let output = '';

  const vowelsMap: Record<string, string> = {
    'அ': 'm',
    'ஆ': 'M',
    'இ': ',',
    'ஈ': '<',
    'உ': 'c',
    'ஊ': 'C',
    'எ': 'v',
    'ஏ': 'V',
    'ஐ': 'I',
    'ஒ': 'x',
    'ஓ': 'X',
    'ஔ': 'xs',
    'ஃ': '~/',
  };

  const baseMap: Record<string, string> = {
    'க': 'f',
    'ங': options.nga,
    'ச': 'r',
    'ஞ': options.nya,
    'ட': 'l',
    'ண': 'z',
    'த': 'j',
    'ந': 'e',
    'ப': 'g',
    'ம': 'k',
    'ய': 'a',
    'ர': 'u',
    'ல': 'y',
    'வ': 't',
    'ழ': options.zha,
    'ள': 's',
    'ற': 'w',
    'ன': 'd',
    'ஜ': options.ja,
    'ஷ': options.sha,
    'ஸ': options.sa,
    'ஹ': options.ha,
  };

  const uMap: Record<string, string> = {
    'க': 'F',
    'ங': `${options.nga}c`,
    'ச': 'R',
    'ஞ': `${options.nya}c`,
    'ட': 'L',
    'ண': 'Z',
    'த': 'J',
    'ந': 'E',
    'ப': options.pu || 'g[',
    'ம': 'K',
    'ய': options.yu || 'a[',
    'ர': 'U',
    'ல': 'Y',
    'வ': options.vu || 't[',
    'ழ': options.zhu || 'G',
    'ள': 'S',
    'ற': 'W',
    'ன': 'D',
    'ஜ': `${options.ja}c`,
    'ஷ': `${options.sha}c`,
    'ஸ': `${options.sa}c`,
    'ஹ': `${options.ha}c`,
  };

  const uuMap: Record<string, string> = {
    'க': options.kuu || 'T',
    'ங': `${options.nga}C`,
    'ச': options.suu || 'N',
    'ஞ': `${options.nya}C`,
    'ட': '^',
    'ண': 'Z}',
    'த': 'J}',
    'ந': 'E}',
    'ப': options.puu || 'g{',
    'ம': options.muu || 'K:',
    'ய': 'a{',
    'ர': 'U:',
    'ல': 'Y}',
    'வ': 't{',
    'ழ': 'G}',
    'ள': 'S}',
    'ற': 'W}',
    'ன': 'D}',
    'ஜ': `${options.ja}C`,
    'ஷ': `${options.sha}C`,
    'ஸ': `${options.sa}C`,
    'ஹ': `${options.ha}C`,
  };

  for (let i = 0; i < syllables.length; i++) {
    const syl = syllables[i];

    if (syl === 'ஸ்ரீ') {
      output += options.sri;
      continue;
    }
    if (syl === 'க்ஷ') {
      output += `f;${options.sha}`;
      continue;
    }
    if (syl === 'ங்' && options.ngaPulli) {
      output += options.ngaPulli;
      continue;
    }
    if (vowelsMap[syl]) {
      output += vowelsMap[syl];
      continue;
    }

    const c = syl[0];
    if (baseMap[c]) {
      const rest = syl.slice(1);
      const bCode = baseMap[c];

      if (rest === '்') output += `${bCode};`;
      else if (rest === '') output += bCode;
      else if (rest === 'ா') output += `${bCode}h`;
      else if (rest === 'ி')
        output += options.tiMap && options.tiMap[c] ? options.tiMap[c] : `${bCode}p`;
      else if (rest === 'ீ')
        output += options.tiiMap && options.tiiMap[c] ? options.tiiMap[c] : `${bCode}P`;
      else if (rest === 'ு') output += uMap[c] || `${bCode}c`;
      else if (rest === 'ூ') output += uuMap[c] || `${bCode}C`;
      else if (rest === 'ெ') output += `${options.kombuShort || 'b'}${bCode}`;
      else if (rest === 'ே') output += `${options.kombuLong || 'n'}${bCode}`;
      else if (rest === 'ை') output += `i${bCode}`;
      else if (rest === 'ொ') output += `${options.kombuShort || 'b'}${bCode}h`;
      else if (rest === 'ோ') output += `${options.kombuLong || 'n'}${bCode}h`;
      else if (rest === 'ௌ') output += `${options.kombuShort || 'b'}${bCode}s`;
      else output += syl;
      continue;
    }

    if (options.charMap && options.charMap[syl] !== undefined) {
      output += options.charMap[syl];
      continue;
    }

    output += syl;
  }

  return output;
}

export function tamilToMCLMangai(text: string): string {
  return convertTamilToLegacy(text, {
    nga: '³',
    ngaPulli: '’;',
    nya: 'Ä',
    zha: 'H',
    ja: '$',
    sha: '&',
    sa: '!',
    ha: 'nc',
    sri: ']',
    tiMap: { 'ட': 'o' },
    charMap: { ',': '.', '-': '?' },
  });
}

export function tamilToMCLVaidhegi(text: string): string {
  return convertTamilToLegacy(text, {
    nga: '³',
    ngaPulli: '’;',
    nya: 'Ä',
    zha: 'H',
    ja: '$',
    sha: 'c&',
    sa: '!',
    ha: '~',
    sri: ']',
    tiMap: { 'ட': 'o' },
    charMap: { ',': '.' },
  });
}

export function tamilToBamini(text: string): string {
  return convertTamilToLegacy(text, {
    nga: 'q',
    ngaPulli: 'q;',
    nya: 'Q',
    zha: 'o',
    ja: '[',
    sha: '\\',
    sa: ']',
    ha: '`',
    sri: '=',
    pu: 'G',
    puu: 'G+',
    yu: 'A',
    vu: 'T',
    zhu: 'O',
    muu: '%',
    kuu: '$',
    suu: '#',
    kombuShort: 'n',
    kombuLong: 'N',
    tiMap: { 'ட': 'b' },
    tiiMap: { 'ட': 'B' },
    charMap: { ',': '>' },
  });
}

function convertLegacyToTamil(text: string, rules: Array<[string, string]>): string {
  if (!text) return '';
  let s = text;
  for (let i = 0; i < rules.length; i++) {
    s = s.split(rules[i][0]).join(rules[i][1]);
  }
  return s;
}

function buildReverseRules(extraRules: {
  sha: string;
  sri: string;
  kombuShort?: string;
  kombuLong?: string;
  consonants: Array<[string, string]>;
  specials: Array<[string, string]>;
  postRules?: Array<[string, string]>;
}): Array<[string, string]> {
  const consonants: Array<[string, string]> = [
    ['f', 'க'],
    ['r', 'ச'],
    ['l', 'ட'],
    ['z', 'ண'],
    ['j', 'த'],
    ['e', 'ந'],
    ['g', 'ப'],
    ['k', 'ம'],
    ['a', 'ய'],
    ['u', 'ர'],
    ['y', 'ல'],
    ['t', 'வ'],
    ['s', 'ள'],
    ['w', 'ற'],
    ['d', 'ன'],
  ];
  const allCons = consonants.concat(extraRules.consonants);
  const rules: Array<[string, string]> = [];

  rules.push([`f;${extraRules.sha}`, 'க்ஷ']);
  rules.push([extraRules.sri, 'ஸ்ரீ']);
  rules.push(['’;', 'ங்']);
  rules.push(["';", 'ங்']);

  const kShort = extraRules.kombuShort || 'b';
  const kLong = extraRules.kombuLong || 'n';

  for (let i = 0; i < allCons.length; i++) {
    const [code, tam] = allCons[i];
    rules.push([`${kShort}${code}h`, `${tam}ொ`]);
    rules.push([`${kLong}${code}h`, `${tam}ோ`]);
    rules.push([`${kShort}${code}s`, `${tam}ௌ`]);
    rules.push([`${kShort}${code}`, `${tam}ெ`]);
    rules.push([`${kLong}${code}`, `${tam}ே`]);
    rules.push([`i${code}`, `${tam}ை`]);
  }

  for (let i = 0; i < extraRules.specials.length; i++) {
    rules.push(extraRules.specials[i]);
  }

  for (let i = 0; i < allCons.length; i++) {
    const [code, tam] = allCons[i];
    rules.push([`${code}h`, `${tam}ா`]);
    rules.push([`${code}p`, `${tam}ி`]);
    rules.push([`${code}P`, `${tam}ீ`]);
    rules.push([`${code}c`, `${tam}ு`]);
    rules.push([`${code}C`, `${tam}ூ`]);
    rules.push([`${code};`, `${tam}்`]);
  }

  rules.push(['~/', 'ஃ']);
  rules.push(['xs', 'ஔ']);
  rules.push(['m', 'அ']);
  rules.push(['M', 'ஆ']);
  rules.push([',', 'இ']);
  rules.push(['<', 'ஈ']);
  rules.push(['c', 'உ']);
  rules.push(['C', 'ஊ']);
  rules.push(['v', 'எ']);
  rules.push(['V', 'ஏ']);
  rules.push(['I', 'ஐ']);
  rules.push(['x', 'ஒ']);
  rules.push(['X', 'ஓ']);

  for (let i = 0; i < allCons.length; i++) {
    rules.push([allCons[i][0], allCons[i][1]]);
  }

  if (extraRules.postRules) {
    for (let i = 0; i < extraRules.postRules.length; i++) {
      rules.push(extraRules.postRules[i]);
    }
  }

  return rules;
}

const TSCII_SPECIALS: Array<[string, string]> = [
  ['Z}', 'ணூ'],
  ['J}', 'தூ'],
  ['E}', 'நூ'],
  ['g{', 'பூ'],
  ['K:', 'மூ'],
  ['a{', 'யூ'],
  ['U:', 'ரூ'],
  ['Y}', 'லூ'],
  ['t{', 'வூ'],
  ['G}', 'ழூ'],
  ['S}', 'ளூ'],
  ['W}', 'றூ'],
  ['D}', 'னூ'],
  ['T', 'கூ'],
  ['N', 'சூ'],
  ['^', 'டூ'],
  ['g[', 'பு'],
  ['a[', 'யு'],
  ['t[', 'வு'],
  ['F', 'கு'],
  ['R', 'சு'],
  ['L', 'டு'],
  ['Z', 'ணு'],
  ['J', 'து'],
  ['E', 'நு'],
  ['K', 'மு'],
  ['U', 'ரு'],
  ['Y', 'லு'],
  ['G', 'ழு'],
  ['S', 'ளு'],
  ['W', 'று'],
  ['D', 'னு'],
  ['H', 'ர்'],
];

export function mclMangaiToTamil(text: string): string {
  const rules = buildReverseRules({
    sha: '&',
    sri: ']',
    consonants: [
      ['³', 'ங'],
      ['Ä', 'ஞ'],
      ['H', 'ழ'],
      ['$', 'ஜ'],
      ['&', 'ஷ'],
      ['!', 'ஸ'],
      ['nc', 'ஹ'],
    ],
    specials: [['o', 'டி'], ...TSCII_SPECIALS],
    postRules: [['.', ','], ['?', '-']],
  });
  return convertLegacyToTamil(text, rules);
}

export function mclVaidhegiToTamil(text: string): string {
  const rules = buildReverseRules({
    sha: 'c&',
    sri: ']',
    consonants: [
      ['³', 'ங'],
      ['Ä', 'ஞ'],
      ['H', 'ழ'],
      ['$', 'ஜ'],
      ['c&', 'ஷ'],
      ['!', 'ஸ'],
      ['~', 'ஹ'],
    ],
    specials: [['o', 'டி'], ...TSCII_SPECIALS],
    postRules: [['.', ',']],
  });
  return convertLegacyToTamil(text, rules);
}

export function baminiToTamil(text: string): string {
  const rules = buildReverseRules({
    sha: '\\',
    sri: '=',
    kombuShort: 'n',
    kombuLong: 'N',
    consonants: [
      ['q', 'ங'],
      ['Q', 'ஞ'],
      ['o', 'ழ'],
      ['[', 'ஜ'],
      ['\\', 'ஷ'],
      [']', 'ஸ'],
      ['`', 'ஹ'],
    ],
    specials: [
      ['G+', 'பூ'],
      ['Z}', 'ணூ'],
      ['J}', 'தூ'],
      ['E}', 'நூ'],
      ['%', 'மூ'],
      ['a{', 'யூ'],
      ['U:', 'ரூ'],
      ['Y}', 'லூ'],
      ['t{', 'வூ'],
      ['G}', 'ழூ'],
      ['S}', 'ளூ'],
      ['W}', 'றூ'],
      ['D}', 'னூ'],
      ['$', 'கூ'],
      ['#', 'சூ'],
      ['^', 'டூ'],
      ['F', 'கு'],
      ['R', 'சு'],
      ['L', 'டு'],
      ['Z', 'ணு'],
      ['J', 'து'],
      ['E', 'நு'],
      ['G', 'பு'],
      ['K', 'மு'],
      ['A', 'யு'],
      ['U', 'ரு'],
      ['Y', 'லு'],
      ['T', 'வு'],
      ['O', 'ழு'],
      ['S', 'ளு'],
      ['W', 'று'],
      ['D', 'னு'],
      ['b', 'டி'],
      ['B', 'டீ'],
      ['H', 'ர்'],
    ],
    postRules: [['>', ',']],
  });
  return convertLegacyToTamil(text, rules);
}

export type LegacyFontTarget = 'mclMangai' | 'mclVaidhegi' | 'bamini';

export interface LegacyFontRun {
  text: string;
  isEnglish: boolean;
}

export const LEGACY_FONT_NAME: Record<LegacyFontTarget, string> = {
  mclMangai: 'MCL Mangai',
  mclVaidhegi: 'MCL Vaidehi',
  bamini: 'Bamini',
};

export function convertTamilToLegacyTarget(text: string, target: LegacyFontTarget): string {
  if (target === 'mclMangai') return tamilToMCLMangai(text);
  if (target === 'mclVaidhegi') return tamilToMCLVaidhegi(text);
  return tamilToBamini(text);
}

export function hasMixedEnglishOrQuote(text: string): boolean {
  if (!text) return false;
  return /[A-Za-z"\u201C\u201D]/.test(text);
}

/**
 * Splits a Unicode Tamil + English mixed string into contiguous runs so that
 * English words/codes (e.g. H-1, PS, Cr.No., IPC, BNS) and double quotes (")
 * stay in standard English font instead of turning into garbled glyphs inside
 * MCL Mangai, MCL Vaidehi, or Bamini.
 */
export function splitTamilToLegacyRuns(
  unicodeText: string,
  target: LegacyFontTarget
): LegacyFontRun[] {
  if (!unicodeText) return [];

  // Order matters: double quotes first, then tokens containing ASCII letters,
  // then Tamil runs (plus comma which has custom legacy mappings in Mangai/Bamini),
  // then whitespace/other neutral chars.
  const tokenRegex =
    /["\u201C\u201D]+|[A-Za-z0-9]+(?:[._/'&:@-][A-Za-z0-9]+)*|[\u0B80-\u0BFF,]+|\r\n|\n|[ \t]+|[^A-Za-z0-9\u0B80-\u0BFF,"\u201C\u201D\r\n \t]+/g;

  const rawRuns: LegacyFontRun[] = [];
  const matches = unicodeText.match(tokenRegex) || [unicodeText];

  for (const tok of matches) {
    if (/^["\u201C\u201D]+$/.test(tok)) {
      rawRuns.push({ text: tok, isEnglish: true });
      continue;
    }
    if (/[A-Za-z]/.test(tok)) {
      rawRuns.push({ text: tok, isEnglish: true });
      continue;
    }
    if (/[\u0B80-\u0BFF,]/.test(tok)) {
      rawRuns.push({
        text: convertTamilToLegacyTarget(tok, target),
        isEnglish: false,
      });
      continue;
    }
    // Neutral whitespace / digits / punctuation attach to previous run to avoid fragmented spans
    const prevIsEnglish = rawRuns.length > 0 ? rawRuns[rawRuns.length - 1].isEnglish : false;
    const processedTok =
      target === 'mclMangai' && !prevIsEnglish && tok.includes('-')
        ? convertTamilToLegacyTarget(tok, target)
        : tok;
    if (rawRuns.length > 0) {
      rawRuns[rawRuns.length - 1].text += processedTok;
    } else {
      rawRuns.push({ text: processedTok, isEnglish: false });
    }
  }

  // Merge adjacent runs with the same font flag
  const merged: LegacyFontRun[] = [];
  for (const run of rawRuns) {
    if (!run.text) continue;
    const last = merged[merged.length - 1];
    if (last && last.isEnglish === run.isEnglish) {
      last.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function escapeHtmlBasic(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildLegacyClipboardHtml(
  unicodeText: string,
  target: LegacyFontTarget
): string {
  const legacyFont = LEGACY_FONT_NAME[target];
  const runs = splitTamilToLegacyRuns(unicodeText, target);
  const body = runs
    .map((r) => {
      const html = escapeHtmlBasic(r.text).replace(/\r?\n/g, '<br/>');
      const family = r.isEnglish
        ? `'Times New Roman', Arial, sans-serif`
        : `'${legacyFont}', sans-serif`;
      return `<span style="font-family:${family};">${html}</span>`;
    })
    .join('');
  return `<span>${body}</span>`;
}

const translationCache = new Map<string, string>();

function smartFallbackTranslate(text: string, sourceLang: 'ta' | 'en', targetLang: 'ta' | 'en'): string {
  const clean = text.trim().toLowerCase();
  if (sourceLang === 'ta' && targetLang === 'en') {
    if (SMART_DICT_TA_TO_EN[text.trim()]) return SMART_DICT_TA_TO_EN[text.trim()];
    for (const [k, v] of Object.entries(SMART_DICT_TA_TO_EN)) {
      if (text.includes(k)) return v;
    }
    return '';
  }
  if (sourceLang === 'en' && targetLang === 'ta') {
    if (SMART_DICT_EN_TO_TA[clean]) return SMART_DICT_EN_TO_TA[clean];
    for (const [k, v] of Object.entries(SMART_DICT_EN_TO_TA)) {
      if (clean.includes(k)) return v;
    }
    return '';
  }
  return '';
}

function splitTextForTranslation(text: string, maxChars: number): string[] {
  const lines = text.split(/\r?\n/);
  const chunks: string[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx].trim();
    if (lineIdx > 0) {
      chunks.push('\n');
    }
    if (!line) {
      continue;
    }
    if (line.length <= maxChars) {
      chunks.push(line);
      continue;
    }

    // Split long paragraphs by sentence boundaries first, then spaces if needed
    const sentences = line.split(/(?<=[.!?।])\s+/);
    let current = '';

    for (const sentence of sentences) {
      if (sentence.length > maxChars) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        const words = sentence.split(/\s+/);
        let wordBuf = '';
        for (const w of words) {
          if (w.length > maxChars) {
            if (wordBuf) {
              chunks.push(wordBuf);
              wordBuf = '';
            }
            for (let i = 0; i < w.length; i += maxChars) {
              chunks.push(w.slice(i, i + maxChars));
            }
          } else if (wordBuf.length + w.length + 1 > maxChars) {
            chunks.push(wordBuf);
            wordBuf = w;
          } else {
            wordBuf = wordBuf ? `${wordBuf} ${w}` : w;
          }
        }
        if (wordBuf) chunks.push(wordBuf);
      } else if ((current ? current.length + 1 : 0) + sentence.length > maxChars) {
        chunks.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function containsTamilScript(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

async function translateChunkViaGoogleGtx(
  chunk: string,
  sourceLang: 'ta' | 'en',
  targetLang: 'ta' | 'en'
): Promise<string> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(
      chunk
    )}`;
    const resp = await fetchWithTimeout(url, 6000);
    if (!resp.ok) return '';
    const data = (await resp.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
    const translated = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return translated;
  } catch {
    return '';
  }
}

async function translateChunkViaMyMemory(
  chunk: string,
  sourceLang: 'ta' | 'en',
  targetLang: 'ta' | 'en'
): Promise<string> {
  try {
    const endpoint = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      chunk
    )}&langpair=${sourceLang}|${targetLang}`;
    const resp = await fetchWithTimeout(endpoint, 7000);
    if (!resp.ok) return '';
    const json = (await resp.json()) as {
      responseStatus?: number | string;
      responseData?: { translatedText?: string };
    };
    const statusNum = Number(json?.responseStatus ?? 200);
    const candidate = (json?.responseData?.translatedText || '').trim();
    const upper = candidate.toUpperCase();
    if (
      statusNum >= 400 ||
      !candidate ||
      upper.includes('MYMEMORY WARNING') ||
      upper.includes('QUERY LENGTH LIMIT EXCEEDED') ||
      upper.includes('PLEASE SELECT TWO DISTINCT LANGUAGES')
    ) {
      return '';
    }
    return candidate;
  } catch {
    return '';
  }
}

async function translateSingleChunk(
  chunk: string,
  sourceLang: 'ta' | 'en',
  targetLang: 'ta' | 'en'
): Promise<string> {
  const key = `${sourceLang}|${targetLang}|${chunk}`;
  const cached = translationCache.get(key);
  if (cached) return cached;

  const gtx = await translateChunkViaGoogleGtx(chunk, sourceLang, targetLang);
  const gtxNeedsFallback =
    sourceLang === 'ta' && targetLang === 'en' && gtx && containsTamilScript(gtx);
  if (gtx && !gtxNeedsFallback) {
    translationCache.set(key, gtx);
    return gtx;
  }

  // MyMemory enforces a strict 500-char limit; sub-chunk if needed
  const subChunks = chunk.length <= 380 ? [chunk] : splitTextForTranslation(chunk, 380);
  const subResults: string[] = [];
  for (const sub of subChunks) {
    if (sub === '\n') continue;
    const subKey = `${sourceLang}|${targetLang}|${sub}`;
    const subCached = translationCache.get(subKey);
    if (subCached) {
      subResults.push(subCached);
      continue;
    }
    const mm = await translateChunkViaMyMemory(sub, sourceLang, targetLang);
    if (mm && !(sourceLang === 'ta' && targetLang === 'en' && containsTamilScript(mm))) {
      translationCache.set(subKey, mm);
      subResults.push(mm);
    } else {
      const fb = smartFallbackTranslate(sub, sourceLang, targetLang);
      if (fb) {
        subResults.push(fb);
      } else if (mm) {
        subResults.push(mm);
      }
    }
  }

  const joined = subResults.join(' ').trim();
  if (joined && !(sourceLang === 'ta' && targetLang === 'en' && containsTamilScript(joined))) {
    translationCache.set(key, joined);
    return joined;
  }
  const best = joined || gtx;
  if (best) {
    translationCache.set(key, best);
  }
  return best;
}

export async function translateBiDirectional(
  text: string,
  sourceLang: 'ta' | 'en',
  targetLang: 'ta' | 'en'
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';

  const fullKey = `${sourceLang}|${targetLang}|${trimmed}`;
  const cached = translationCache.get(fullKey);
  if (cached) return cached;

  // Use up to 1400-char chunks (GTX supports long queries; MyMemory sub-chunks to <= 380 automatically)
  const chunks = splitTextForTranslation(trimmed, 1400);
  const outLines: string[] = [];
  let currentLineParts: string[] = [];

  for (const chunk of chunks) {
    if (chunk === '\n') {
      outLines.push(currentLineParts.join(' ').trim());
      currentLineParts = [];
      continue;
    }
    const translated = await translateSingleChunk(chunk, sourceLang, targetLang);
    if (translated) {
      currentLineParts.push(translated);
    }
  }
  if (currentLineParts.length > 0) {
    outLines.push(currentLineParts.join(' ').trim());
  }

  const finalText = outLines.join('\n').trim();
  if (finalText) {
    translationCache.set(fullKey, finalText);
    return finalText;
  }

  const fallback = smartFallbackTranslate(trimmed, sourceLang, targetLang);
  if (fallback) translationCache.set(fullKey, fallback);
  return fallback;
}

let rowIdCounter = 0;

export function buildRowPayload(tamilText: string, englishText = ''): FontRowPayload {
  const cleanTamil = (tamilText || '').trim();
  rowIdCounter += 1;
  const suffix =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return {
    id: `${Date.now()}-${rowIdCounter}-${suffix}`,
    tamil: cleanTamil,
    english: (englishText || '').trim(),
    sakalBharati: cleanTamil,
    mclMangai: tamilToMCLMangai(cleanTamil),
    mclVaidhegi: tamilToMCLVaidhegi(cleanTamil),
    bamini: tamilToBamini(cleanTamil),
    createdAt: new Date().toISOString(),
  };
}

export const UPDATED_CODE_GS = `/**
 * Google Sheet + Mobile Web App + Two-Way Sync & Beautiful Layout (Code.gs)
 * Columns: A=Tamil Unicode, B=English, C=Sakal Bharati, D=MCL Mangai, E=MCL Vaidehi, F=Bamini
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('தமிழ் Font & மொழிபெயர்ப்பு')
    .addItem('அனைத்து வரிசைகளையும் புதுப்பி (Update All Rows)', 'updateAllRows')
    .addItem('Sheet வடிவமைப்பை அழகுபடுத்து (Beautify Design)', 'beautifyActiveSheet')
    .addToUi();
}

function formatHeaderDesign(sheet) {
  const headers = [['தமிழ் வார்த்தைகள்', 'ஆங்கில மொழிபெயர்ப்பு', 'சகல்பாரதி (Sakal Bharati)', 'MCL Mangai', 'MCL Vaidehi', 'Bamini']];
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 6).setValues(headers);
  }
  sheet.setFrozenRows(1);
  const widths = [260, 260, 220, 220, 220, 220];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
  const hdrRange = sheet.getRange(1, 1, 1, 6);
  hdrRange
    .setBackground('#312E81')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(11)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true)
    .setBorder(true, true, true, true, true, true, '#1E1B4B', SpreadsheetApp.BorderStyle.SOLID);
  sheet.setRowHeight(1, 40);
}

function styleSheetRows(sheet, startRow, numRows) {
  if (numRows <= 0) return;
  const fullRange = sheet.getRange(startRow, 1, numRows, 6);
  fullRange
    .setFontSize(11)
    .setVerticalAlignment('middle')
    .setWrap(true)
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  const bgColors = [];
  for (let r = 0; r < numRows; r++) {
    const isAlt = (startRow + r) % 2 === 1;
    const rowBg = isAlt ? '#F8FAFC' : '#FFFFFF';
    bgColors.push([rowBg, rowBg, '#EEF2FF', '#FFFBEB', '#FAF5FF', '#ECFDF5']);
    sheet.setRowHeight(startRow + r, 32);
  }
  fullRange.setBackgrounds(bgColors);

  sheet.getRange(startRow, 1, numRows, 1).setFontFamily('Noto Sans Tamil').setFontColor('#0F172A');
  sheet.getRange(startRow, 2, numRows, 1).setFontFamily('Arial').setFontColor('#334155');
  sheet.getRange(startRow, 3, numRows, 1).setFontFamily('Sakal Bharati').setFontColor('#1E1B4B');
  sheet.getRange(startRow, 4, numRows, 1).setFontFamily('MCL Mangai').setFontColor('#78350F');
  sheet.getRange(startRow, 5, numRows, 1).setFontFamily('MCL Vaidehi').setFontColor('#581C87');
  sheet.getRange(startRow, 6, numRows, 1).setFontFamily('Bamini').setFontColor('#064E3B');
}

function beautifyActiveSheet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  formatHeaderDesign(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    styleSheetRows(sheet, 2, lastRow - 1);
  }
}

function handleEdit(e) {
  if (!e || !e.range) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sheet = e.range.getSheet();
    const startRow = Math.max(2, e.range.getRow());
    const numRows = e.range.getNumRows();
    const editedCol = e.range.getColumn();
    if (editedCol >= 1 && editedCol <= 6) {
      syncRowsFromColumn(sheet, startRow, numRows, editedCol);
    }
  } finally {
    lock.releaseLock();
  }
}

function updateAllRows() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  formatHeaderDesign(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    syncRowsFromColumn(sheet, 2, lastRow - 1, 1);
  }
}

function syncRowsFromColumn(sheet, startRow, numRows, sourceCol) {
  const sourceValues = sheet.getRange(startRow, sourceCol, numRows, 1).getValues();
  const colA = [], colB = [], colC = [], colD = [], colE = [], colF = [];

  for (let i = 0; i < sourceValues.length; i++) {
    const inputText = sourceValues[i][0] ? String(sourceValues[i][0]).trim() : '';
    if (!inputText) {
      colA.push(['']); colB.push(['']); colC.push(['']);
      colD.push(['']); colE.push(['']); colF.push(['']);
      continue;
    }

    let unicodeTamil = '';
    let englishText = '';

    if (sourceCol === 1 || sourceCol === 3) {
      unicodeTamil = inputText;
    } else if (sourceCol === 2) {
      englishText = inputText;
      try { unicodeTamil = LanguageApp.translate(inputText, 'en', 'ta'); } catch (_) { unicodeTamil = inputText; }
    } else if (sourceCol === 4) {
      unicodeTamil = mclMangaiToTamil(inputText);
    } else if (sourceCol === 5) {
      unicodeTamil = mclVaidhegiToTamil(inputText);
    } else if (sourceCol === 6) {
      unicodeTamil = baminiToTamil(inputText);
    }

    if (sourceCol !== 2) {
      try { englishText = LanguageApp.translate(unicodeTamil, 'ta', 'en'); } catch (_) { englishText = ''; }
    }

    colA.push([sourceCol === 1 ? inputText : unicodeTamil]);
    colB.push([englishText]);
    colC.push([sourceCol === 3 ? inputText : unicodeTamil]);
    colD.push([sourceCol === 4 ? inputText : tamilToMCLMangai(unicodeTamil)]);
    colE.push([sourceCol === 5 ? inputText : tamilToMCLVaidhegi(unicodeTamil)]);
    colF.push([sourceCol === 6 ? inputText : tamilToBamini(unicodeTamil)]);
  }

  sheet.getRange(startRow, 1, numRows, 1).setValues(colA);
  sheet.getRange(startRow, 2, numRows, 1).setValues(colB);
  sheet.getRange(startRow, 3, numRows, 1).setValues(colC);
  sheet.getRange(startRow, 4, numRows, 1).setValues(colD);
  sheet.getRange(startRow, 5, numRows, 1).setValues(colE);
  sheet.getRange(startRow, 6, numRows, 1).setValues(colF);
  styleSheetRows(sheet, startRow, numRows);
}

function doPost(e) {
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = payload.sheetTabName ? (ss.getSheetByName(payload.sheetTabName) || ss.getSheets()[0]) : ss.getSheets()[0];

    formatHeaderDesign(sheet);

    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    const startRow = sheet.getLastRow() + 1;
    const output = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const t = String(r.tamil || '').trim();
      const en = String(r.english || '').trim();
      const sb = String(r.sakalBharati || t).trim();
      const mg = String(r.mclMangai || '').trim();
      const vd = String(r.mclVaidhegi || '').trim();
      const bm = String(r.bamini || '').trim();
      if (!t && !en && !mg && !vd && !bm) continue;
      output.push([t, en, sb, mg, vd, bm]);
    }

    if (output.length > 0) {
      sheet.getRange(startRow, 1, output.length, 6).setValues(output);
      styleSheetRows(sheet, startRow, output.length);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true, count: output.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  return ContentService.createTextOutput('OK - Sashtik Font Web App Connected')
    .setMimeType(ContentService.MimeType.TEXT);
}

function tamilToMCLMangai(text) {
  return (text || '').split('ங்').join('’;').split('டி').join('o').split(',').join('.').split('-').join('?');
}
function tamilToMCLVaidhegi(text) {
  return (text || '').split('ங்').join('’;').split('ஹ').join('~').split('ஷ').join('c&').split('டி').join('o').split(',').join('.');
}
function tamilToBamini(text) {
  return (text || '')
    .split('ங்').join('q;')
    .split('டி').join('b')
    .split('டீ').join('B')
    .split('சூ').join('#')
    .split('ே').join('N')
    .split('ெ').join('n')
    .split(',').join('>');
}
function mclMangaiToTamil(text) {
  return (text || '').split('’;').join('ங்').split('o').join('டி').split(',').join('இ').split('.').join(',').split('?').join('-');
}
function mclVaidhegiToTamil(text) {
  return (text || '').split('’;').join('ங்').split('~').join('ஹ').split('c&').join('ஷ').split('o').join('டி').split(',').join('இ').split('.').join(',');
}
function baminiToTamil(text) {
  return (text || '')
    .split('q;').join('ங்')
    .split('#').join('சூ')
    .split('b').join('டி')
    .split('B').join('டீ')
    .split(',').join('இ')
    .split('>').join(',');
}`;
