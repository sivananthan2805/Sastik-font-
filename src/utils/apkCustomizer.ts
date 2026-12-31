export type IconShapeMode = 'rounded' | 'square';
export type IconCropPosition = 'top' | 'center' | 'bottom';

interface ZipEntryRecord {
  fileNameBytes: Uint8Array;
  fileName: string;
  versionMadeBy: number;
  versionNeeded: number;
  flags: number;
  compressionMethod: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  diskNumberStart: number;
  internalAttrs: number;
  externalAttrs: number;
  cdExtra: Uint8Array;
  cdComment: Uint8Array;
  lfhExtra: Uint8Array;
  payload: Uint8Array;
}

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

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    total += chunks[i].length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return out;
}

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function writeUint16LE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
}

function writeUint32LE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

function writeUint64LE(buf: Uint8Array, offset: number, val: number): void {
  const low = val >>> 0;
  const high = Math.floor(val / 0x100000000) >>> 0;
  writeUint32LE(buf, offset, low);
  writeUint32LE(buf, offset + 4, high);
}

function uint32LEBytes(val: number): Uint8Array {
  const b = new Uint8Array(4);
  writeUint32LE(b, 0, val);
  return b;
}

function lengthPrefixed4(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  writeUint32LE(out, 0, payload.length);
  out.set(payload, 4);
  return out;
}

// --- ASN.1 DER helpers for self-signed X.509 v3 certificate ---
function derLength(len: number): Uint8Array {
  if (len < 0x80) {
    return new Uint8Array([len]);
  }
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Uint8Array): Uint8Array {
  const lenBytes = derLength(content.length);
  const out = new Uint8Array(1 + lenBytes.length + content.length);
  out[0] = tag;
  out.set(lenBytes, 1);
  out.set(content, 1 + lenBytes.length);
  return out;
}

function derSequence(items: Uint8Array[]): Uint8Array {
  return derTag(0x30, concatBytes(items));
}

function derSet(items: Uint8Array[]): Uint8Array {
  return derTag(0x31, concatBytes(items));
}

function derIntegerBytes(raw: Uint8Array): Uint8Array {
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0 && (raw[start + 1] & 0x80) === 0) {
    start++;
  }
  const trimmed = raw.subarray(start);
  if ((trimmed[0] & 0x80) !== 0) {
    return derTag(0x02, concatBytes([new Uint8Array([0x00]), trimmed]));
  }
  return derTag(0x02, trimmed);
}

function derBitString(bytes: Uint8Array): Uint8Array {
  return derTag(0x03, concatBytes([new Uint8Array([0x00]), bytes]));
}

async function createEphemeralSigningIdentity(subtle: SubtleCrypto): Promise<{
  privateKey: CryptoKey;
  spkiDer: Uint8Array;
  certDer: Uint8Array;
}> {
  const keyPair = await subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );

  const spkiDer = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));

  // OID 1.2.840.113549.1.1.11 (sha256WithRSAEncryption)
  const sha256RsaOid = new Uint8Array([
    0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b,
  ]);
  const algId = derSequence([sha256RsaOid, new Uint8Array([0x05, 0x00])]);

  // CN=Sashtik Font (OID 2.5.4.3)
  const encoder = new TextEncoder();
  const cnOid = new Uint8Array([0x06, 0x03, 0x55, 0x04, 0x03]);
  const cnVal = derTag(0x0c, encoder.encode('Sashtik Font'));
  const nameDer = derSequence([derSet([derSequence([cnOid, cnVal])])]);

  // Validity: 2025-01-01 (UTCTime) -> 2055-01-01 (GeneralizedTime)
  const notBefore = derTag(0x17, encoder.encode('250101000000Z'));
  const notAfter = derTag(0x18, encoder.encode('20550101000000Z'));
  const validityDer = derSequence([notBefore, notAfter]);

  // Random positive serial
  const serialBytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(serialBytes);
  serialBytes[0] = (serialBytes[0] & 0x7f) || 0x01;

  // Version v3 ([0] EXPLICIT INTEGER 2)
  const versionDer = derTag(0xa0, derIntegerBytes(new Uint8Array([0x02])));

  const tbsCertificate = derSequence([
    versionDer,
    derIntegerBytes(serialBytes),
    algId,
    nameDer,
    validityDer,
    nameDer,
    spkiDer,
  ]);

  const certSig = new Uint8Array(
    await subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, tbsCertificate.slice())
  );

  const certDer = derSequence([tbsCertificate, algId, derBitString(certSig)]);

  return {
    privateKey: keyPair.privateKey,
    spkiDer,
    certDer,
  };
}

