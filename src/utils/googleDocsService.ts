import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { isLocalAssetHost } from './androidBridge';
import { auth } from './firebaseClient';
import { FontColumnKey, FontRowPayload } from './tamilFontEngine';

export const SCOPES = ['https://www.googleapis.com/auth/documents'];

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'consent select_account' });

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export class GoogleDocsAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleDocsAuthError';
  }
}

export function initGoogleDocsAuth(
  onAuthChange: (state: { user: User | null; hasToken: boolean }) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onAuthChange({ user: null, hasToken: false });
      return;
    }
    if (cachedAccessToken) {
      onAuthChange({ user, hasToken: true });
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthChange({ user, hasToken: false });
    }
  });
}

export async function signInWithGoogleDocs(): Promise<{
  user: User;
  accessToken: string;
}> {
  if (isLocalAssetHost()) {
    throw new Error(
      'Google Docs இணைப்பிற்கு இந்த செயலியை Chrome உலாவியில் (இணைய இணைப்பு மூலம்) திறந்து உள்நுழையவும்.'
    );
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google Docs அணுகல் அனுமதி கிடைக்கவில்லை.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Google உள்நுழைவு சாளரம் மூடப்பட்டது. மீண்டும் முயற்சிக்கவும்.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'உலாவி Popup தடுக்கப்பட்டுள்ளது. Popup அனுமதியை இயக்கி மீண்டும் முயற்சிக்கவும்.'
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export function getDocsAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearDocsAccessToken(): void {
  cachedAccessToken = null;
}

export async function signOutGoogleDocs(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function extractGoogleDocId(input: string): string | null {
  const clean = (input || '').trim();
  if (!clean) return null;
  const match = clean.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(clean) && !clean.includes('http')) {
    return clean;
  }
  return null;
}

interface DocsParagraphElement {
  textRun?: { content?: string };
}

interface DocsStructuralElement {
  endIndex?: number;
  paragraph?: { elements?: DocsParagraphElement[] };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocsStructuralElement[];
      }>;
    }>;
  };
}

interface GoogleDocApiResponse {
  documentId: string;
  title: string;
  body?: {
    content?: DocsStructuralElement[];
  };
}

function extractTextFromElements(elements: DocsStructuralElement[] = []): string {
  const parts: string[] = [];
  for (const el of elements) {
    if (el.paragraph?.elements) {
      for (const pe of el.paragraph.elements) {
        if (pe.textRun?.content) {
          parts.push(pe.textRun.content);
        }
      }
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cellTexts: string[] = [];
        for (const cell of row.tableCells ?? []) {
          cellTexts.push(extractTextFromElements(cell.content ?? []).trim());
        }
        parts.push(`${cellTexts.join(' | ')}\n`);
      }
    }
  }
  return parts.join('');
}

async function docsFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new GoogleDocsAuthError(
      'Google உள்நுழைவு நேரம் முடிந்துவிட்டது. மீண்டும் "Sign in with Google" அழுத்தவும்.'
    );
  }

  if (!res.ok) {
    let errMsg = `Google Docs API பிழை (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        errMsg = errJson.error.message;
      }
    } catch {
      // keep default error text
    }
    throw new Error(errMsg);
  }

  return (await res.json()) as T;
}

export async function getGoogleDocInfo(
  docId: string,
  accessToken: string
): Promise<{
  documentId: string;
  title: string;
  docUrl: string;
  endIndex: number;
  plainText: string;
}> {
  const data = await docsFetch<GoogleDocApiResponse>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}`,
    accessToken
  );

  const elements = data.body?.content ?? [];
  const lastEl = elements[elements.length - 1];
  const endIndex = Math.max(1, (lastEl?.endIndex ?? 2) - 1);
  const plainText = extractTextFromElements(elements).trim();

  return {
    documentId: data.documentId,
    title: data.title || 'Untitled Document',
    docUrl: `https://docs.google.com/document/d/${data.documentId}/edit`,
    endIndex,
    plainText,
  };
}

