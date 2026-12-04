import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const MAX_RAW_BYTES = 16 * 1024 * 1024;
const hash = bytes => bytesToHex(sha256(bytes));

export function packStoredText(raw, level = 1) {
  const bytes = strToU8(raw);
  if (bytes.length > MAX_RAW_BYTES) return null;
  const compressed = gzipSync(bytes, { level, mtime: 0 });
  let binary = '';
  for (let i = 0; i < compressed.length; i += 8192)
    binary += String.fromCharCode(...compressed.subarray(i, i + 8192));
  return { bytes: bytes.length, checksum: hash(bytes), payload: btoa(binary) };
}

export function unpackStoredText(envelope, errorCode) {
  const invalid = () => Object.assign(new Error('Saved ROOK data could not be decoded.'), { code: errorCode });
  try {
    const { bytes: length, checksum, payload } = envelope;
    if (!Number.isSafeInteger(length) || length < 1 || length > MAX_RAW_BYTES || typeof payload !== 'string')
      throw invalid();
    const packed = Uint8Array.from(atob(payload), c => c.charCodeAt(0));
    if (packed.length < 18 || new DataView(packed.buffer).getUint32(packed.length - 4, true) !== length)
      throw invalid();
    const bytes = gunzipSync(packed, { out: new Uint8Array(length) });
    if (hash(bytes) !== checksum) throw invalid();
    return strFromU8(bytes);
  } catch { throw invalid(); }
}