// --- ZIP parsing & zipalign-compatible serialization ---
function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      const commentLen = readUint16LE(bytes, i + 20);
      if (i + 22 + commentLen === bytes.length) {
        return i;
      }
    }
  }
  throw new Error('Invalid APK/ZIP archive: End of Central Directory not found.');
}

function parseZipEntries(apkBytes: Uint8Array): ZipEntryRecord[] {
  const eocdOffset = findEocdOffset(apkBytes);
  const totalEntries = readUint16LE(apkBytes, eocdOffset + 10);
  const cdOffset = readUint32LE(apkBytes, eocdOffset + 16);
  const decoder = new TextDecoder('utf-8');

  const entries: ZipEntryRecord[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    const sig = readUint32LE(apkBytes, cursor);
    if (sig !== 0x02014b50) {
      throw new Error(`Invalid Central Directory header at ${cursor}`);
    }

    const versionMadeBy = readUint16LE(apkBytes, cursor + 4);
    const versionNeeded = readUint16LE(apkBytes, cursor + 6);
    const flags = readUint16LE(apkBytes, cursor + 8);
    const compressionMethod = readUint16LE(apkBytes, cursor + 10);
    const dosTime = readUint16LE(apkBytes, cursor + 12);
    const dosDate = readUint16LE(apkBytes, cursor + 14);
    const crc32 = readUint32LE(apkBytes, cursor + 16);
    const compressedSize = readUint32LE(apkBytes, cursor + 20);
    const uncompressedSize = readUint32LE(apkBytes, cursor + 24);
    const fileNameLen = readUint16LE(apkBytes, cursor + 28);
    const cdExtraLen = readUint16LE(apkBytes, cursor + 30);
    const cdCommentLen = readUint16LE(apkBytes, cursor + 32);
    const diskNumberStart = readUint16LE(apkBytes, cursor + 34);
    const internalAttrs = readUint16LE(apkBytes, cursor + 36);
    const externalAttrs = readUint32LE(apkBytes, cursor + 38);
    const lfhOffset = readUint32LE(apkBytes, cursor + 42);

    const fileNameStart = cursor + 46;
    const fileNameBytes = apkBytes.subarray(fileNameStart, fileNameStart + fileNameLen);
    const fileName = decoder.decode(fileNameBytes);
    const cdExtra = apkBytes.subarray(
      fileNameStart + fileNameLen,
      fileNameStart + fileNameLen + cdExtraLen
    );
    const cdComment = apkBytes.subarray(
      fileNameStart + fileNameLen + cdExtraLen,
      fileNameStart + fileNameLen + cdExtraLen + cdCommentLen
    );

    cursor = fileNameStart + fileNameLen + cdExtraLen + cdCommentLen;

    // Read Local File Header to locate compressed payload bytes accurately
    const lfhSig = readUint32LE(apkBytes, lfhOffset);
    if (lfhSig !== 0x04034b50) {
      throw new Error(`Invalid Local File Header at ${lfhOffset} for ${fileName}`);
    }
    const lfhNameLen = readUint16LE(apkBytes, lfhOffset + 26);
    const lfhExtraLen = readUint16LE(apkBytes, lfhOffset + 28);
    const lfhExtra = apkBytes.subarray(
      lfhOffset + 30 + lfhNameLen,
      lfhOffset + 30 + lfhNameLen + lfhExtraLen
    );
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const payload = apkBytes.subarray(dataStart, dataStart + compressedSize);

    entries.push({
      fileNameBytes,
      fileName,
      versionMadeBy,
      versionNeeded,
      flags,
      compressionMethod,
      dosTime,
      dosDate,
      crc32,
      compressedSize,
      uncompressedSize,
      diskNumberStart,
      internalAttrs,
      externalAttrs,
      cdExtra,
      cdComment,
      lfhExtra,
      payload,
    });
  }

  return entries;
}

