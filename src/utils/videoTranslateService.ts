import {
  fetchApiWithFallback,
  formatApiNetworkError,
  isApkServerUnreachableError,
} from './androidBridge';
import { VideoExportSegment } from './documentExport';
import { buildRowPayload, FontRowPayload } from './tamilFontEngine';

export type VideoTargetLang = 'auto' | 'ta' | 'en';

export interface VideoSegmentWithFonts extends VideoExportSegment {
  rowPayload: FontRowPayload;
}

export interface VideoTranslationResult {
  mediaKind: 'video' | 'audio';
  sourceLanguage: 'ta' | 'en' | 'mixed' | 'other';
  targetLanguage: VideoTargetLang;
  videoTitle: string;
  segments: VideoSegmentWithFonts[];
  plainTamil: string;
  plainEnglish: string;
  combinedTamil: string;
  combinedEnglish: string;
  combinedTranslatedOnly: string;
}

const VIDEO_TRANSLATE_API_PATH = '/api/video-translate';

const AUDIO_EXT_RE = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|amr|wma|caf)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|3gp|3gpp|avi|m4v|ts|mts|mpeg|mpg)$/i;

const AUDIO_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  amr: 'audio/amr',
  wma: 'audio/x-ms-wma',
  caf: 'audio/mp4',
};

const VIDEO_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  mts: 'video/mp2t',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
};

export function isAudioMediaFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_EXT_RE.test(file.name);
}

export function isVideoMediaFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

export type MediaUploadProgressCallback = (percent: number, stageLabel: string) => void;

const SINGLE_UPLOAD_LIMIT = Math.floor(1.5 * 1024 * 1024);
const CHUNK_SIZE_TIERS = [
  Math.floor(1.5 * 1024 * 1024),
  512 * 1024,
  256 * 1024,
];

interface VideoTranslateApiResponse {
  ok?: boolean;
  error?: string;
  mediaKind?: 'video' | 'audio';
  sourceLanguage?: 'ta' | 'en' | 'mixed' | 'other';
  targetLanguage?: VideoTargetLang;
  videoTitle?: string;
  segments?: VideoExportSegment[];
}

async function readBlobToBytes(blob: Blob, featureLabel: string): Promise<Uint8Array> {
  try {
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    throw new Error(`${featureLabel} கோப்பைப் படிக்க முடியவில்லை. கோப்பை மீண்டும் தேர்ந்தெடுக்கவும்.`);
  }
}

