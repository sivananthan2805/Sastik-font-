import 'dotenv/config';
import { createPartFromUri, FileState, GoogleGenAI, Type } from '@google/genai';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import { upsertApkEntriesAndSign } from './src/utils/apkCustomizer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function isAllowedAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' ||
        parsed.hostname === 'script.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  models: string[],
  buildParams: (
    model: string
  ) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  let lastErr: unknown;
  for (let m = 0; m < models.length; m++) {
    const model = models[m];
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent(buildParams(model));
      } catch (err) {
        lastErr = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isAuthError =
          msg.includes('api_key') || msg.includes('permission_denied') || msg.includes('403');
        if (isAuthError) {
          throw err;
        }
        const transient = isTransientGeminiError(err);
        if (!transient) {
          // Non-transient model/argument issue: skip remaining retries on this model and try next fallback model
          if (m < models.length - 1) {
            break;
          }
          throw err;
        }
        const hasMoreAttempts = attempt < maxAttempts || m < models.length - 1;
        if (hasMoreAttempts) {
          const waitMs = attempt === 1 ? 850 : 1200;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
    }
  }
  throw lastErr;
}

function formatGeminiRouteError(
  err: unknown,
  prefix: string
): { statusCode: number; error: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      statusCode: 403,
      error: 'API Key அனுமதிப் பிழை. Settings > Secrets-ல் GEMINI_API_KEY-ஐச் சரிபார்க்கவும்.',
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      statusCode: 503,
      error: 'சர்வரில் தற்போது அதிகப் பயனர் நெரிசல் உள்ளது. 5 நொடிகள் கழித்து மீண்டும் முயற்சிக்கவும்.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      statusCode: 429,
      error: 'அதிக கோரிக்கைகள் (Quota limit). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.',
    };
  }

  let cleanMsg = raw;
  try {
    const jsonStart = raw.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(raw.slice(jsonStart)) as { error?: { message?: string }; message?: string };
      if (parsed?.error?.message) cleanMsg = parsed.error.message;
      else if (parsed?.message) cleanMsg = parsed.message;
    }
  } catch {
    cleanMsg = raw.replace(/\{[\s\S]*\}/g, '').trim();
  }

  const safeSnippet = (cleanMsg || 'சர்வர் பிழை').slice(0, 120);
  return {
    statusCode: 500,
    error: `${prefix}: ${safeSnippet}`,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '35mb' }));

  // Serve Android APK with proper MIME headers and stamp live request origin into assets/www/server-config.json
  const signedApkCache = new Map<string, { mtimeMs: number; buf: Buffer }>();
  const serveApk = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const prodPath = path.resolve(__dirname, 'dist', 'sashtik-font.apk');
    const pubPath = path.resolve(__dirname, 'public', 'sashtik-font.apk');
    const apkPath = fs.existsSync(pubPath) ? pubPath : prodPath;
    if (!fs.existsSync(apkPath)) {
      next();
      return;
    }

    const stat = fs.statSync(apkPath);
    const rawHost = String(req.get('x-forwarded-host') || req.get('host') || '')
      .split(',')[0]
      .trim();
    const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const isPublicOrigin =
      Boolean(rawHost) &&
      !rawHost.startsWith('localhost') &&
      !rawHost.startsWith('127.0.0.1');

    if (isPublicOrigin) {
      const origin = `${rawProto}://${rawHost}`.replace(/\/+$/, '');
      const cached = signedApkCache.get(origin);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', String(cached.buf.length));
        res.setHeader('Content-Disposition', 'attachment; filename="sastik font.apk"; filename*=UTF-8\'\'sastik%20font.apk');
        res.send(cached.buf);
        return;
      }

      try {
        const baseBytes = new Uint8Array(await fs.promises.readFile(apkPath));
        const configBytes = new TextEncoder().encode(
          JSON.stringify({ serverUrl: origin })
        );
        const signed = await upsertApkEntriesAndSign(baseBytes, {
          'assets/www/server-config.json': configBytes,
        });
        const buf = Buffer.from(signed);
        if (signedApkCache.size >= 8) {
          const oldest = signedApkCache.keys().next().value;
          if (oldest) signedApkCache.delete(oldest);
        }
        signedApkCache.set(origin, { mtimeMs: stat.mtimeMs, buf });
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('Content-Disposition', 'attachment; filename="sastik font.apk"; filename*=UTF-8\'\'sastik%20font.apk');
        res.send(buf);
        return;
      } catch (err) {
        console.warn('APK origin stamp fallback:', err);
      }
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', 'attachment; filename="sastik font.apk"; filename*=UTF-8\'\'sastik%20font.apk');
    fs.createReadStream(apkPath).pipe(res);
  };
  app.get('/sashtik-font.apk', (req, res, next) => {
    void serveApk(req, res, next);
  });
  app.get('/tamil-multifont-studio.apk', (req, res, next) => {
    void serveApk(req, res, next);
  });

  // Proxy for Google Apps Script Web App URL (eliminates browser CORS & multi-account redirect errors)
  app.post('/api/apps-script', async (req: express.Request, res: express.Response) => {
    const body = (req.body || {}) as {
      url?: string;
      method?: string;
      payload?: unknown;
    };
    const targetUrl = typeof body.url === 'string' ? body.url.replace(/\s+/g, '') : '';
    const method = body.method === 'POST' ? 'POST' : 'GET';

    if (!targetUrl || !isAllowedAppsScriptUrl(targetUrl)) {
      res.status(400).json({
        ok: false,
        error: 'சரியான Google Apps Script URL (https://script.google.com/macros/.../exec) தேவை.',
      });
      return;
    }

    try {
      const fetchInit: RequestInit = {
        method,
        redirect: 'follow',
      };
      if (method === 'POST') {
        fetchInit.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
        fetchInit.body = JSON.stringify(body.payload ?? {});
      }

      const upstream = await fetch(targetUrl, fetchInit);
      const text = await upstream.text();
      const finalUrl = upstream.url || '';

      const trimmedText = text.trim();
      const lowerText = trimmedText.toLowerCase();
      const isHtml =
        lowerText.startsWith('<!doctype html') || lowerText.startsWith('<html');

      const needsAuth =
        finalUrl.includes('accounts.google.com') ||
        text.includes('ServiceLogin') ||
        text.includes('accounts.google.com') ||
        upstream.status === 401 ||
        upstream.status === 403 ||
        (isHtml && lowerText.includes('sign in'));

      if (needsAuth) {
        res.status(200).json({
          ok: false,
          authRequired: true,
          status: upstream.status,
          error:
            'Apps Script அனுமதி "Only myself" என உள்ளது! Apps Script-ல் Deploy > Manage deployments > Who has access என்பதை "Anyone" என மாற்றவும்.',
        });
        return;
      }

      if (isHtml) {
        let htmlErr =
          'Apps Script சரியான பதில் தரவில்லை. Code.gs-ஐ Save செய்து Deploy > New deployment > Who has access: "Anyone" என உருவாக்கிய .../exec URL-ஐப் போடவும்.';
        if (text.includes('Script function not found: doGet')) {
          htmlErr =
            'Apps Script-ல் doGet() இல்லை அல்லது பழைய deployment உள்ளது! வலது பக்கம் உள்ள Code.gs-ஐ ஒட்டி Deploy > New deployment செய்யவும்.';
        } else if (text.includes('Script function not found: doPost')) {
          htmlErr =
            'Apps Script-ல் doPost() இல்லை! வலது பக்கம் உள்ள Code.gs-ஐ ஒட்டி Deploy > New deployment செய்யவும்.';
        } else if (lowerText.includes('authorization is required')) {
          htmlErr =
            'Apps Script-ல் Google Sheet அனுமதி (Authorize) கொடுக்கப்படவில்லை! Apps Script Editor-ல் ஒருமுறை Run செய்து Allow கொடுக்கவும்.';
        } else if (lowerText.includes('page not found') || upstream.status === 404) {
          htmlErr =
            'இந்த Web App URL தவறானது அல்லது நீக்கப்பட்டுவிட்டது. புதிதாக Deploy > New deployment செய்து .../exec URL-ஐ எடுக்கவும்.';
        }
        res.status(200).json({
          ok: false,
          status: upstream.status,
          error: htmlErr,
        });
        return;
      }

      if (!upstream.ok) {
        res.status(200).json({
          ok: false,
          status: upstream.status,
          error: `Apps Script HTTP ${upstream.status}: ${text.slice(0, 140)}`,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        status: upstream.status,
        body: text.slice(0, 1000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      res.status(200).json({
        ok: false,
        error: `இணைப்பு தோல்வி: ${msg}`,
      });
    }
  });

  // Helpers to extract structured text + tables from DOCX (ZIP + XML) without extra dependencies
  const readZipEntriesFromBuffer = (buf: Buffer): Map<string, Buffer> => {
    const files = new Map<string, Buffer>();
    let eocdOffset = -1;
    const minSearch = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minSearch; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return files;

    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let cdOffset = buf.readUInt32LE(eocdOffset + 16);

    for (let idx = 0; idx < totalEntries && cdOffset + 46 <= buf.length; idx++) {
      if (buf.readUInt32LE(cdOffset) !== 0x02014b50) break;
      const method = buf.readUInt16LE(cdOffset + 10);
      const compSize = buf.readUInt32LE(cdOffset + 20);
      const nameLen = buf.readUInt16LE(cdOffset + 28);
      const extraLen = buf.readUInt16LE(cdOffset + 30);
      const commentLen = buf.readUInt16LE(cdOffset + 32);
      const lfhOffset = buf.readUInt32LE(cdOffset + 42);
      const rawName = buf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
      const fileName = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (
        compSize !== 0xffffffff &&
        lfhOffset + 30 <= buf.length &&
        buf.readUInt32LE(lfhOffset) === 0x04034b50
      ) {
        const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
        const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
        const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
        if (dataStart + compSize <= buf.length) {
          const compressed = buf.subarray(dataStart, dataStart + compSize);
          try {
            if (method === 0) {
              files.set(fileName, compressed);
            } else if (method === 8) {
              files.set(fileName, zlib.inflateRawSync(compressed));
            }
          } catch {
            // Skip malformed zip entry
          }
        }
      }
    }
    return files;
  };

  const getZipEntryCaseInsensitive = (
    entries: Map<string, Buffer>,
    targetPath: string
  ): Buffer | undefined => {
    const direct = entries.get(targetPath);
    if (direct) return direct;
    const lowerTarget = targetPath.toLowerCase();
    for (const [k, v] of entries.entries()) {
      if (k.toLowerCase() === lowerTarget) return v;
    }
    return undefined;
  };

  const isZipDocxBuffer = (buf: Buffer): boolean => {
    if (!buf || buf.length < 30) return false;
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) return false;
    const entries = readZipEntriesFromBuffer(buf);
    if (getZipEntryCaseInsensitive(entries, 'word/document.xml')) return true;
    for (const k of entries.keys()) {
      if (/^word\/document\d*\.xml$/i.test(k)) return true;
    }
    return false;
  };

  const decodeXmlEntities = (xml: string): string =>
    xml
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
        String.fromCodePoint(parseInt(hex, 16))
      )
      .replace(/&#(\d+);/g, (_m, dec: string) =>
        String.fromCodePoint(parseInt(dec, 10))
      );

  const findMatchingXmlElementEnd = (
    xml: string,
    openIdx: number,
    tagName: string
  ): number => {
    const openPrefix = `<${tagName}`;
    const closeTag = `</${tagName}>`;
    const firstTagEnd = xml.indexOf('>', openIdx);
    if (firstTagEnd === -1) return -1;
    if (xml[firstTagEnd - 1] === '/') return firstTagEnd + 1;

    let depth = 1;
    let pos = firstTagEnd + 1;
    while (pos < xml.length && depth > 0) {
      const nextOpen = xml.indexOf(openPrefix, pos);
      const nextClose = xml.indexOf(closeTag, pos);
      if (nextClose === -1) return -1;

      if (nextOpen !== -1 && nextOpen < nextClose) {
        const ch = xml[nextOpen + openPrefix.length];
        if (ch === '>' || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '/') {
          const tagClose = xml.indexOf('>', nextOpen);
          if (tagClose === -1) return -1;
          if (xml[tagClose - 1] !== '/') {
            depth += 1;
          }
          pos = tagClose + 1;
        } else {
          pos = nextOpen + openPrefix.length;
        }
      } else {
        depth -= 1;
        pos = nextClose + closeTag.length;
      }
    }
    return depth === 0 ? pos : -1;
  };

  const extractDocxStructuredOutline = (
    docxBuf: Buffer
  ): { text: string; plainText: string; legacyFonts: string[] } => {
    const entries = readZipEntriesFromBuffer(docxBuf);
    let docBuf = getZipEntryCaseInsensitive(entries, 'word/document.xml');
    if (!docBuf) {
      for (const [k, v] of entries.entries()) {
        if (/^word\/document\d*\.xml$/i.test(k)) {
          docBuf = v;
          break;
        }
      }
    }
    const docXml = docBuf?.toString('utf8') || '';
    if (!docXml) {
      throw new Error('Word (.docx) ஆவணத்தின் உள்ளடக்கம் படிக்க முடியாத நிலையில் உள்ளது.');
    }

    const legacyFontRegex =
      /bamini|mangai|vaidhegi|sakal|vanavil|kalaham|shree.?tam|anjal|murasu|\btab[-_ ]|\btam[-_ ]|\btsc/i;
    const legacyFonts = new Set<string>();
    const collectLegacyFonts = (xml: string) => {
      for (const m of xml.matchAll(/w:(?:ascii|hAnsi|cs)="([^"]+)"/g)) {
        const fname = (m[1] || '').trim();
        if (legacyFontRegex.test(fname)) {
          legacyFonts.add(fname);
        }
      }
    };

    const stylesXml = getZipEntryCaseInsensitive(entries, 'word/styles.xml')?.toString('utf8') || '';
    if (stylesXml) collectLegacyFonts(stylesXml);
    collectLegacyFonts(docXml);

    const extractParaParts = (paraXml: string): {
      align: string;
      bold: boolean;
      underline: boolean;
      indentLevel: number;
      firstLine: boolean;
      text: string;
      nestedTextboxes: string[];
    } => {
      const nestedTextboxes: string[] = [];
      let outerXml = paraXml;
      // Extract any nested <w:txbxContent> blocks cleanly without corrupting outer <w:p>
      while (true) {
        const tbStart = outerXml.indexOf('<w:txbxContent');
        if (tbStart === -1) break;
        const tbEnd = findMatchingXmlElementEnd(outerXml, tbStart, 'w:txbxContent');
        if (tbEnd === -1) break;
        nestedTextboxes.push(outerXml.slice(tbStart, tbEnd));
        outerXml = outerXml.slice(0, tbStart) + outerXml.slice(tbEnd);
      }

      const alignMatch = outerXml.match(/<w:jc\b[^>]*w:val="([^"]+)"/);
      const align = alignMatch ? alignMatch[1] : 'left';
      const bold = /<w:b(?:\s|\/|>)(?!\s*w:val="(?:0|false)")/.test(outerXml);
      const underline = /<w:u\b(?![^>]*w:val="none")/.test(outerXml);
      const indLeftMatch = outerXml.match(/<w:ind\b[^>]*w:left="(\d+)"/);
      const indLeftDxa = indLeftMatch ? parseInt(indLeftMatch[1], 10) : 0;
      const indentLevel = indLeftDxa >= 1080 ? 2 : indLeftDxa >= 360 ? 1 : 0;
      const firstLineMatch = outerXml.match(/<w:ind\b[^>]*w:firstLine="(\d+)"/);
      const firstLine = Boolean(firstLineMatch && parseInt(firstLineMatch[1], 10) >= 240);

      const cleaned = outerXml
        .replace(/<w:tab\b[^>]*\/>/g, '\t')
        .replace(/<w:br\b[^>]*\/>/g, '\n')
        .replace(/<w:cr\b[^>]*\/>/g, '\n');

      const wRuns = Array.from(cleaned.matchAll(/<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g)).map(
        (m) => decodeXmlEntities(m[1] || '')
      );
      let text = wRuns
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/^\n+|\n+$/g, '')
        .replace(/[ \t]+$/, '');

      if (!text.trim()) {
        const drawingRuns = Array.from(
          cleaned.matchAll(/<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g)
        ).map((m) => decodeXmlEntities(m[1] || ''));
        text = drawingRuns
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/^\n+|\n+$/g, '')
          .replace(/[ \t]+$/, '');
      }

      return { align, bold, underline, indentLevel, firstLine, text, nestedTextboxes };
    };

    const lines: string[] = [];
    const plainLines: string[] = [];

    const walkXmlContainer = (containerXml: string, tagPrefix = '') => {
      let cursor = 0;
      while (cursor < containerXml.length) {
        const nextP = containerXml.indexOf('<w:p', cursor);
        const nextTbl = containerXml.indexOf('<w:tbl', cursor);
        if (nextP === -1 && nextTbl === -1) break;

        const isTable = nextTbl !== -1 && (nextP === -1 || nextTbl < nextP);
        if (!isTable) {
          const nextChar = containerXml[nextP + 4];
          if (
            nextChar !== '>' &&
            nextChar !== ' ' &&
            nextChar !== '\t' &&
            nextChar !== '\r' &&
            nextChar !== '\n' &&
            nextChar !== '/'
          ) {
            cursor = nextP + 4;
            continue;
          }
          const closeEnd = findMatchingXmlElementEnd(containerXml, nextP, 'w:p');
          if (closeEnd === -1) break;
          const pXml = containerXml.slice(nextP, closeEnd);
          const p = extractParaParts(pXml);
          if (p.text.trim()) {
            const tags: string[] = [];
            if (tagPrefix) {
              tags.push(tagPrefix.trim());
            } else {
              if (p.align === 'center') tags.push('[CENTER]');
              else if (p.align === 'right') tags.push('[RIGHT]');
              else if (p.align === 'both') tags.push('[JUSTIFY]');
              if (p.indentLevel > 0) tags.push(`[INDENT:${p.indentLevel}]`);
              if (p.firstLine) tags.push('[FIRSTLINE]');
              if (p.underline) tags.push('[UNDERLINE]');
              if (p.bold && p.align !== 'center' && p.align !== 'right') tags.push('[HEADING]');
              else if (p.bold) tags.push('[BOLD]');
            }
            const prefix = tags.length ? `${tags.join(' ')} ` : '';
            lines.push(`${prefix}${p.text}`);
            plainLines.push(p.text);
          }
          for (const tbXml of p.nestedTextboxes) {
            walkXmlContainer(tbXml, tagPrefix);
          }
          cursor = closeEnd;
        } else {
          const nextChar = containerXml[nextTbl + 6];
          if (
            nextChar !== '>' &&
            nextChar !== ' ' &&
            nextChar !== '\t' &&
            nextChar !== '\r' &&
            nextChar !== '\n' &&
            nextChar !== '/'
          ) {
            cursor = nextTbl + 6;
            continue;
          }
          const closeTblEnd = findMatchingXmlElementEnd(containerXml, nextTbl, 'w:tbl');
          if (closeTblEnd === -1) break;
          const tblXml = containerXml.slice(nextTbl, closeTblEnd);
          const tblBordersMatch = tblXml.match(/<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/);
          const isBorderless =
            Boolean(tblBordersMatch) &&
            !/w:val="(?:single|double|thick|dotted|dashed)"/i.test(tblBordersMatch![1]);
          lines.push(isBorderless ? '[TABLE START BORDERLESS]' : '[TABLE START]');
          // Walk rows carefully (top-level rows of this table)
          let trCursor = 0;
          while (trCursor < tblXml.length) {
            const nextTr = tblXml.indexOf('<w:tr', trCursor);
            if (nextTr === -1) break;
            const trCh = tblXml[nextTr + 5];
            if (trCh !== '>' && trCh !== ' ' && trCh !== '/') {
              trCursor = nextTr + 5;
              continue;
            }
            const trEnd = findMatchingXmlElementEnd(tblXml, nextTr, 'w:tr');
            if (trEnd === -1) break;
            const trXml = tblXml.slice(nextTr, trEnd);
            const cells: string[] = [];
            let tcCursor = 0;
            while (tcCursor < trXml.length) {
              const nextTc = trXml.indexOf('<w:tc', tcCursor);
              if (nextTc === -1) break;
              const tcCh = trXml[nextTc + 5];
              if (tcCh !== '>' && tcCh !== ' ' && tcCh !== '/') {
                tcCursor = nextTc + 5;
                continue;
              }
              const tcEnd = findMatchingXmlElementEnd(trXml, nextTc, 'w:tc');
              if (tcEnd === -1) break;
              const tcXml = trXml.slice(nextTc, tcEnd);
              const cellTexts: string[] = [];
              let cpCursor = 0;
              while (cpCursor < tcXml.length) {
                const cpStart = tcXml.indexOf('<w:p', cpCursor);
                if (cpStart === -1) break;
                const cpCh = tcXml[cpStart + 4];
                if (cpCh !== '>' && cpCh !== ' ' && cpCh !== '/') {
                  cpCursor = cpStart + 4;
                  continue;
                }
                const cpEnd = findMatchingXmlElementEnd(tcXml, cpStart, 'w:p');
                if (cpEnd === -1) break;
                const cp = extractParaParts(tcXml.slice(cpStart, cpEnd));
                if (cp.text.trim()) cellTexts.push(cp.text);
                cpCursor = cpEnd;
              }
              cells.push(cellTexts.join('\n') || '____');
              tcCursor = tcEnd;
            }
            if (cells.length > 0) {
              lines.push(`| ${cells.join(' | ')} |`);
              plainLines.push(cells.filter((c) => c !== '____').join(' : '));
            }
            trCursor = trEnd;
          }
          lines.push('[TABLE END]');
          cursor = closeTblEnd;
        }
      }
    };

    const headerKeys = Array.from(entries.keys())
      .filter((k) => /^word\/header\d*\.xml$/i.test(k))
      .sort();
    for (const hk of headerKeys) {
      const hXml = entries.get(hk)?.toString('utf8') || '';
      if (hXml) {
        collectLegacyFonts(hXml);
        walkXmlContainer(hXml, '[HEADER] ');
      }
    }

    const bodyMatch = docXml.match(/<w:body>([\s\S]*)<\/w:body>/);
    const bodyXml = bodyMatch ? bodyMatch[1] : docXml;
    walkXmlContainer(bodyXml);

    const extraKeys = Array.from(entries.keys())
      .filter((k) => /^word\/(?:footnotes|endnotes|footer\d*)\.xml$/i.test(k))
      .sort();
    for (const ek of extraKeys) {
      const eXml = entries.get(ek)?.toString('utf8') || '';
      if (eXml) {
        collectLegacyFonts(eXml);
        const tag = /footer/i.test(ek) ? '[FOOTER] ' : '[NOTE] ';
        walkXmlContainer(eXml, tag);
      }
    }

    return {
      text: lines.join('\n'),
      plainText: plainLines.filter(Boolean).join('\n'),
      legacyFonts: Array.from(legacyFonts),
    };
  };

  const extractLegacyDocText = (buf: Buffer): string => {
    const utf16 = buf.toString('utf16le');
    const chunks = utf16.match(/[\u0B80-\u0BFFa-zA-Z0-9.,:;()[\]/\-_'&\s]{6,}/g) || [];
    const cleaned = chunks
      .map((c) => c.replace(/\s+/g, ' ').trim())
      .filter((c) => c.length >= 6 && /[a-zA-Z\u0B80-\u0BFF]/.test(c));
    return cleaned.join('\n').slice(0, 24000);
  };

  // Server-side Paper Photo & Document OCR (supports Image, PDF, and Word .docx/.doc/.rtf/.txt)
  const handlePaperOrDocOcr = async (
    _req: express.Request,
    res: express.Response,
    input: { rawBuf?: Buffer; cleanBase64?: string; mimeType: string; fileName: string }
  ) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        ok: false,
        error: 'GEMINI_API_KEY அமைக்கப்படவில்லை. Settings > Secrets-ல் API Key-ஐச் சரிபார்க்கவும்.',
      });
      return;
    }

    const rawBuf =
      input.rawBuf ?? (input.cleanBase64 ? Buffer.from(input.cleanBase64, 'base64') : Buffer.alloc(0));
    let mimeType = input.mimeType;
    const fileName = input.fileName || '';
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerName.endsWith('.docx'))
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (lowerName.endsWith('.doc')) mimeType = 'application/msword';
    else if (lowerName.endsWith('.txt')) mimeType = 'text/plain';
    else if (lowerName.endsWith('.rtf')) mimeType = 'application/rtf';
    else if (
      mimeType === 'application/zip' ||
      mimeType === 'application/octet-stream' ||
      !mimeType
    ) {
      if (isZipDocxBuffer(rawBuf)) {
        mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      }
    }

    const allowedImageMimes = new Set([
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
    ]);
    const isImage = allowedImageMimes.has(mimeType);
    const isPdf = mimeType === 'application/pdf';
    const isDocx =
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isLegacyDoc = mimeType === 'application/msword';
    const isPlainOrRtf =
      mimeType === 'text/plain' || mimeType === 'application/rtf' || mimeType === 'text/rtf';

    if (!isImage && !isPdf && !isDocx && !isLegacyDoc && !isPlainOrRtf) {
      res.status(400).json({
        ok: false,
        error: 'ஆதரிக்கப்படும் கோப்பு வடிவம் (JPG / PNG / PDF / Word .docx) மட்டுமே பயன்படுத்தவும்.',
      });
      return;
    }
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';

    const ocrInstructions =
      'Carefully read and transcribe ALL text and details present in this paper image, PDF, or Word document while preserving its EXACT wording, layout, tables, and structure.\n' +
      'Rules:\n' +
      '1. Detect primary language: "ta" if Tamil, "en" if English, or "mixed" if both Tamil and English appear prominently.\n' +
      '2. LEGACY TAMIL ENCODING RULE: If any text uses Bamini, MCL Mangai, MCL Vaidhegi, Vanavil, or legacy ASCII Tamil encoding (e.g. "mDg;g[eu;", "ifg;gw;Wjy;", "tz;zhug;ngl;il"), decode it accurately into proper Tamil Unicode!\n' +
      '3. "documentTitle": Main document title/header if present, else empty string.\n' +
      '4. "extractedText": Exact transcription preserving line breaks, paragraphs, numbers, and punctuation.\n' +
      '5. "tamilText": Exact Tamil Unicode text (if source is Tamil) OR accurate Tamil translation (if English/mixed).\n' +
      '6. "englishText": Exact English text (if source is English) OR accurate English translation (if Tamil/mixed).\n' +
      '7. "structuredBlocks": Break the entire document from top to bottom into ordered layout blocks preserving the original format & visual alignment:\n' +
      '   - blockType: one of "title", "heading", "paragraph", "list_item", "key_value", "table", "signature"\n' +
      '   - align: "left", "center", or "right" matching its alignment\n' +
      '   - Optional alignment flags (preserve when present): indentLevel (1 or 2 for indented From/To address blocks), firstLineIndent (true for first-line indented body paragraphs), justify (true for justified body paragraphs), bold (true), underline (true), tableNoBorder (true for borderless tables/columns), tableDisableZebra (true), noBorderBox (true for unboxed key:value rows), rightTamilText & rightEnglishText & rightAlign ("center"|"right") for side-by-side split footer rows (e.g. Date/Place/IFHRMS on left and இப்படிக்கு/signature on right).\n' +
      '   - For "key_value" (e.g. Name: ..., பொருள்: ..., அனுப்புநர்: ...): set keyTamil, valueTamil, keyEnglish, valueEnglish AND full line in tamilText/englishText.\n' +
      '   - For "table": set tableHeadersTamil, tableRowsTamil, tableHeadersEnglish, tableRowsEnglish with consistent column counts, plus a summary text in tamilText/englishText.\n' +
      '   - For "list_item": preserve the original bullet or number prefix (e.g. "1.", "•", "(a)") in tamilText and englishText.\n' +
      '   - For all blocks: provide BOTH clean Tamil (tamilText) and clean English (englishText) preserving line breaks.\n' +
      'Do not invent words not present in the source. If no readable text is found, return empty strings and empty structuredBlocks.';

    let tmpPdfPath: string | null = null;
    let uploadedFileName: string | undefined;

    try {
      res.setTimeout(240000);
      const parts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
        | ReturnType<typeof createPartFromUri>
      > = [];

      if (isImage) {
        const base64Data = input.cleanBase64 ?? rawBuf.toString('base64');
        parts.push({ inlineData: { mimeType, data: base64Data } });
        parts.push({ text: ocrInstructions });
      } else if (isPdf) {
        if (rawBuf.length > 10 * 1024 * 1024) {
          tmpPdfPath = path.join(
            os.tmpdir(),
            `sashtik_ocr_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`
          );
          await fs.promises.writeFile(tmpPdfPath, rawBuf);
          const uploaded = await ai.files.upload({
            file: tmpPdfPath,
            config: { mimeType: 'application/pdf' },
          });
          uploadedFileName = uploaded.name;
          let active = uploaded;
          const deadline = Date.now() + 90000;
          while (active.state === FileState.PROCESSING && Date.now() < deadline && uploadedFileName) {
            await new Promise((resolve) => setTimeout(resolve, 1200));
            active = await ai.files.get({ name: uploadedFileName });
          }
          if (!active.uri || active.state === FileState.FAILED) {
            throw new Error('PDF கோப்பைச் செயலாக்க முடியவில்லை.');
          }
          parts.push(createPartFromUri(active.uri, active.mimeType || 'application/pdf'));
          parts.push({ text: ocrInstructions });
        } else {
          const base64Data = input.cleanBase64 ?? rawBuf.toString('base64');
          parts.push({ inlineData: { mimeType: 'application/pdf', data: base64Data } });
          parts.push({ text: ocrInstructions });
        }
      } else {
        let extractedDocText = '';
        let fontNote = '';
        if (isDocx) {
          const parsedDocx = extractDocxStructuredOutline(rawBuf);
          extractedDocText = parsedDocx.text;
          if (parsedDocx.legacyFonts.length > 0) {
            fontNote = `\nDetected legacy Tamil fonts inside Word XML: ${parsedDocx.legacyFonts.join(', ')}. Decode all legacy-encoded Tamil strings into proper Tamil Unicode.\n`;
          }
        } else if (isLegacyDoc) {
          extractedDocText = extractLegacyDocText(rawBuf);
        } else {
          extractedDocText = rawBuf.toString('utf8');
        }

        if (!extractedDocText || extractedDocText.trim().length < 2) {
          res.status(200).json({
            ok: false,
            error:
              'Word (.docx) கோப்பிலிருந்து எழுத்துக்களைப் படிக்க முடியவில்லை. கோப்பு காலியாக உள்ளதா எனச் சரிபார்க்கவும்.',
          });
          return;
        }

        parts.push({
          text:
            `${ocrInstructions}${fontNote}\n` +
            `--- BEGIN WORD DOCUMENT (${fileName || 'document.docx'}) ---\n` +
            `${extractedDocText.slice(0, 45000)}\n` +
            `--- END WORD DOCUMENT ---`,
        });
      }

      const response = await generateWithFallback(
        ai,
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) => ({
          model,
          contents: { parts },
          config: {
            systemInstruction:
              'You are a high-accuracy bilingual Tamil and English document OCR and Word/PDF content extraction engine. Output valid JSON matching the schema strictly.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedLanguage: {
                  type: Type.STRING,
                  description: 'Detected language code: "ta", "en", or "mixed".',
                },
                documentTitle: {
                  type: Type.STRING,
                  description: 'Main title of the document if any.',
                },
                extractedText: {
                  type: Type.STRING,
                  description: 'Exact transcribed text from the document.',
                },
                tamilText: {
                  type: Type.STRING,
                  description: 'Exact Tamil text (if Tamil) or Tamil translation (if English).',
                },
                englishText: {
                  type: Type.STRING,
                  description: 'Exact English text (if English) or English translation (if Tamil).',
                },
                structuredBlocks: {
                  type: Type.ARRAY,
                  description: 'Ordered layout blocks preserving the visual format of the document.',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      blockType: { type: Type.STRING },
                      align: { type: Type.STRING },
                      tamilText: { type: Type.STRING },
                      englishText: { type: Type.STRING },
                      rightTamilText: { type: Type.STRING },
                      rightEnglishText: { type: Type.STRING },
                      rightAlign: { type: Type.STRING },
                      indentLevel: { type: Type.NUMBER },
                      firstLineIndent: { type: Type.BOOLEAN },
                      justify: { type: Type.BOOLEAN },
                      bold: { type: Type.BOOLEAN },
                      underline: { type: Type.BOOLEAN },
                      noBorderBox: { type: Type.BOOLEAN },
                      tableNoBorder: { type: Type.BOOLEAN },
                      tableDisableZebra: { type: Type.BOOLEAN },
                      keyTamil: { type: Type.STRING },
                      valueTamil: { type: Type.STRING },
                      keyEnglish: { type: Type.STRING },
                      valueEnglish: { type: Type.STRING },
                      tableHeadersTamil: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      tableRowsTamil: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                      },
                      tableHeadersEnglish: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      tableRowsEnglish: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                      },
                    },
                    required: ['blockType', 'align', 'tamilText', 'englishText'],
                  },
                },
              },
              required: [
                'detectedLanguage',
                'documentTitle',
                'extractedText',
                'tamilText',
                'englishText',
                'structuredBlocks',
              ],
            },
          },
        })
      );

      const jsonText = (response.text ?? '').trim();
      if (!jsonText) {
        res.status(200).json({
          ok: false,
          error: 'கோப்பில் தெளிவான எழுத்துக்கள் கண்டறியப்படவில்லை.',
        });
        return;
      }

      const parsed = JSON.parse(jsonText) as {
        detectedLanguage?: string;
        documentTitle?: string;
        extractedText?: string;
        tamilText?: string;
        englishText?: string;
        structuredBlocks?: Array<Record<string, unknown>>;
      };

      const extractedText = String(parsed.extractedText || '').trim();
      const tamilText = String(parsed.tamilText || '').trim();
      const englishText = String(parsed.englishText || '').trim();
      const documentTitle = String(parsed.documentTitle || '').trim();
      const detectedLanguage =
        parsed.detectedLanguage === 'en' || parsed.detectedLanguage === 'mixed'
          ? parsed.detectedLanguage
          : 'ta';

      const validTypes = new Set([
        'title',
        'heading',
        'paragraph',
        'list_item',
        'key_value',
        'table',
        'signature',
      ]);
      const validAlign = new Set(['left', 'center', 'right']);
      const structuredBlocks = Array.isArray(parsed.structuredBlocks)
        ? parsed.structuredBlocks.map((b) => ({
            blockType: validTypes.has(String(b.blockType || ''))
              ? String(b.blockType)
              : 'paragraph',
            align: validAlign.has(String(b.align || '')) ? String(b.align) : 'left',
            tamilText: String(b.tamilText || ''),
            englishText: String(b.englishText || ''),
            ...(typeof b.rightTamilText === 'string' && b.rightTamilText ? { rightTamilText: b.rightTamilText } : {}),
            ...(typeof b.rightEnglishText === 'string' && b.rightEnglishText ? { rightEnglishText: b.rightEnglishText } : {}),
            ...(validAlign.has(String(b.rightAlign || '')) ? { rightAlign: String(b.rightAlign) } : {}),
            ...(typeof b.indentLevel === 'number' && b.indentLevel > 0 ? { indentLevel: b.indentLevel } : {}),
            ...(b.firstLineIndent === true ? { firstLineIndent: true } : {}),
            ...(b.justify === true ? { justify: true } : {}),
            ...(typeof b.bold === 'boolean' ? { bold: b.bold } : {}),
            ...(b.underline === true ? { underline: true } : {}),
            ...(b.noBorderBox === true ? { noBorderBox: true } : {}),
            ...(b.tableNoBorder === true ? { tableNoBorder: true } : {}),
            ...(b.tableDisableZebra === true ? { tableDisableZebra: true } : {}),
            keyTamil: typeof b.keyTamil === 'string' ? b.keyTamil : '',
            valueTamil: typeof b.valueTamil === 'string' ? b.valueTamil : '',
            keyEnglish: typeof b.keyEnglish === 'string' ? b.keyEnglish : '',
            valueEnglish: typeof b.valueEnglish === 'string' ? b.valueEnglish : '',
            tableHeadersTamil: Array.isArray(b.tableHeadersTamil)
              ? b.tableHeadersTamil.map((x) => String(x ?? ''))
              : [],
            tableRowsTamil: Array.isArray(b.tableRowsTamil)
              ? b.tableRowsTamil.map((r) =>
                  Array.isArray(r) ? r.map((c) => String(c ?? '')) : []
                )
              : [],
            tableHeadersEnglish: Array.isArray(b.tableHeadersEnglish)
              ? b.tableHeadersEnglish.map((x) => String(x ?? ''))
              : [],
            tableRowsEnglish: Array.isArray(b.tableRowsEnglish)
              ? b.tableRowsEnglish.map((r) =>
                  Array.isArray(r) ? r.map((c) => String(c ?? '')) : []
                )
              : [],
          }))
        : [];

      if (!extractedText && !tamilText && !englishText && structuredBlocks.length === 0) {
        res.status(200).json({
          ok: false,
          error: 'ஆவணத்தில் எழுத்துக்கள் எதுவும் கண்டறியப்படவில்லை.',
        });
        return;
      }

      res.status(200).json({
        ok: true,
        detectedLanguage,
        documentTitle,
        extractedText: extractedText || (detectedLanguage === 'en' ? englishText : tamilText),
        tamilText,
        englishText,
        structuredBlocks,
      });
    } catch (err) {
      const { statusCode, error } = formatGeminiRouteError(err, 'ஆவணம் படிப்பதில் பிழை');
      res.status(statusCode).json({
        ok: false,
        error,
      });
    } finally {
      if (uploadedFileName) {
        ai.files.delete({ name: uploadedFileName }).catch(() => {});
      }
      if (tmpPdfPath) {
        fs.promises.unlink(tmpPdfPath).catch(() => {});
      }
    }
  };

  app.options('/api/ocr', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.post('/api/ocr', async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const body = (req.body || {}) as {
      fileBase64?: unknown;
      imageBase64?: unknown;
      mimeType?: unknown;
      fileName?: unknown;
    };

    const rawFile =
      typeof body.fileBase64 === 'string' && body.fileBase64.trim()
        ? body.fileBase64.trim()
        : typeof body.imageBase64 === 'string'
          ? body.imageBase64.trim()
          : '';

    if (!rawFile) {
      res.status(400).json({
        ok: false,
        error: 'படம் அல்லது ஆவணக் கோப்பு (.docx / PDF) அனுப்பப்படவில்லை.',
      });
      return;
    }

    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';
    let cleanBase64 = rawFile;
    const dataUrlMatch = rawFile.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      if (!body.mimeType || mimeType === 'application/octet-stream') {
        mimeType = dataUrlMatch[1].toLowerCase();
      }
      cleanBase64 = dataUrlMatch[2];
    }

    await handlePaperOrDocOcr(req, res, { cleanBase64, mimeType, fileName });
  });

  app.options('/api/ocr-raw', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-File-Name, X-Mime-Type');
    res.status(204).end();
  });

  app.post(
    '/api/ocr-raw',
    express.raw({ type: '*/*', limit: '28mb' }),
    async (req: express.Request, res: express.Response) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      const rawBuf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBuf || rawBuf.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'கோப்பு அனுப்பப்படவில்லை.',
        });
        return;
      }

      const fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'document.docx')).trim();
      const mimeType = String(req.headers['x-mime-type'] || req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      await handlePaperOrDocOcr(req, res, { rawBuf, mimeType, fileName });
    }
  );

  // Server-side Application Form Analyzer (supports Photo, PDF, and Word .docx/.doc/.rtf/.txt)
  const handleFormAnalyze = async (
    _req: express.Request,
    res: express.Response,
    input: { rawBuf?: Buffer; cleanBase64?: string; mimeType: string; fileName: string }
  ) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        ok: false,
        error: 'GEMINI_API_KEY அமைக்கப்படவில்லை. Settings > Secrets-ல் API Key-ஐச் சரிபார்க்கவும்.',
      });
      return;
    }

    const rawBuf =
      input.rawBuf ?? (input.cleanBase64 ? Buffer.from(input.cleanBase64, 'base64') : Buffer.alloc(0));
    let { mimeType } = input;
    const { fileName } = input;
    if (
      (mimeType === 'application/zip' ||
        mimeType === 'application/octet-stream' ||
        !mimeType ||
        fileName === 'form.pdf') &&
      isZipDocxBuffer(rawBuf)
    ) {
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }

    const imageMimes = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
    ]);
    const isImage = imageMimes.has(mimeType);
    const isPdf = mimeType === 'application/pdf';
    const isDocx =
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isLegacyDoc = mimeType === 'application/msword';
    const isPlainOrRtf =
      mimeType === 'text/plain' || mimeType === 'application/rtf' || mimeType === 'text/rtf';

    if (!isImage && !isPdf && !isDocx && !isLegacyDoc && !isPlainOrRtf) {
      res.status(400).json({
        ok: false,
        error:
          'ஆதரிக்கப்படும் கோப்பு வடிவம் (PDF, Word .docx/.doc, அல்லது JPG / PNG படம்) மட்டுமே பயன்படுத்தவும்.',
      });
      return;
    }

    const commonInstructions =
      'Analyze this application form / official letter / template (from Photo, PDF, or Word .docx document) and convert it into an interactive fillable form preserving its EXACT verbatim wording, layout, and numbering.\n' +
      'CRITICAL VERBATIM RULE: Copy EVERY title, heading, paragraph, table header, numbered item, and field label WORD-FOR-WORD exactly as written in the source document. Do NOT paraphrase, shorten, add extra words in parentheses, or alter terminology.\n' +
      'Rules:\n' +
      '1. Detect primary language: "ta", "en", or "mixed".\n' +
      '2. IMPORTANT FOR LEGACY TAMIL ENCODING: If any portion of the document uses Bamini / MCL Mangai / MCL Vaidhegi / TSCII / legacy ASCII-mapped Tamil text (e.g. "mDg;g[eu;", "ifg;gw;Wjy; kf$u;", "fhty; epiyak;"), decode it accurately character-for-character into proper Tamil Unicode without altering the wording!\n' +
      '3. "formTitleTamil" & "formTitleEnglish": Exact document title (use exact source title for its language; translate only the opposite language field if needed).\n' +
      '4. "fields": List EVERY fillable field, blank line, table answer cell, signature name/rank, or specific detail in top-to-bottom order.\n' +
      '   IMPORTANT DETAIL EXTRACTION RULE: If the uploaded document (especially Word .docx or filled PDF) ALREADY contains concrete filled-in details (e.g., applicant/sender name, rank, badge/PC/HC/SSI no., station/office address, receiver, subject, dates, leave days, IFHRMS/GPF/CPS/Request/Crime numbers, phone number, amounts, reason/body details, enclosures, signature), you MUST extract EVERY such detail as a field AND put its exact extracted value from the document into "defaultValue" (and still use {{key}} in templateBlocks)! Leave "defaultValue": "" ONLY when that slot is genuinely blank/dotted/empty in the document.\n' +
      '   - "key": short unique snake_case ASCII identifier.\n' +
      '   - "labelTamil": Exact Tamil field label from the document (or Tamil translation only if the source form is purely English).\n' +
      '   - "labelEnglish": Exact English field label from the document (or English translation only if the source form is purely Tamil).\n' +
      '   - "fieldType": "text" | "textarea" | "date" | "phone". Use "textarea" for address, body, details, or multi-line items.\n' +
      '   - "placeholder": Helpful short hint.\n' +
      '   - "defaultValue": Exact pre-filled value extracted from the uploaded document if present, else "".\n' +
      '   - "profileHint": One of "station", "crimeNo", "sections", "accusedName", "officerName", "officerRank", "place", "date", or "" if none matches.\n' +
      '5. "templateBlocks": Represent the ENTIRE document layout from top to bottom (across all pages if multi-page PDF/Word) as ordered blocks with VERBATIM original wording and EXACT alignment, inserting {{key}} placeholders where user values belong:\n' +
      '   - "blockType": "title" | "heading" | "paragraph" | "list_item" | "key_value" | "table" | "signature"\n' +
      '   - "align": "left" | "center" | "right"\n' +
      '   - Optional layout & alignment properties (set when matching source format): indentLevel (1 or 2 for indented From/To address blocks), firstLineIndent (true when body paragraph has first-line indent), justify (true for justified paragraphs), bold (true), underline (true), noBorderBox (true for unboxed key:value items), tableNoBorder (true for [TABLE START BORDERLESS] or two-column From/To grids), tableDisableZebra (true), and rightTamilText / rightEnglishText / rightAlign ("center"|"right") for side-by-side split footer blocks (e.g. Date/Place/IFHRMS on left, இப்படிக்கு/signature on right).\n' +
      '   - For "key_value": set keyTamil, valueTamil ("{{key}}"), keyEnglish, valueEnglish ("{{key}}"), AND tamilText ("label: {{key}}"), englishText ("label: {{key}}").\n' +
      '   - For "table": put {{key}} inside tableRowsTamil / tableRowsEnglish answer cells.\n' +
      '   - For "paragraph" / "signature": preserve exact verbatim wording and place {{key}} wherever variable/filled values or blanks appear.\n' +
      'Make sure EVERY key in "fields" appears in "templateBlocks" using {{key}} syntax so both extracted details and edits render cleanly.';

    let tmpFormPath: string | null = null;
    let uploadedFormName: string | undefined;

    try {
      res.setTimeout(240000);
      const contentParts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
        | ReturnType<typeof createPartFromUri>
      > = [];

      if (isImage || isPdf) {
        if (isPdf && rawBuf.length > 10 * 1024 * 1024) {
          tmpFormPath = path.join(
            os.tmpdir(),
            `sashtik_form_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`
          );
          await fs.promises.writeFile(tmpFormPath, rawBuf);
          const uploaded = await ai.files.upload({
            file: tmpFormPath,
            config: { mimeType: 'application/pdf' },
          });
          uploadedFormName = uploaded.name;
          let active = uploaded;
          const deadline = Date.now() + 90000;
          while (active.state === FileState.PROCESSING && Date.now() < deadline && uploadedFormName) {
            await new Promise((resolve) => setTimeout(resolve, 1200));
            active = await ai.files.get({ name: uploadedFormName });
          }
          if (!active.uri || active.state === FileState.FAILED) {
            throw new Error('PDF கோப்பைச் செயலாக்க முடியவில்லை.');
          }
          contentParts.push(createPartFromUri(active.uri, active.mimeType || 'application/pdf'));
          contentParts.push({ text: commonInstructions });
        } else {
          const base64Data = input.cleanBase64 ?? rawBuf.toString('base64');
          contentParts.push({
            inlineData: {
              mimeType,
              data: base64Data,
            },
          });
          contentParts.push({ text: commonInstructions });
        }
      } else {
        let extractedDocText = '';
        let fontNote = '';

        if (isDocx) {
          const parsedDocx = extractDocxStructuredOutline(rawBuf);
          extractedDocText = parsedDocx.text;
          if (parsedDocx.legacyFonts.length > 0) {
            fontNote = `\nDetected legacy Tamil fonts inside Word XML: ${parsedDocx.legacyFonts.join(', ')}. Decode any legacy-encoded Tamil strings into proper Tamil Unicode.\n`;
          }
        } else if (isLegacyDoc) {
          extractedDocText = extractLegacyDocText(rawBuf);
        } else {
          extractedDocText = rawBuf.toString('utf8');
        }

        if (!extractedDocText || extractedDocText.trim().length < 10) {
          res.status(200).json({
            ok: false,
            error:
              'Word கோப்பிலிருந்து எழுத்துக்களைப் படிக்க முடியவில்லை. தயவுசெய்து .docx, PDF அல்லது புகைப்படமாகப் பதிவேற்றவும்.',
          });
          return;
        }

        contentParts.push({
          text:
            `${commonInstructions}${fontNote}\n` +
            `--- BEGIN WORD DOCUMENT STRUCTURE (${fileName || 'form.docx'}) ---\n` +
            `${extractedDocText.slice(0, 45000)}\n` +
            `--- END WORD DOCUMENT STRUCTURE ---`,
        });
      }

      const response = await generateWithFallback(
        ai,
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) => ({
          model,
          contents: {
            parts: contentParts,
          },
          config: {
            systemInstruction:
              'You are a bilingual Tamil and English application form digitizer. Convert photographed paper forms, PDFs, and Word documents into fillable fields and layout-preserving template blocks. Output strict JSON matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedLanguage: { type: Type.STRING },
                formTitleTamil: { type: Type.STRING },
                formTitleEnglish: { type: Type.STRING },
                fields: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      key: { type: Type.STRING },
                      labelTamil: { type: Type.STRING },
                      labelEnglish: { type: Type.STRING },
                      fieldType: { type: Type.STRING },
                      placeholder: { type: Type.STRING },
                      defaultValue: { type: Type.STRING },
                      profileHint: { type: Type.STRING },
                    },
                    required: ['key', 'labelTamil', 'labelEnglish', 'fieldType'],
                  },
                },
                templateBlocks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      blockType: { type: Type.STRING },
                      align: { type: Type.STRING },
                      tamilText: { type: Type.STRING },
                      englishText: { type: Type.STRING },
                      rightTamilText: { type: Type.STRING },
                      rightEnglishText: { type: Type.STRING },
                      rightAlign: { type: Type.STRING },
                      indentLevel: { type: Type.NUMBER },
                      firstLineIndent: { type: Type.BOOLEAN },
                      justify: { type: Type.BOOLEAN },
                      bold: { type: Type.BOOLEAN },
                      underline: { type: Type.BOOLEAN },
                      noBorderBox: { type: Type.BOOLEAN },
                      tableNoBorder: { type: Type.BOOLEAN },
                      tableDisableZebra: { type: Type.BOOLEAN },
                      keyTamil: { type: Type.STRING },
                      valueTamil: { type: Type.STRING },
                      keyEnglish: { type: Type.STRING },
                      valueEnglish: { type: Type.STRING },
                      tableHeadersTamil: { type: Type.ARRAY, items: { type: Type.STRING } },
                      tableRowsTamil: {
                        type: Type.ARRAY,
                        items: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      tableHeadersEnglish: { type: Type.ARRAY, items: { type: Type.STRING } },
                      tableRowsEnglish: {
                        type: Type.ARRAY,
                        items: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                    },
                    required: ['blockType', 'align', 'tamilText', 'englishText'],
                  },
                },
              },
              required: [
                'detectedLanguage',
                'formTitleTamil',
                'formTitleEnglish',
                'fields',
                'templateBlocks',
              ],
            },
          },
        })
      );

      const jsonText = (response.text ?? '').trim();
      if (!jsonText) {
        res.status(200).json({
          ok: false,
          error: 'படிவத்தில் உள்ள கட்டங்கள் தெளிவாகத் தெரியவில்லை. வெளிச்சமான படம் எடுக்கவும்.',
        });
        return;
      }

      const parsed = JSON.parse(jsonText) as {
        detectedLanguage?: string;
        formTitleTamil?: string;
        formTitleEnglish?: string;
        fields?: Array<Record<string, unknown>>;
        templateBlocks?: Array<Record<string, unknown>>;
      };

      const validFieldTypes = new Set(['text', 'textarea', 'date', 'phone']);
      const fields = Array.isArray(parsed.fields)
        ? parsed.fields
            .map((f, idx) => ({
              key:
                String(f.key || `field_${idx + 1}`)
                  .replace(/[^a-zA-Z0-9_]/g, '_')
                  .replace(/^_+|_+$/g, '') || `field_${idx + 1}`,
              labelTamil: String(f.labelTamil || f.labelEnglish || `விவரம் ${idx + 1}`).trim(),
              labelEnglish: String(f.labelEnglish || f.labelTamil || `Field ${idx + 1}`).trim(),
              fieldType: validFieldTypes.has(String(f.fieldType || ''))
                ? String(f.fieldType)
                : 'text',
              placeholder: String(f.placeholder || '').trim(),
              defaultValue: String(f.defaultValue || '').trim(),
              profileHint: String(f.profileHint || '').trim(),
            }))
            .filter((f) => f.labelTamil || f.labelEnglish)
        : [];

      const validBlockTypes = new Set([
        'title',
        'heading',
        'paragraph',
        'list_item',
        'key_value',
        'table',
        'signature',
      ]);
      const validAlign = new Set(['left', 'center', 'right']);
      const templateBlocks = Array.isArray(parsed.templateBlocks)
        ? parsed.templateBlocks.map((b) => ({
            blockType: validBlockTypes.has(String(b.blockType || ''))
              ? String(b.blockType)
              : 'paragraph',
            align: validAlign.has(String(b.align || '')) ? String(b.align) : 'left',
            tamilText: String(b.tamilText || ''),
            englishText: String(b.englishText || ''),
            ...(typeof b.rightTamilText === 'string' && b.rightTamilText ? { rightTamilText: b.rightTamilText } : {}),
            ...(typeof b.rightEnglishText === 'string' && b.rightEnglishText ? { rightEnglishText: b.rightEnglishText } : {}),
            ...(validAlign.has(String(b.rightAlign || '')) ? { rightAlign: String(b.rightAlign) } : {}),
            ...(typeof b.indentLevel === 'number' && b.indentLevel > 0 ? { indentLevel: b.indentLevel } : {}),
            ...(b.firstLineIndent === true ? { firstLineIndent: true } : {}),
            ...(b.justify === true ? { justify: true } : {}),
            ...(typeof b.bold === 'boolean' ? { bold: b.bold } : {}),
            ...(b.underline === true ? { underline: true } : {}),
            ...(b.noBorderBox === true ? { noBorderBox: true } : {}),
            ...(b.tableNoBorder === true ? { tableNoBorder: true } : {}),
            ...(b.tableDisableZebra === true ? { tableDisableZebra: true } : {}),
            keyTamil: typeof b.keyTamil === 'string' ? b.keyTamil : '',
            valueTamil: typeof b.valueTamil === 'string' ? b.valueTamil : '',
            keyEnglish: typeof b.keyEnglish === 'string' ? b.keyEnglish : '',
            valueEnglish: typeof b.valueEnglish === 'string' ? b.valueEnglish : '',
            tableHeadersTamil: Array.isArray(b.tableHeadersTamil)
              ? b.tableHeadersTamil.map((x) => String(x ?? ''))
              : [],
            tableRowsTamil: Array.isArray(b.tableRowsTamil)
              ? b.tableRowsTamil.map((r) =>
                  Array.isArray(r) ? r.map((c) => String(c ?? '')) : []
                )
              : [],
            tableHeadersEnglish: Array.isArray(b.tableHeadersEnglish)
              ? b.tableHeadersEnglish.map((x) => String(x ?? ''))
              : [],
            tableRowsEnglish: Array.isArray(b.tableRowsEnglish)
              ? b.tableRowsEnglish.map((r) =>
                  Array.isArray(r) ? r.map((c) => String(c ?? '')) : []
                )
              : [],
          }))
        : [];

      if (fields.length === 0 && templateBlocks.length === 0) {
        res.status(200).json({
          ok: false,
          error: 'படிவத்தின் எழுத்துக்கள் எதுவும் கண்டறியப்படவில்லை. மீண்டும் முயற்சிக்கவும்.',
        });
        return;
      }

      res.status(200).json({
        ok: true,
        detectedLanguage:
          parsed.detectedLanguage === 'en' || parsed.detectedLanguage === 'mixed'
            ? parsed.detectedLanguage
            : 'ta',
        formTitleTamil: String(parsed.formTitleTamil || 'விண்ணப்பப் படிவம்').trim(),
        formTitleEnglish: String(parsed.formTitleEnglish || 'Application Form').trim(),
        fields,
        templateBlocks,
      });
    } catch (err) {
      const { statusCode, error } = formatGeminiRouteError(err, 'படிவம் படிப்பதில் பிழை');
      res.status(statusCode).json({
        ok: false,
        error,
      });
    } finally {
      if (uploadedFormName) {
        ai.files.delete({ name: uploadedFormName }).catch(() => {});
      }
      if (tmpFormPath) {
        fs.promises.unlink(tmpFormPath).catch(() => {});
      }
    }
  };

  app.options('/api/form-analyze', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.post('/api/form-analyze', async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const body = (req.body || {}) as {
      fileBase64?: unknown;
      imageBase64?: unknown;
      mimeType?: unknown;
      fileName?: unknown;
    };

    const rawFile =
      typeof body.fileBase64 === 'string' && body.fileBase64.trim()
        ? body.fileBase64.trim()
        : typeof body.imageBase64 === 'string'
          ? body.imageBase64.trim()
          : '';

    if (!rawFile) {
      res.status(400).json({
        ok: false,
        error: 'படிவக் கோப்பு (PDF / Word / புகைப்படம்) அனுப்பப்படவில்லை.',
      });
      return;
    }

    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const lowerName = fileName.toLowerCase();
    let mimeType =
      typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';
    let cleanBase64 = rawFile;
    const dataUrlMatch = rawFile.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      if (!body.mimeType || mimeType === 'application/octet-stream') {
        mimeType = dataUrlMatch[1].toLowerCase();
      }
      cleanBase64 = dataUrlMatch[2];
    }
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
    if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerName.endsWith('.docx'))
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (lowerName.endsWith('.doc')) mimeType = 'application/msword';
    else if (lowerName.endsWith('.txt')) mimeType = 'text/plain';
    else if (lowerName.endsWith('.rtf')) mimeType = 'application/rtf';

    await handleFormAnalyze(req, res, { cleanBase64, mimeType, fileName });
  });

  app.options('/api/form-analyze-raw', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-File-Name, X-Mime-Type');
    res.status(204).end();
  });

  app.post(
    '/api/form-analyze-raw',
    express.raw({ type: '*/*', limit: '28mb' }),
    async (req: express.Request, res: express.Response) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      const rawBuf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBuf || rawBuf.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'படிவக் கோப்பு (PDF / Word / புகைப்படம்) அனுப்பப்படவில்லை.',
        });
        return;
      }

      const fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'form.pdf')).trim();
      const lowerName = fileName.toLowerCase();
      let mimeType = String(req.headers['x-mime-type'] || req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
      if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
      else if (lowerName.endsWith('.docx'))
        mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      else if (lowerName.endsWith('.doc')) mimeType = 'application/msword';
      else if (lowerName.endsWith('.txt')) mimeType = 'text/plain';
      else if (lowerName.endsWith('.rtf')) mimeType = 'application/rtf';

      await handleFormAnalyze(req, res, { rawBuf, mimeType, fileName });
    }
  );

  // Clean up any abandoned chunk upload files older than 30 minutes
  const cleanupStaleChunkFiles = async () => {
    try {
      const tmpDir = os.tmpdir();
      const entries = await fs.promises.readdir(tmpDir);
      const cutoff = Date.now() - 30 * 60 * 1000;
      await Promise.all(
        entries
          .filter((name) => name.startsWith('sashtik_chunk_') || name.startsWith('sashtik_media_'))
          .map(async (name) => {
            const p = path.join(tmpDir, name);
            try {
              const st = await fs.promises.stat(p);
              if (st.mtimeMs < cutoff) {
                await fs.promises.unlink(p).catch(() => {});
              }
            } catch {
              // ignore
            }
          })
      );
    } catch {
      // ignore
    }
  };

  const normalizeGeminiMediaMime = (rawMime: string, isAudioHint: boolean): string => {
    const m = rawMime.split(';')[0].trim().toLowerCase();
    const aliasMap: Record<string, string> = {
      'audio/x-m4a': 'audio/mp4',
      'audio/m4a': 'audio/mp4',
      'audio/mp4a-latm': 'audio/mp4',
      'audio/x-wav': 'audio/wav',
      'audio/wave': 'audio/wav',
      'audio/vnd.wave': 'audio/wav',
      'audio/x-mpeg': 'audio/mpeg',
      'audio/mp3': 'audio/mpeg',
      'audio/mpeg3': 'audio/mpeg',
      'audio/x-aac': 'audio/aac',
      'audio/opus': 'audio/ogg',
      'audio/vorbis': 'audio/ogg',
      'audio/x-ogg': 'audio/ogg',
      'application/ogg': 'audio/ogg',
      'audio/amr-wb': 'audio/amr',
      'audio/x-flac': 'audio/flac',
      'audio/3gpp': 'audio/3gpp',
      'video/m4v': 'video/mp4',
      'video/x-m4v': 'video/mp4',
      'video/x-mp4': 'video/mp4',
      'application/mp4': isAudioHint ? 'audio/mp4' : 'video/mp4',
    };
    if (aliasMap[m]) return aliasMap[m];
    return m;
  };

  const sniffMediaMagic = (headBuf?: Buffer): { mime?: string; ext?: string } => {
    if (!headBuf || headBuf.length < 12) return {};
    const h4 = headBuf.subarray(0, 4).toString('ascii');
    if (h4 === 'RIFF' && headBuf.subarray(8, 12).toString('ascii') === 'WAVE') {
      return { mime: 'audio/wav', ext: '.wav' };
    }
    if (h4 === 'OggS') {
      return { mime: 'audio/ogg', ext: '.ogg' };
    }
    if (h4 === 'fLaC') {
      return { mime: 'audio/flac', ext: '.flac' };
    }
    if (headBuf.subarray(0, 5).toString('ascii') === '#!AMR') {
      return { mime: 'audio/amr', ext: '.amr' };
    }
    if (headBuf.subarray(0, 3).toString('ascii') === 'ID3' || (headBuf[0] === 0xff && (headBuf[1] & 0xe0) === 0xe0)) {
      return { mime: 'audio/mpeg', ext: '.mp3' };
    }
    if (headBuf[0] === 0x1a && headBuf[1] === 0x45 && headBuf[2] === 0xdf && headBuf[3] === 0xa3) {
      return { mime: 'video/webm', ext: '.webm' };
    }
    if (headBuf.subarray(4, 8).toString('ascii') === 'ftyp') {
      const brand = headBuf.subarray(8, 12).toString('ascii').toLowerCase();
      if (brand.startsWith('m4a') || brand.startsWith('m4b')) {
        return { mime: 'audio/mp4', ext: '.m4a' };
      }
      if (brand.startsWith('3gp')) {
        return { mime: 'video/3gpp', ext: '.3gp' };
      }
      if (brand.startsWith('qt')) {
        return { mime: 'video/quicktime', ext: '.mov' };
      }
      return { mime: 'video/mp4', ext: '.mp4' };
    }
    return {};
  };

  const resolveMediaMimeAndExt = (
    rawHeaderMime: string,
    rawFileName: string,
    headBuf?: Buffer,
    mediaHint?: 'audio' | 'video'
  ): { mimeType: string; isAudio: boolean; safeExt: string } => {
    const extFromName = path.extname(rawFileName).toLowerCase();
    const cleanHeader = rawHeaderMime.split(';')[0].trim().toLowerCase();
    const audioExtSet = new Set([
      '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.amr', '.wma', '.caf',
    ]);
    const isAudioHint =
      mediaHint === 'audio' ||
      cleanHeader.startsWith('audio/') ||
      audioExtSet.has(extFromName);

    const mimeByExt: Record<string, string> = {
      '.mp4': isAudioHint ? 'audio/mp4' : 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': isAudioHint ? 'audio/webm' : 'video/webm',
      '.mkv': 'video/x-matroska',
      '.3gp': isAudioHint ? 'audio/3gpp' : 'video/3gpp',
      '.3gpp': isAudioHint ? 'audio/3gpp' : 'video/3gpp',
      '.avi': 'video/x-msvideo',
      '.m4v': 'video/mp4',
      '.ts': 'video/mp2t',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.m4a': 'audio/mp4',
      '.aac': 'audio/aac',
      '.ogg': 'audio/ogg',
      '.oga': 'audio/ogg',
      '.opus': 'audio/ogg',
      '.flac': 'audio/flac',
      '.amr': 'audio/amr',
      '.wma': 'audio/x-ms-wma',
      '.caf': 'audio/mp4',
    };

    const sniffed = sniffMediaMagic(headBuf);
    let candidate =
      cleanHeader.startsWith('video/') || cleanHeader.startsWith('audio/')
        ? cleanHeader
        : mimeByExt[extFromName] || sniffed.mime || (mediaHint === 'audio' ? 'audio/mp4' : 'video/mp4');

    if (
      mediaHint === 'audio' &&
      candidate === 'video/mp4' &&
      (extFromName === '.m4a' || sniffed.ext === '.m4a' || !extFromName)
    ) {
      candidate = 'audio/mp4';
    }

    const mimeType = normalizeGeminiMediaMime(candidate, isAudioHint);
    const isAudio = mimeType.startsWith('audio/') || (mediaHint === 'audio' && !mimeType.startsWith('video/'));
    const safeExt = extFromName || sniffed.ext || (isAudio ? '.mp3' : '.mp4');
    return { mimeType, isAudio, safeExt };
  };

  const safeParseGeminiJson = <T,>(rawText: string): T => {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      }
      throw new Error('JSON parse failed');
    }
  };

  const processMediaFileWithGemini = async (
    tmpPath: string,
    mimeType: string,
    isAudio: boolean,
    targetLang: 'auto' | 'ta' | 'en',
    res: express.Response
  ) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        ok: false,
        error: 'GEMINI_API_KEY அமைக்கப்படவில்லை. Settings > Secrets-ல் API Key-ஐச் சரிபார்க்கவும்.',
      });
      await fs.promises.unlink(tmpPath).catch(() => {});
      return;
    }

    let uploadedName: string | undefined;

    try {
      const stat = await fs.promises.stat(tmpPath);
      const useInlineMedia = stat.size > 0 && stat.size <= 8 * 1024 * 1024;
      let mediaPart:
        | { inlineData: { mimeType: string; data: string } }
        | ReturnType<typeof createPartFromUri>;

      if (useInlineMedia) {
        const mediaBuf = await fs.promises.readFile(tmpPath);
        mediaPart = {
          inlineData: {
            mimeType,
            data: mediaBuf.toString('base64'),
          },
        };
      } else {
        const uploaded = await ai.files.upload({
          file: tmpPath,
          config: { mimeType },
        });
        uploadedName = uploaded.name;

        let activeFile = uploaded;
        const deadline = Date.now() + 120000;
        while (activeFile.state === FileState.PROCESSING && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (!uploadedName) break;
          activeFile = await ai.files.get({ name: uploadedName });
        }

        if (activeFile.state === FileState.FAILED) {
          res.status(500).json({
            ok: false,
            error: isAudio
              ? 'ஆடியோ கோப்பைச் செயலாக்க முடியவில்லை. MP3 / WAV / M4A வடிவத்தில் மீண்டும் முயற்சிக்கவும்.'
              : 'வீடியோ கோப்பைச் செயலாக்க முடியவில்லை. MP4 வடிவத்தில் மீண்டும் முயற்சிக்கவும்.',
          });
          return;
        }

        if (!activeFile.uri) {
          res.status(500).json({
            ok: false,
            error: 'கோப்பு பதிவேற்ற இணைப்பு கிடைக்கவில்லை.',
          });
          return;
        }

        mediaPart = createPartFromUri(activeFile.uri, activeFile.mimeType || mimeType);
      }

      const targetInstruction =
        targetLang === 'ta'
          ? 'Target mode = "ta": Output clean, natural Tamil Unicode in "translatedOnlyText". Always fill BOTH "tamilSentence" and "englishSentence" for every segment.'
          : targetLang === 'en'
            ? 'Target mode = "en": Output clean, natural English in "translatedOnlyText". Always fill BOTH "tamilSentence" and "englishSentence" for every segment.'
            : isAudio
              ? 'Target mode = "auto" (Audio Speech-to-Text): In "translatedOnlyText", put the exact verbatim spoken words in the original spoken language (Tamil Unicode if spoken in Tamil, English if spoken in English; if another language, Tamil Unicode). Also ALWAYS fill BOTH "tamilSentence" (Tamil verbatim or Tamil translation) and "englishSentence" (English verbatim or English translation) for every segment.'
              : 'Target mode = "auto" (Video Speech & Text): Listen to speech and read on-screen text. Always fill BOTH "tamilSentence" (Tamil Unicode version) and "englishSentence" (English version) for every segment. If primary language is Tamil, put English in "translatedOnlyText"; otherwise put Tamil Unicode in "translatedOnlyText".';

      const promptText = isAudio
        ? 'Listen carefully to ALL spoken words, sentences, and dialogue in this audio recording from start to finish.\n' +
          'CRITICAL GOAL: Accurately transcribe EVERY spoken sentence verbatim in exact chronological order, and ALWAYS provide BOTH Tamil Unicode ("tamilSentence") and English ("englishSentence") — NO summaries, NO commentary, NO skipped words.\n' +
          `${targetInstruction}\n` +
          'Rules:\n' +
          '1. "sourceLanguage": Detect primary spoken language ("ta", "en", "mixed", or "other").\n' +
          '2. "videoTitle": Short topic/title of this audio if clear (else empty string).\n' +
          '3. "segments": Chronological array of every spoken sentence or phrase:\n' +
          '   - "timestamp": Time span like "00:00 - 00:05".\n' +
          '   - "segmentType": "speech".\n' +
          '   - "speaker": Short label if multiple speakers (e.g. "Speaker 1"), else "".\n' +
          '   - "tamilSentence": Exact verbatim Tamil Unicode transcription (if spoken in Tamil/mixed) or accurate Tamil Unicode translation (if spoken in English/other). NEVER leave blank when speech exists.\n' +
          '   - "englishSentence": Exact verbatim English transcription (if spoken in English/mixed) or accurate English translation (if spoken in Tamil/other). NEVER leave blank when speech exists.\n' +
          '   - "translatedOnlyText": Primary output text according to target mode.\n' +
          '4. Preserve every spoken word faithfully in exact order.'
        : 'Listen carefully to ALL spoken dialogue/narration and read ALL important on-screen headings/captions in this video from start to finish.\n' +
          'CRITICAL GOAL: Transcribe and translate EVERY spoken sentence and visible text in EXACT chronological order — NO summaries, NO commentary, NO skipped words.\n' +
          `${targetInstruction}\n` +
          'Rules:\n' +
          '1. "sourceLanguage": Detect primary video language ("ta", "en", "mixed", or "other").\n' +
          '2. "videoTitle": Short title/topic from the video if clear (else empty string).\n' +
          '3. "segments": Chronological array of every spoken sentence or on-screen text block:\n' +
          '   - "timestamp": Time span like "00:00 - 00:05".\n' +
          '   - "segmentType": "speech", "heading", or "caption".\n' +
          '   - "speaker": Short label if multiple speakers (e.g. "Speaker 1"), else "".\n' +
          '   - "tamilSentence": Full accurate Tamil Unicode version of this sentence. NEVER leave blank.\n' +
          '   - "englishSentence": Full accurate English version of this sentence. NEVER leave blank.\n' +
          '   - "translatedOnlyText": Primary output text according to target mode.\n' +
          '4. Do not skip sentences or condense dialogue into a summary. Preserve every sentence faithfully.';

      const response = await generateWithFallback(
        ai,
        ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
        (model) => ({
          model,
          contents: {
            parts: [
              mediaPart,
              {
                text: promptText,
              },
            ],
          },
          config: {
            systemInstruction:
              'You are a precise bilingual Tamil and English audio/video transcriber and translator. Convert every spoken and on-screen sentence into accurate words in the exact chronological order without adding summaries or commentary. Always fill both tamilSentence and englishSentence. Output strict JSON matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sourceLanguage: { type: Type.STRING },
                videoTitle: { type: Type.STRING },
                segments: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      timestamp: { type: Type.STRING },
                      segmentType: { type: Type.STRING },
                      speaker: { type: Type.STRING },
                      tamilSentence: { type: Type.STRING },
                      englishSentence: { type: Type.STRING },
                      translatedOnlyText: { type: Type.STRING },
                    },
                    required: [
                      'timestamp',
                      'segmentType',
                      'tamilSentence',
                      'englishSentence',
                      'translatedOnlyText',
                    ],
                  },
                },
              },
              required: ['sourceLanguage', 'videoTitle', 'segments'],
            },
          },
        })
      );

      const jsonText = (response.text ?? '').trim();
      if (!jsonText) {
        res.status(200).json({
          ok: false,
          error: isAudio
            ? 'ஆடியோவில் தெளிவான பேச்சு எதுவும் கண்டறியப்படவில்லை.'
            : 'வீடியோவில் தெளிவான பேச்சு அல்லது எழுத்துக்கள் கண்டறியப்படவில்லை.',
        });
        return;
      }

      const parsed = safeParseGeminiJson<{
        sourceLanguage?: string;
        videoTitle?: string;
        segments?: Array<{
          timestamp?: string;
          segmentType?: string;
          speaker?: string;
          tamilSentence?: string;
          englishSentence?: string;
          translatedOnlyText?: string;
        }>;
      }>(jsonText);

      const srcLang =
        parsed.sourceLanguage === 'en' ||
        parsed.sourceLanguage === 'ta' ||
        parsed.sourceLanguage === 'mixed' ||
        parsed.sourceLanguage === 'other'
          ? parsed.sourceLanguage
          : 'other';

      const segments = Array.isArray(parsed.segments)
        ? parsed.segments
            .map((s) => {
              const rawTamil = String(s.tamilSentence || '').trim();
              const rawEnglish = String(s.englishSentence || '').trim();
              const rawTranslated = String(s.translatedOnlyText || '').trim();
              const tamilSentence = rawTamil || rawTranslated || rawEnglish;
              const englishSentence = rawEnglish || rawTranslated || rawTamil;
              const fallbackTranslated =
                targetLang === 'en'
                  ? englishSentence
                  : targetLang === 'ta'
                    ? tamilSentence
                    : isAudio
                      ? srcLang === 'en'
                        ? englishSentence
                        : tamilSentence
                      : srcLang === 'ta'
                        ? englishSentence
                        : tamilSentence;
              const translatedOnlyText = rawTranslated || fallbackTranslated;
              const segmentType =
                s.segmentType === 'heading' || s.segmentType === 'caption'
                  ? s.segmentType
                  : 'speech';
              return {
                timestamp: String(s.timestamp || '').trim(),
                segmentType,
                speaker: String(s.speaker || '').trim(),
                tamilSentence,
                englishSentence,
                translatedOnlyText,
              };
            })
            .filter((s) => s.tamilSentence || s.englishSentence || s.translatedOnlyText)
        : [];

      if (segments.length === 0) {
        res.status(200).json({
          ok: false,
          error: isAudio
            ? 'ஆடியோவில் மாற்றக்கூடிய வார்த்தைகள் எதுவும் கிடைக்கவில்லை.'
            : 'வீடியோவில் மொழிபெயர்க்கக் கூடிய வாக்கியங்கள் எதுவும் கிடைக்கவில்லை.',
        });
        return;
      }

      res.status(200).json({
        ok: true,
        mediaKind: isAudio ? 'audio' : 'video',
        sourceLanguage: srcLang,
        targetLanguage: targetLang,
        videoTitle: String(parsed.videoTitle || '').trim(),
        segments,
      });
    } catch (err) {
      const { statusCode, error } = formatGeminiRouteError(
        err,
        isAudio ? 'ஆடியோ மாற்றத்தில் பிழை' : 'வீடியோ மொழிபெயர்ப்பில் பிழை'
      );
      res.status(statusCode).json({
        ok: false,
        error,
      });
    } finally {
      if (uploadedName) {
        ai.files.delete({ name: uploadedName }).catch(() => {});
      }
      fs.promises.unlink(tmpPath).catch(() => {});
    }
  };

  // Server-side Video & Audio Transcription / Translation (single upload + chunked upload up to 150MB)
  app.options('/api/video-translate', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-Target-Lang, X-File-Name, X-Media-Kind'
    );
    res.status(204).end();
  });

  app.post(
    '/api/video-translate',
    express.raw({
      type: '*/*',
      limit: '30mb',
    }),
    async (req: express.Request, res: express.Response) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setTimeout(300000);

      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBuffer || rawBuffer.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'வீடியோ அல்லது ஆடியோ கோப்பு அனுப்பப்படவில்லை.',
        });
        return;
      }

      const rawHeaderMime = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || 'media'));
      const rawMediaHint = String(req.headers['x-media-kind'] || '').toLowerCase();
      const mediaHint =
        rawMediaHint === 'audio' || rawMediaHint === 'video' ? rawMediaHint : undefined;
      const { mimeType, isAudio, safeExt } = resolveMediaMimeAndExt(
        rawHeaderMime,
        rawFileName,
        rawBuffer.subarray(0, 16),
        mediaHint
      );
      const targetLangRaw = String(req.headers['x-target-lang'] || 'auto').toLowerCase();
      const targetLang: 'auto' | 'ta' | 'en' =
        targetLangRaw === 'ta' || targetLangRaw === 'en' ? targetLangRaw : 'auto';

      const tmpPath = path.join(
        os.tmpdir(),
        `sashtik_media_${Date.now()}_${Math.random().toString(36).slice(2)}${safeExt}`
      );
      try {
        await fs.promises.writeFile(tmpPath, rawBuffer);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Write failed';
        res.status(500).json({ ok: false, error: `தற்காலிகக் கோப்புப் பிழை: ${msg}` });
        return;
      }

      await processMediaFileWithGemini(tmpPath, mimeType, isAudio, targetLang, res);
    }
  );

  app.options('/api/video-translate/chunk', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-Upload-Id, X-Chunk-Index, X-Total-Chunks'
    );
    res.status(204).end();
  });

  app.post(
    '/api/video-translate/chunk',
    express.raw({
      type: '*/*',
      limit: '20mb',
    }),
    async (req: express.Request, res: express.Response) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      void cleanupStaleChunkFiles();

      const uploadId = String(req.headers['x-upload-id'] || '').trim();
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const totalChunks = Number(req.headers['x-total-chunks']);

      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId)) {
        res.status(400).json({ ok: false, error: 'தவறான பதிவேற்ற அடையாள எண் (uploadId).' });
        return;
      }
      if (
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        chunkIndex < 0 ||
        totalChunks < 1 ||
        totalChunks > 1000 ||
        chunkIndex >= totalChunks
      ) {
        res.status(400).json({ ok: false, error: 'தவறான கோப்புப் பகுதி எண்.' });
        return;
      }

      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBuffer || rawBuffer.length === 0) {
        res.status(400).json({ ok: false, error: 'கோப்புப் பகுதி காலியாக உள்ளது.' });
        return;
      }

      const partPath = path.join(os.tmpdir(), `sashtik_chunk_${uploadId}_${chunkIndex}.part`);
      try {
        await fs.promises.writeFile(partPath, rawBuffer);
        res.status(200).json({ ok: true, chunkIndex, bytes: rawBuffer.length });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Chunk write error';
        res.status(500).json({ ok: false, error: `பகுதி சேமிப்புப் பிழை: ${msg}` });
      }
    }
  );

  app.options('/api/video-translate/complete', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.post('/api/video-translate/complete', async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setTimeout(300000);

    const body = (req.body || {}) as {
      uploadId?: unknown;
      totalChunks?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
      targetLang?: unknown;
      mediaKind?: unknown;
    };

    const uploadId = typeof body.uploadId === 'string' ? body.uploadId.trim() : '';
    const totalChunks = Number(body.totalChunks);
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId)) {
      res.status(400).json({ ok: false, error: 'தவறான பதிவேற்ற அடையாள எண்.' });
      return;
    }
    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 1000) {
      res.status(400).json({ ok: false, error: 'தவறான மொத்த பகுதி எண்ணிக்கை.' });
      return;
    }

    const rawFileName =
      typeof body.fileName === 'string' && body.fileName.trim() ? body.fileName.trim() : 'media';
    const rawHeaderMime =
      typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : '';
    const mediaHint =
      body.mediaKind === 'audio' || body.mediaKind === 'video' ? body.mediaKind : undefined;
    const targetLangRaw =
      typeof body.targetLang === 'string' ? body.targetLang.toLowerCase() : 'auto';
    const targetLang: 'auto' | 'ta' | 'en' =
      targetLangRaw === 'ta' || targetLangRaw === 'en' ? targetLangRaw : 'auto';

    const cleanupParts = async () => {
      for (let i = 0; i < totalChunks; i++) {
        const p = path.join(os.tmpdir(), `sashtik_chunk_${uploadId}_${i}.part`);
        await fs.promises.unlink(p).catch(() => {});
      }
    };

    let tmpPath = '';
    let resolvedMime = 'video/mp4';
    let resolvedIsAudio = false;

    try {
      let totalSize = 0;
      const partPaths: string[] = [];
      for (let i = 0; i < totalChunks; i++) {
        const p = path.join(os.tmpdir(), `sashtik_chunk_${uploadId}_${i}.part`);
        const st = await fs.promises.stat(p).catch(() => null);
        if (!st) {
          await cleanupParts();
          res.status(400).json({
            ok: false,
            error: `கோப்பின் பகுதி ${i + 1}/${totalChunks} கிடைக்கவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.`,
          });
          return;
        }
        totalSize += st.size;
        if (totalSize > 155 * 1024 * 1024) {
          await cleanupParts();
          res.status(413).json({
            ok: false,
            error: 'கோப்பு அளவு 150MB-க்கு மிகாமல் இருக்க வேண்டும்.',
          });
          return;
        }
        partPaths.push(p);
      }

      const firstChunkData = await fs.promises.readFile(partPaths[0]);
      const resolved = resolveMediaMimeAndExt(
        rawHeaderMime,
        rawFileName,
        firstChunkData.subarray(0, 16),
        mediaHint
      );
      resolvedMime = resolved.mimeType;
      resolvedIsAudio = resolved.isAudio;
      tmpPath = path.join(
        os.tmpdir(),
        `sashtik_media_${Date.now()}_${Math.random().toString(36).slice(2)}${resolved.safeExt}`
      );

      await fs.promises.writeFile(tmpPath, firstChunkData);
      await fs.promises.unlink(partPaths[0]).catch(() => {});
      for (let i = 1; i < partPaths.length; i++) {
        const chunkData = await fs.promises.readFile(partPaths[i]);
        await fs.promises.appendFile(tmpPath, chunkData);
        await fs.promises.unlink(partPaths[i]).catch(() => {});
      }
    } catch (err) {
      await cleanupParts();
      if (tmpPath) {
        await fs.promises.unlink(tmpPath).catch(() => {});
      }
      const msg = err instanceof Error ? err.message : 'Assembly error';
      res.status(500).json({ ok: false, error: `கோப்பு இணைப்பில் பிழை: ${msg}` });
      return;
    }

    await processMediaFileWithGemini(tmpPath, resolvedMime, resolvedIsAudio, targetLang, res);
  });

  app.options('/api/health', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.get('/api/health', (_req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, service: 'sashtik-font' });
  });

  if (!IS_PROD) {
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('export default function registerDevSW() {}\n');
    });
    const sendDevSwCleanup = (_req: express.Request, res: express.Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        "self.addEventListener('install', () => self.skipWaiting());\n" +
          "self.addEventListener('activate', (event) => {\n" +
          "  event.waitUntil(self.registration.unregister());\n" +
          "});\n"
      );
    };
    app.get('/dev-sw.js', sendDevSwCleanup);
    app.get('/sw.js', sendDevSwCleanup);

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