function shouldStripSignatureEntry(fileName: string): boolean {
  if (!fileName.startsWith('META-INF/')) return false;
  const upper = fileName.toUpperCase();
  return (
    upper === 'META-INF/MANIFEST.MF' ||
    upper.endsWith('.SF') ||
    upper.endsWith('.RSA') ||
    upper.endsWith('.DSA') ||
    upper.endsWith('.EC') ||
    upper.endsWith('.SIG')
  );
}

function buildAlignedZipParts(entries: ZipEntryRecord[]): {
  entriesData: Uint8Array;
  centralDir: Uint8Array;
  entryCount: number;
} {
  const localChunks: Uint8Array[] = [];
  const cdChunks: Uint8Array[] = [];
  let currentOffset = 0;

  for (const entry of entries) {
    // Clear bit 3 (data descriptor) so LFH always carries exact CRC & sizes
    const cleanFlags = entry.flags & ~0x0008;
    const nameLen = entry.fileNameBytes.length;

    let extraBytes = entry.lfhExtra;
    if (entry.compressionMethod === 0) {
      const align = entry.fileName.endsWith('.so') ? 4096 : 4;
      const baseDataOffset = currentOffset + 30 + nameLen;
      const rem = baseDataOffset % align;
      const pad = rem === 0 ? 0 : align - rem;
      extraBytes = pad === 0 ? new Uint8Array(0) : new Uint8Array(pad);
    }

    const lfh = new Uint8Array(30 + nameLen + extraBytes.length);
    writeUint32LE(lfh, 0, 0x04034b50);
    writeUint16LE(lfh, 4, entry.versionNeeded);
    writeUint16LE(lfh, 6, cleanFlags);
    writeUint16LE(lfh, 8, entry.compressionMethod);
    writeUint16LE(lfh, 10, entry.dosTime);
    writeUint16LE(lfh, 12, entry.dosDate);
    writeUint32LE(lfh, 14, entry.crc32);
    writeUint32LE(lfh, 18, entry.compressedSize);
    writeUint32LE(lfh, 22, entry.uncompressedSize);
    writeUint16LE(lfh, 26, nameLen);
    writeUint16LE(lfh, 28, extraBytes.length);
    lfh.set(entry.fileNameBytes, 30);
    if (extraBytes.length > 0) {
      lfh.set(extraBytes, 30 + nameLen);
    }

    localChunks.push(lfh, entry.payload);

    const cdh = new Uint8Array(
      46 + nameLen + entry.cdExtra.length + entry.cdComment.length
    );
    writeUint32LE(cdh, 0, 0x02014b50);
    writeUint16LE(cdh, 4, entry.versionMadeBy);
    writeUint16LE(cdh, 6, entry.versionNeeded);
    writeUint16LE(cdh, 8, cleanFlags);
    writeUint16LE(cdh, 10, entry.compressionMethod);
    writeUint16LE(cdh, 12, entry.dosTime);
    writeUint16LE(cdh, 14, entry.dosDate);
    writeUint32LE(cdh, 16, entry.crc32);
    writeUint32LE(cdh, 20, entry.compressedSize);
    writeUint32LE(cdh, 24, entry.uncompressedSize);
    writeUint16LE(cdh, 28, nameLen);
    writeUint16LE(cdh, 30, entry.cdExtra.length);
    writeUint16LE(cdh, 32, entry.cdComment.length);
    writeUint16LE(cdh, 34, entry.diskNumberStart);
    writeUint16LE(cdh, 36, entry.internalAttrs);
    writeUint32LE(cdh, 38, entry.externalAttrs);
    writeUint32LE(cdh, 42, currentOffset);
    cdh.set(entry.fileNameBytes, 46);
    if (entry.cdExtra.length > 0) {
      cdh.set(entry.cdExtra, 46 + nameLen);
    }
    if (entry.cdComment.length > 0) {
      cdh.set(entry.cdComment, 46 + nameLen + entry.cdExtra.length);
    }

    cdChunks.push(cdh);
    currentOffset += lfh.length + entry.payload.length;
  }

  return {
    entriesData: concatBytes(localChunks),
    centralDir: concatBytes(cdChunks),
    entryCount: entries.length,
  };
}