async function uploadViaChunks(
  file: File,
  mimeType: string,
  isAudio: boolean,
  targetLanguage: VideoTargetLang,
  onProgress?: MediaUploadProgressCallback
): Promise<{ resp: Response | null; data: VideoTranslateApiResponse }> {
  const mediaLabel = isAudio ? 'ஆடியோ' : 'வீடியோ';
  const featureLabel = `${mediaLabel} மாற்றத்திற்கு`;

  for (let tierIdx = 0; tierIdx < CHUNK_SIZE_TIERS.length; tierIdx++) {
    const chunkSize = CHUNK_SIZE_TIERS[tierIdx];
    const uploadId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
    let hit413 = false;

    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const chunkBytes = await readBlobToBytes(file.slice(start, end), mediaLabel);
      const startPct = Math.round(5 + (i / totalChunks) * 70);
      onProgress?.(startPct, `${mediaLabel} பதிவேற்றுகிறது... (${i + 1}/${totalChunks})`);

      let chunkResp: Response | null = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          chunkResp = await fetchApiWithFallback(
            `${VIDEO_TRANSLATE_API_PATH}/chunk`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'X-Upload-Id': uploadId,
                'X-Chunk-Index': String(i),
                'X-Total-Chunks': String(totalChunks),
              },
              body: chunkBytes.buffer.slice(
                chunkBytes.byteOffset,
                chunkBytes.byteOffset + chunkBytes.byteLength
              ) as ArrayBuffer,
            },
            featureLabel
          );
        } catch (err) {
          if (isApkServerUnreachableError(err)) {
            throw err;
          }
          if (attempt === 1) {
            await new Promise((resolve) => setTimeout(resolve, 1200));
            continue;
          }
          throw formatApiNetworkError(err, featureLabel);
        }

        if (
          attempt === 1 &&
          (chunkResp.status === 502 || chunkResp.status === 503 || chunkResp.status === 504)
        ) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        break;
      }

      if (chunkResp?.status === 413) {
        if (tierIdx < CHUNK_SIZE_TIERS.length - 1) {
          hit413 = true;
          break;
        }
        throw new Error(
          'கோப்பு அளவு மிகப் பெரியது (413). தயவுசெய்து 145MB-க்குக் குறைவான கோப்பைப் பயன்படுத்தவும்.'
        );
      }

      if (!chunkResp || !chunkResp.ok) {
        let errText = '';
        if (chunkResp) {
          try {
            const parsed = (await chunkResp.json()) as { error?: string };
            errText = parsed.error || '';
          } catch {
            errText = '';
          }
        }
        throw new Error(
          errText ||
            `கோப்பு பகுதி பதிவேற்றப் பிழை (${chunkResp?.status ?? 0}). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.`
        );
      }

      const donePct = Math.round(5 + ((i + 1) / totalChunks) * 70);
      onProgress?.(donePct, `${mediaLabel} பதிவேற்றப்பட்டது (${donePct}%)`);
    }

    if (hit413) {
      continue;
    }

    onProgress?.(
      82,
      isAudio
        ? 'ஆடியோ பேச்சு வார்த்தைகளாக மாற்றப்படுகிறது...'
        : 'வீடியோ மொழிபெயர்க்கப்படுகிறது...'
    );

    let resp: Response | null = null;
    let data: VideoTranslateApiResponse = {};

    for (let attempt = 1; attempt <= 2; attempt++) {
      resp = await fetchApiWithFallback(
        `${VIDEO_TRANSLATE_API_PATH}/complete`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            uploadId,
            totalChunks,
            fileName: file.name || (isAudio ? 'audio.mp3' : 'video.mp4'),
            mimeType,
            targetLang: targetLanguage,
            mediaKind: isAudio ? 'audio' : 'video',
          }),
        },
        featureLabel
      );

      data = {};
      try {
        data = (await resp.json()) as VideoTranslateApiResponse;
      } catch {
        if (attempt === 1 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        if (resp.status === 413) {
          throw new Error(
            'கோப்பு அளவு மிகப் பெரியது (413). தயவுசெய்து 145MB-க்குக் குறைவான கோப்பைப் பயன்படுத்தவும்.'
          );
        }
        throw new Error(
          `கோப்பு மொழிபெயர்ப்பு சர்வர் பிழை (${resp.status}). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.`
        );
      }

      if (
        attempt === 1 &&
        (resp.status === 503 || resp.status === 502 || resp.status === 504)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      break;
    }

    return { resp, data };
  }

  throw new Error('கோப்பு அளவு மிகப் பெரியது (413). சிறிய கோப்பைத் தேர்ந்தெடுக்கவும்.');
}

