export interface AndroidApkBridge {
  copyText?: (text: string) => void;
  saveFile?: (filename: string, mimeType: string, content: string) => void;
  speakTamil?: (text: string) => void;
  startTamilVoice?: () => void;
  printPage?: (jobName: string) => void;
  getAppVersion?: () => string;
}

declare global {
  interface Window {
    AndroidApkBridge?: AndroidApkBridge;
    __onAndroidVoiceResult?: (spokenText: string) => void;
  }
}

const CUSTOM_SERVER_URL_KEY = 'sashtik_ai_server_url_v1';

let cachedWorkingBase: { base: string; checkedAt: number } | null = null;
let cachedEmbeddedServerUrl: string | null | undefined = undefined;

export class ApkServerUnreachableError extends Error {
  readonly isApkServerUnreachable = true;
  constructor(message: string) {
    super(message);
    this.name = 'ApkServerUnreachableError';
  }
}

export function isApkServerUnreachableError(err: unknown): boolean {
  return (
    err instanceof ApkServerUnreachableError ||
    (typeof err === 'object' &&
      err !== null &&
      'isApkServerUnreachable' in err &&
      Boolean((err as { isApkServerUnreachable?: boolean }).isApkServerUnreachable))
  );
}

export function isRunningInAndroidApk(): boolean {
  return typeof window !== 'undefined' && typeof window.AndroidApkBridge !== 'undefined';
}

export function isLocalAssetHost(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  if (!protocol.startsWith('http')) return true;
  if (hostname === 'appassets.androidplatform.net') return true;
  return isRunningInAndroidApk();
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // Fall through to trimmed URL
  }
  return withProto.replace(/\/+$/, '');
}

export function getCustomServerUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeServerUrl(localStorage.getItem(CUSTOM_SERVER_URL_KEY) || '');
  } catch {
    return '';
  }
}

export function saveCustomServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  cachedWorkingBase = null;
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(CUSTOM_SERVER_URL_KEY, normalized);
      } else {
        localStorage.removeItem(CUSTOM_SERVER_URL_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export function getBakedAppUrl(): string {
  const envUrl = (import.meta.env.VITE_APP_URL as string | undefined)?.trim() || '';
  return envUrl && /^https?:\/\//i.test(envUrl) ? envUrl.replace(/\/+$/, '') : '';
}

export function getSharedAppUrl(): string {
  const baked = getBakedAppUrl();
  if (!baked) return '';
  if (/^https:\/\/ais-dev-/i.test(baked)) {
    return baked.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  return baked;
}

async function loadEmbeddedServerUrl(): Promise<string | null> {
  if (cachedEmbeddedServerUrl !== undefined) {
    return cachedEmbeddedServerUrl;
  }
  if (!isLocalAssetHost()) {
    cachedEmbeddedServerUrl = null;
    return null;
  }
  try {
    const resp = await fetch('/server-config.json', { cache: 'no-store' });
    if (!resp.ok) {
      cachedEmbeddedServerUrl = null;
      return null;
    }
    const data = (await resp.json()) as { serverUrl?: string };
    const normalized = typeof data?.serverUrl === 'string' ? normalizeServerUrl(data.serverUrl) : '';
    cachedEmbeddedServerUrl = normalized || null;
    return cachedEmbeddedServerUrl;
  } catch {
    cachedEmbeddedServerUrl = null;
    return null;
  }
}

export function getApiBaseCandidates(embeddedServerUrl?: string | null): string[] {
  if (!isLocalAssetHost()) {
    return [''];
  }
  const custom = getCustomServerUrl();
  const embedded = embeddedServerUrl ? normalizeServerUrl(embeddedServerUrl) : '';
  const shared = getSharedAppUrl();
  const baked = getBakedAppUrl();
  const list = [custom, embedded, shared, baked].filter((u) => Boolean(u));
  return Array.from(new Set(list));
}

export function resolveApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (!isLocalAssetHost()) {
    return cleanPath;
  }
  if (cachedWorkingBase?.base) {
    return `${cachedWorkingBase.base}${cleanPath}`;
  }
  const candidates = getApiBaseCandidates(cachedEmbeddedServerUrl ?? null);
  if (candidates.length > 0) {
    return `${candidates[0]}${cleanPath}`;
  }
  return cleanPath;
}

async function probeHealthEndpoint(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return false;
    const json = (await resp.json()) as { ok?: boolean };
    return Boolean(json && json.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function findWorkingApiBase(forceRefresh = false): Promise<string | null> {
  if (!isLocalAssetHost()) {
    return '';
  }

  const now = Date.now();
  if (!forceRefresh && cachedWorkingBase && now - cachedWorkingBase.checkedAt < 60_000) {
    return cachedWorkingBase.base;
  }

  const embedded = await loadEmbeddedServerUrl();
  const candidates = getApiBaseCandidates(embedded);
  for (const base of candidates) {
    const ok = await probeHealthEndpoint(base);
    if (ok) {
      cachedWorkingBase = { base, checkedAt: Date.now() };
      return base;
    }
  }

  cachedWorkingBase = null;
  return null;
}

export function buildApkUnreachableMessage(featureLabel = 'இந்த வசதிக்கு'): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return `${featureLabel} இணைய இணைப்பு (Mobile Data / Wi-Fi) தேவை. இணையத்தை இயக்கி மீண்டும் முயற்சிக்கவும்.`;
  }
  return `${featureLabel} நேரடி AI சர்வர் இன்னும் இணையத்தில் Publish / Share செய்யப்படவில்லை. AI Studio-வில் Share/Publish செய்த பின் "மீண்டும் முயற்சி" அழுத்தவும் அல்லது கீழே சர்வர் URL-ஐ உள்ளிடவும்.`;
}

export function isLikelyNetworkFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    err.name === 'TypeError'
  );
}

export function formatApiNetworkError(
  err: unknown,
  featureLabel = 'இந்த வசதிக்கு'
): Error {
  if (err instanceof ApkServerUnreachableError) {
    return err;
  }
  if (isLikelyNetworkFetchError(err)) {
    if (isLocalAssetHost()) {
      return new ApkServerUnreachableError(buildApkUnreachableMessage(featureLabel));
    }
    return new Error(
      'சர்வர் இணைப்பில் தற்காலிகப் பிழை ஏற்பட்டது. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'
    );
  }
  return err instanceof Error ? err : new Error('செயலாக்கப் பிழை ஏற்பட்டது.');
}

export async function fetchApiWithFallback(
  apiPath: string,
  init: RequestInit,
  featureLabel = 'இந்த வசதிக்கு'
): Promise<Response> {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;

  if (!isLocalAssetHost()) {
    try {
      return await fetch(cleanPath, init);
    } catch (err) {
      throw formatApiNetworkError(err, featureLabel);
    }
  }

  let workingBase = await findWorkingApiBase(false);
  if (!workingBase) {
    workingBase = await findWorkingApiBase(true);
  }

  if (!workingBase) {
    throw new ApkServerUnreachableError(buildApkUnreachableMessage(featureLabel));
  }

  try {
    return await fetch(`${workingBase}${cleanPath}`, init);
  } catch (err) {
    const refreshedBase = await findWorkingApiBase(true);
    if (refreshedBase && refreshedBase !== workingBase) {
      try {
        return await fetch(`${refreshedBase}${cleanPath}`, init);
      } catch (retryErr) {
        throw formatApiNetworkError(retryErr, featureLabel);
      }
    }
    throw formatApiNetworkError(err, featureLabel);
  }
}