function buildEocd(
  entryCount: number,
  centralDirSize: number,
  centralDirOffset: number
): Uint8Array {
  const eocd = new Uint8Array(22);
  writeUint32LE(eocd, 0, 0x06054b50);
  writeUint16LE(eocd, 4, 0);
  writeUint16LE(eocd, 6, 0);
  writeUint16LE(eocd, 8, entryCount);
  writeUint16LE(eocd, 10, entryCount);
  writeUint32LE(eocd, 12, centralDirSize);
  writeUint32LE(eocd, 16, centralDirOffset);
  writeUint16LE(eocd, 20, 0);
  return eocd;
}

// --- APK Signature Scheme v2 Signing ---
const APK_SIG_V2_BLOCK_ID = 0x7109871a;
const SIG_ALG_RSA_PKCS1_V15_SHA256 = 0x0103;
const CHUNK_SIZE = 1048576; // 1 MiB

async function computeApkV2Digest(
  subtle: SubtleCrypto,
  sections: Uint8Array[]
): Promise<Uint8Array> {
  const chunkDigests: Uint8Array[] = [];

  for (const section of sections) {
    for (let offset = 0; offset < section.length; offset += CHUNK_SIZE) {
      const end = Math.min(offset + CHUNK_SIZE, section.length);
      const slice = section.subarray(offset, end);
      const prefixed = new Uint8Array(5 + slice.length);
      prefixed[0] = 0xa5;
      writeUint32LE(prefixed, 1, slice.length);
      prefixed.set(slice, 5);
      const hash = new Uint8Array(await subtle.digest('SHA-256', prefixed));
      chunkDigests.push(hash);
    }
  }

  const topInput = concatBytes([
    new Uint8Array([0x5a]),
    uint32LEBytes(chunkDigests.length),
    ...chunkDigests,
  ]);
  return new Uint8Array(await subtle.digest('SHA-256', topInput.slice()));
}

function buildApkSigningBlock(v2SchemeBlock: Uint8Array): Uint8Array {
  const pairLen = 4 + v2SchemeBlock.length; // id (4) + value
  // Total inside block (excluding first uint64 size) = 8 (pairLen) + pairLen + 8 (size_end) + 16 (magic)
  const blockSizeField = 8 + pairLen + 8 + 16;
  const totalBytes = 8 + blockSizeField;
  const out = new Uint8Array(totalBytes);

  writeUint64LE(out, 0, blockSizeField);
  writeUint64LE(out, 8, pairLen);
  writeUint32LE(out, 16, APK_SIG_V2_BLOCK_ID);
  out.set(v2SchemeBlock, 20);
  writeUint64LE(out, 20 + v2SchemeBlock.length, blockSizeField);

  const magic = new TextEncoder().encode('APK Sig Block 42');
  out.set(magic, 20 + v2SchemeBlock.length + 8);
  return out;
}