export async function translateVideoFile(
  file: File,
  targetLanguage: VideoTargetLang = 'auto',
  onProgress?: MediaUploadProgressCallback,
  kindHint?: 'audio' | 'video'
): Promise<VideoTranslationResult> {
  const maxBytes = 145 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('கோப்பு அளவு 145MB-க்கு மிகாமல் இருக்க வேண்டும்.');
  }

  const detectedAudio = isAudioMediaFile(file);
  const detectedVideo = isVideoMediaFile(file);
  const isAudio = detectedAudio || (!detectedVideo && kindHint === 'audio');
  const mediaLabel = isAudio ? 'ஆடியோ' : 'வீடியோ';
  const featureLabel = `${mediaLabel} மாற்றத்திற்கு`;
  const extMatch = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  const mimeType =
    file.type && (file.type.startsWith('video/') || file.type.startsWith('audio/'))
      ? file.type
      : isAudio
        ? AUDIO_MIME_MAP[ext] || 'audio/mpeg'
        : VIDEO_MIME_MAP[ext] || 'video/mp4';

  let resp: Response | null = null;
  let data: VideoTranslateApiResponse = {};

  if (file.size > SINGLE_UPLOAD_LIMIT) {
    const chunkedResult = await uploadViaChunks(
      file,
      mimeType,
      isAudio,
      targetLanguage,
      onProgress
    );
    resp = chunkedResult.resp;
    data = chunkedResult.data;
  } else {
    onProgress?.(
      25,
      isAudio ? 'ஆடியோ பதிவேற்றுகிறது...' : 'வீடியோ பதிவேற்றுகிறது...'
    );

    const fileBytes = await readBlobToBytes(file, mediaLabel);
    let needsChunkFallback = false;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        resp = await fetchApiWithFallback(
          VIDEO_TRANSLATE_API_PATH,
          {
            method: 'POST',
            headers: {
              'Content-Type': mimeType,
              'X-Target-Lang': targetLanguage,
              'X-File-Name': encodeURIComponent(file.name || (isAudio ? 'audio.mp3' : 'video.mp4')),
              'X-Media-Kind': isAudio ? 'audio' : 'video',
            },
            body: fileBytes.buffer.slice(
              fileBytes.byteOffset,
              fileBytes.byteOffset + fileBytes.byteLength
            ) as ArrayBuffer,
          },
          featureLabel
        );
      } catch (err) {
        if (isApkServerUnreachableError(err)) {
          throw err;
        }
        if (attempt === 1) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        throw formatApiNetworkError(err, featureLabel);
      }

      if (resp.status === 413) {
        needsChunkFallback = true;
        break;
      }

      onProgress?.(
        70,
        isAudio
          ? 'ஆடியோ பேச்சு வார்த்தைகளாக மாற்றப்படுகிறது...'
          : 'வீடியோ மொழிபெயர்க்கப்படுகிறது...'
      );

      data = {};
      try {
        data = (await resp.json()) as VideoTranslateApiResponse;
      } catch {
        if (attempt === 1 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        throw new Error(
          `கோப்பு மொழிபெயர்ப்பு சர்வர் பிழை (${resp.status}). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.`
        );
      }

      if (
        attempt === 1 &&
        (resp.status === 503 || resp.status === 502 || resp.status === 504)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      break;
    }

    if (needsChunkFallback) {
      const chunkedResult = await uploadViaChunks(
        file,
        mimeType,
        isAudio,
        targetLanguage,
        onProgress
      );
      resp = chunkedResult.resp;
      data = chunkedResult.data;
    }
  }

  if (!resp || !resp.ok || !data.ok || !Array.isArray(data.segments)) {
    throw new Error(
      data.error ||
        (isAudio
          ? 'ஆடியோவை வார்த்தைகளாக மாற்ற முடியவில்லை.'
          : 'வீடியோவை மொழிபெயர்க்க முடியவில்லை.')
    );
  }

  onProgress?.(100, 'முடிந்தது ✓');

  const segments: VideoSegmentWithFonts[] = data.segments.map((seg) => {
    const cleanTa = String(seg.tamilSentence || '').trim();
    const cleanEn = String(seg.englishSentence || '').trim();
    const spk = seg.speaker ? `${seg.speaker}: ` : '';
    const tamilWithMeta = cleanTa ? `${spk}${cleanTa}`.trim() : '';
    const englishWithMeta = cleanEn ? `${spk}${cleanEn}`.trim() : '';
    return {
      ...seg,
      tamilSentence: cleanTa,
      englishSentence: cleanEn,
      translatedOnlyText: String(seg.translatedOnlyText || '').trim() || cleanTa || cleanEn,
      rowPayload: buildRowPayload(tamilWithMeta, englishWithMeta),
    };
  });

  const plainTamil = segments
    .map((s) => (s.speaker ? `${s.speaker}: ` : '') + s.tamilSentence)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  const plainEnglish = segments
    .map((s) => (s.speaker ? `${s.speaker}: ` : '') + s.englishSentence)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  const combinedTamil = segments
    .filter((s) => s.tamilSentence)
    .map(
      (s) =>
        (s.timestamp ? `[${s.timestamp}] ` : '') +
        (s.speaker ? `${s.speaker}: ` : '') +
        s.tamilSentence
    )
    .join('\n');

  const combinedEnglish = segments
    .filter((s) => s.englishSentence)
    .map(
      (s) =>
        (s.timestamp ? `[${s.timestamp}] ` : '') +
        (s.speaker ? `${s.speaker}: ` : '') +
        s.englishSentence
    )
    .join('\n');

  const combinedTranslatedOnly = segments
    .filter((s) => s.translatedOnlyText)
    .map(
      (s) =>
        (s.timestamp ? `[${s.timestamp}] ` : '') +
        (s.speaker ? `${s.speaker}: ` : '') +
        s.translatedOnlyText
    )
    .join('\n');

  return {
    mediaKind: data.mediaKind || (isAudio ? 'audio' : 'video'),
    sourceLanguage: data.sourceLanguage || 'other',
    targetLanguage: data.targetLanguage || targetLanguage,
    videoTitle: String(data.videoTitle || '').trim(),
    segments,
    plainTamil,
    plainEnglish,
    combinedTamil,
    combinedEnglish,
    combinedTranslatedOnly,
  };
}