export async function createGoogleDoc(
  title: string,
  accessToken: string
): Promise<{
  documentId: string;
  title: string;
  docUrl: string;
}> {
  const cleanTitle = title.trim() || 'சஷ்டிக் font — தமிழ் & ஆங்கிலம்';
  const created = await docsFetch<GoogleDocApiResponse>(
    'https://docs.googleapis.com/v1/documents',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ title: cleanTitle }),
    }
  );

  return {
    documentId: created.documentId,
    title: created.title || cleanTitle,
    docUrl: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

export interface AppendDocOptions {
  columns?: FontColumnKey[];
}

const DEFAULT_COLUMNS: FontColumnKey[] = [
  'tamil',
  'english',
  'sakal',
  'mangai',
  'vaidhegi',
  'bamini',
];

type RgbColor = { red: number; green: number; blue: number };

const COLORS: Record<string, RgbColor> = {
  deepIndigo: { red: 0.118, green: 0.106, blue: 0.294 }, // #1E1B4B
  indigo: { red: 0.216, green: 0.188, blue: 0.639 }, // #3730A3
  royalIndigo: { red: 0.263, green: 0.22, blue: 0.792 }, // #4338CA
  softIndigoBg: { red: 0.933, green: 0.949, blue: 1.0 }, // #EEF2FF
  accentIndigo: { red: 0.388, green: 0.4, blue: 0.945 }, // #6366F1
  softIndigoBorder: { red: 0.78, green: 0.824, blue: 0.996 }, // #C7D2FE
  slateDark: { red: 0.059, green: 0.09, blue: 0.165 }, // #0F172A
  slateMuted: { red: 0.278, green: 0.333, blue: 0.412 }, // #475569
  slateBorder: { red: 0.796, green: 0.835, blue: 0.882 }, // #CBD5E1
  amberDark: { red: 0.706, green: 0.325, blue: 0.035 }, // #B45309
  purpleDark: { red: 0.494, green: 0.133, blue: 0.808 }, // #7E22CE
  emeraldDark: { red: 0.016, green: 0.471, blue: 0.341 }, // #047857
};

export async function appendRowsToGoogleDoc(
  docId: string,
  rows: FontRowPayload[],
  accessToken: string,
  options?: AppendDocOptions
): Promise<{
  documentId: string;
  title: string;
  docUrl: string;
  addedCount: number;
}> {
  if (rows.length === 0) {
    throw new Error('சேர்ப்பதற்குத் தரவுகள் இல்லை.');
  }

  const info = await getGoogleDocInfo(docId, accessToken);
  const insertIndex = info.endIndex;
  const cols = options?.columns && options.columns.length > 0 ? options.columns : DEFAULT_COLUMNS;

  let buf = '';
  const textStyleSpans: Array<{
    start: number;
    end: number;
    fontFamily?: string;
    fontSizePt?: number;
    bold?: boolean;
    color?: RgbColor;
  }> = [];
  const paragraphStyleSpans: Array<{
    start: number;
    end: number;
    style: Record<string, unknown>;
    fields: string;
  }> = [];

  const pushTextSpan = (
    start: number,
    end: number,
    opts: {
      fontFamily?: string;
      fontSizePt?: number;
      bold?: boolean;
      color?: RgbColor;
    }
  ) => {
    if (end > start) {
      textStyleSpans.push({ start, end, ...opts });
    }
  };

  const pushParaSpan = (
    start: number,
    end: number,
    style: Record<string, unknown>,
    fields: string
  ) => {
    if (end > start) {
      const safeEnd = buf[end - 1] === '\n' && end - start > 1 ? end - 1 : end;
      paragraphStyleSpans.push({ start, end: safeEnd, style, fields });
    }
  };

  if (info.plainText.length > 0) {
    buf += '\n';
  }

  const appendStyledField = (
    value: string,
    valueFont?: string
  ) => {
    const cleanVal = String(value || '').replace(/\r\n?/g, '\n').trim();
    if (!cleanVal) return;

    const valStart = buf.length;
    buf += cleanVal;
    const valEnd = buf.length;
    pushTextSpan(valStart, valEnd, {
      fontFamily: valueFont || 'Noto Sans Tamil',
      fontSizePt: 11,
      bold: false,
      color: COLORS.slateDark,
    });
    buf += '\n';
  };

  rows.forEach((row, idx) => {
    const bodyStart = buf.length;
    if (cols.includes('tamil')) {
      appendStyledField(row.tamil, 'Noto Sans Tamil');
    }
    if (cols.includes('english')) {
      appendStyledField(row.english, 'Arial');
    }
    if (cols.includes('sakal')) {
      appendStyledField(row.sakalBharati || row.tamil, 'Sakal Bharati');
    }
    if (cols.includes('mangai')) {
      appendStyledField(row.mclMangai, 'MCL Mangai');
    }
    if (cols.includes('vaidhegi')) {
      appendStyledField(row.mclVaidhegi, 'MCL Vaidehi');
    }
    if (cols.includes('bamini')) {
      appendStyledField(row.bamini, 'Bamini');
    }
    const bodyEnd = buf.length;

    if (bodyEnd > bodyStart) {
      pushParaSpan(
        bodyStart,
        bodyEnd,
        {
          indentStart: { magnitude: 10, unit: 'PT' },
          spaceAbove: { magnitude: 2, unit: 'PT' },
          spaceBelow: { magnitude: 4, unit: 'PT' },
          lineSpacing: 120,
          borderLeft: {
            color: { color: { rgbColor: COLORS.accentIndigo } },
            width: { magnitude: 2.5, unit: 'PT' },
            padding: { magnitude: 8, unit: 'PT' },
            dashStyle: 'SOLID',
          },
        },
        'indentStart,spaceAbove,spaceBelow,lineSpacing,borderLeft'
      );
    }

    if (idx < rows.length - 1) {
      buf += '\n';
    }
  });

  if (!buf.trim()) {
    throw new Error('சேர்ப்பதற்குப் பொருத்தமான உரை இல்லை.');
  }

  const requests: Array<Record<string, unknown>> = [
    {
      insertText: {
        location: { index: insertIndex },
        text: buf,
      },
    },
  ];

  for (const ps of paragraphStyleSpans) {
    requests.push({
      updateParagraphStyle: {
        range: {
          startIndex: insertIndex + ps.start,
          endIndex: insertIndex + ps.end,
        },
        paragraphStyle: ps.style,
        fields: ps.fields,
      },
    });
  }

  for (const ts of textStyleSpans) {
    const textStyle: Record<string, unknown> = {};
    const fields: string[] = [];
    if (ts.fontFamily) {
      textStyle.weightedFontFamily = { fontFamily: ts.fontFamily };
      fields.push('weightedFontFamily');
    }
    if (ts.fontSizePt) {
      textStyle.fontSize = { magnitude: ts.fontSizePt, unit: 'PT' };
      fields.push('fontSize');
    }
    if (typeof ts.bold === 'boolean') {
      textStyle.bold = ts.bold;
      fields.push('bold');
    }
    if (ts.color) {
      textStyle.foregroundColor = { color: { rgbColor: ts.color } };
      fields.push('foregroundColor');
    }
    if (fields.length > 0) {
      requests.push({
        updateTextStyle: {
          range: {
            startIndex: insertIndex + ts.start,
            endIndex: insertIndex + ts.end,
          },
          textStyle,
          fields: fields.join(','),
        },
      });
    }
  }

  await docsFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );

  return {
    documentId: info.documentId,
    title: info.title,
    docUrl: info.docUrl,
    addedCount: rows.length,
  };
}