export async function signApkWithV2Scheme(
  entriesData: Uint8Array,
  centralDir: Uint8Array,
  entryCount: number,
  subtle: SubtleCrypto = globalThis.crypto.subtle
): Promise<Uint8Array> {
  const { privateKey, spkiDer, certDer } = await createEphemeralSigningIdentity(subtle);

  const algIdBytes = uint32LEBytes(SIG_ALG_RSA_PKCS1_V15_SHA256);

  // RSA-2048 signature is deterministic 256 bytes, so total signing block size is exact before hashing!
  const RSA_2048_SIG_LEN = 256;

  const dummyDigest = new Uint8Array(32);
  const dummySignedData = concatBytes([
    lengthPrefixed4(lengthPrefixed4(concatBytes([algIdBytes, lengthPrefixed4(dummyDigest)]))),
    lengthPrefixed4(lengthPrefixed4(certDer)),
    lengthPrefixed4(new Uint8Array(0)),
  ]);
  const dummySigEntry = lengthPrefixed4(
    concatBytes([algIdBytes, lengthPrefixed4(new Uint8Array(RSA_2048_SIG_LEN))])
  );
  const dummySigner = lengthPrefixed4(
    concatBytes([
      lengthPrefixed4(dummySignedData),
      lengthPrefixed4(dummySigEntry),
      lengthPrefixed4(spkiDer),
    ])
  );
  const dummyV2Block = lengthPrefixed4(dummySigner);
  const predictedSigningBlockLen = buildApkSigningBlock(dummyV2Block).length;

  const finalCentralDirOffset = entriesData.length + predictedSigningBlockLen;
  const digestEocd = buildEocd(entryCount, centralDir.length, entriesData.length);
  const finalEocd = buildEocd(entryCount, centralDir.length, finalCentralDirOffset);

  const apkDigest = await computeApkV2Digest(subtle, [
    entriesData,
    centralDir,
    digestEocd,
  ]);

  const signedData = concatBytes([
    lengthPrefixed4(lengthPrefixed4(concatBytes([algIdBytes, lengthPrefixed4(apkDigest)]))),
    lengthPrefixed4(lengthPrefixed4(certDer)),
    lengthPrefixed4(new Uint8Array(0)),
  ]);

  const rsaSig = new Uint8Array(
    await subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signedData.slice())
  );

  const sigEntry = lengthPrefixed4(concatBytes([algIdBytes, lengthPrefixed4(rsaSig)]));
  const signer = lengthPrefixed4(
    concatBytes([
      lengthPrefixed4(signedData),
      lengthPrefixed4(sigEntry),
      lengthPrefixed4(spkiDer),
    ])
  );
  const v2Block = lengthPrefixed4(signer);
  const signingBlock = buildApkSigningBlock(v2Block);

  if (signingBlock.length !== predictedSigningBlockLen) {
    throw new Error('Internal APK Signing Block size mismatch.');
  }

  return concatBytes([entriesData, signingBlock, centralDir, finalEocd]);
}

export function upsertApkEntries(
  baseApkBytes: Uint8Array,
  replacements: Record<string, Uint8Array>
): { entriesData: Uint8Array; centralDir: Uint8Array; entryCount: number } {
  const parsed = parseZipEntries(baseApkBytes).filter(
    (entry) => !shouldStripSignatureEntry(entry.fileName)
  );

  const remaining = { ...replacements };

  for (const entry of parsed) {
    const replacement = remaining[entry.fileName];
    if (replacement) {
      entry.compressionMethod = 0; // STORED (uncompressed for crisp alignment)
      entry.flags = 0;
      entry.crc32 = computeCrc32(replacement);
      entry.compressedSize = replacement.length;
      entry.uncompressedSize = replacement.length;
      entry.cdExtra = new Uint8Array(0);
      entry.lfhExtra = new Uint8Array(0);
      entry.payload = replacement;
      delete remaining[entry.fileName];
    }
  }

  const encoder = new TextEncoder();
  for (const [fileName, payload] of Object.entries(remaining)) {
    parsed.push({
      fileNameBytes: encoder.encode(fileName),
      fileName,
      versionMadeBy: 20,
      versionNeeded: 20,
      flags: 0,
      compressionMethod: 0,
      dosTime: 0,
      dosDate: 0x5a21,
      crc32: computeCrc32(payload),
      compressedSize: payload.length,
      uncompressedSize: payload.length,
      diskNumberStart: 0,
      internalAttrs: 0,
      externalAttrs: 0,
      cdExtra: new Uint8Array(0),
      cdComment: new Uint8Array(0),
      lfhExtra: new Uint8Array(0),
      payload,
    });
  }

  return buildAlignedZipParts(parsed);
}

export async function upsertApkEntriesAndSign(
  baseApkBytes: Uint8Array,
  replacements: Record<string, Uint8Array>,
  subtle: SubtleCrypto = globalThis.crypto.subtle
): Promise<Uint8Array> {
  const { entriesData, centralDir, entryCount } = upsertApkEntries(
    baseApkBytes,
    replacements
  );
  return signApkWithV2Scheme(entriesData, centralDir, entryCount, subtle);
}

export function replaceApkIconBytes(
  baseApkBytes: Uint8Array,
  icons: { icon192: Uint8Array; icon512: Uint8Array }
): { entriesData: Uint8Array; centralDir: Uint8Array; entryCount: number } {
  return upsertApkEntries(baseApkBytes, {
    'res/mipmap-xhdpi-v4/ic_launcher.png': icons.icon192,
    'res/mipmap-xxhdpi-v4/ic_launcher.png': icons.icon192,
    'res/mipmap-xxxhdpi-v4/ic_launcher.png': icons.icon512,
  });
}

export async function renderPhotoToLauncherPng(
  file: File,
  size: number,
  shape: IconShapeMode,
  cropPos: IconCropPosition = 'top'
): Promise<Uint8Array> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('படத்தைப் படிக்க முடியவில்லை.'));
      el.src = bitmapUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable.');
    }

    ctx.clearRect(0, 0, size, size);

    if (shape === 'rounded') {
      const r = Math.round(size * 0.22);
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(size - r, 0);
      ctx.quadraticCurveTo(size, 0, size, r);
      ctx.lineTo(size, size - r);
      ctx.quadraticCurveTo(size, size, size - r, size);
      ctx.lineTo(r, size);
      ctx.quadraticCurveTo(0, size, 0, size - r);
      ctx.lineTo(0, r);
      ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.closePath();
      ctx.clip();
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.max(size / srcW, size / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (size - drawW) / 2;
    const yFactor = cropPos === 'top' ? 0.2 : cropPos === 'bottom' ? 0.8 : 0.5;
    const dy = (size - drawH) * yFactor;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG conversion failed.'))),
        'image/png'
      );
    });

    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export async function buildCustomIconApkFromPhoto(
  photoFile: File,
  shape: IconShapeMode,
  apkUrl = '/sashtik-font.apk',
  cropPos: IconCropPosition = 'top'
): Promise<Blob> {
  const [icon192, icon512, resp] = await Promise.all([
    renderPhotoToLauncherPng(photoFile, 192, shape, cropPos),
    renderPhotoToLauncherPng(photoFile, 512, shape, cropPos),
    fetch(apkUrl),
  ]);

  if (!resp.ok) {
    throw new Error(`அடிப்படை APK கோப்பைப் பெற முடியவில்லை (${resp.status}).`);
  }

  const baseApkBytes = new Uint8Array(await resp.arrayBuffer());
  const replacements: Record<string, Uint8Array> = {
    'res/mipmap-xhdpi-v4/ic_launcher.png': icon192,
    'res/mipmap-xxhdpi-v4/ic_launcher.png': icon192,
    'res/mipmap-xxxhdpi-v4/ic_launcher.png': icon512,
  };

  if (
    typeof window !== 'undefined' &&
    window.location.origin.startsWith('http') &&
    window.location.hostname !== 'appassets.androidplatform.net'
  ) {
    const configJson = JSON.stringify({ serverUrl: window.location.origin });
    replacements['assets/www/server-config.json'] = new TextEncoder().encode(configJson);
  }

  const signedApkBytes = await upsertApkEntriesAndSign(baseApkBytes, replacements);

  const exactBuffer = signedApkBytes.buffer.slice(
    signedApkBytes.byteOffset,
    signedApkBytes.byteOffset + signedApkBytes.byteLength
  ) as ArrayBuffer;

  return new Blob([exactBuffer], {
    type: 'application/vnd.android.package-archive',
  });
}
