import { ScriptaCryptoError } from './errors.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const DECODE_TABLE = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) {
  DECODE_TABLE[ALPHABET.charCodeAt(i)] = i;
}

/**
 * Encodes bytes to RFC 4648 Section 5 Base64URL without '=' padding.
 */
export function encodeBase64Url(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) {
    return '';
  }

  let output = '';
  let i = 0;

  while (i + 2 < len) {
    const b0 = bytes[i++]!;
    const b1 = bytes[i++]!;
    const b2 = bytes[i++]!;
    output +=
      ALPHABET[(b0 >> 2) & 0x3f]! +
      ALPHABET[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0f)]! +
      ALPHABET[((b1 & 0x0f) << 2) | ((b2 >> 6) & 0x03)]! +
      ALPHABET[b2 & 0x3f]!;
  }

  const remaining = len - i;
  if (remaining === 1) {
    const b0 = bytes[i]!;
    output += ALPHABET[(b0 >> 2) & 0x3f]! + ALPHABET[(b0 & 0x03) << 4]!;
  } else if (remaining === 2) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1]!;
    output +=
      ALPHABET[(b0 >> 2) & 0x3f]! +
      ALPHABET[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0f)]! +
      ALPHABET[(b1 & 0x0f) << 2]!;
  }

  return output;
}

/**
 * Strictly decodes RFC 4648 Section 5 unpadded Base64URL.
 * Rejects padding ('='), whitespace, non-alphabet characters, impossible lengths,
 * and non-canonical trailing padding bits (RFC 4648 Section 3.5).
 */
export function decodeBase64Url(input: string): Uint8Array {
  if (typeof input !== 'string') {
    throw new ScriptaCryptoError('INVALID_BASE64URL', 'Base64URL input must be a string.');
  }

  const len = input.length;
  if (len === 0) {
    return new Uint8Array(0);
  }

  const rem = len % 4;
  if (rem === 1) {
    throw new ScriptaCryptoError('INVALID_BASE64URL', 'Invalid Base64URL length.');
  }

  const outLen = Math.floor((len * 3) / 4);
  const output = new Uint8Array(outLen);

  let inIdx = 0;
  let outIdx = 0;
  const fullGroupsEnd = len - rem;

  while (inIdx < fullGroupsEnd) {
    const v0 = lookupChar(input, inIdx++);
    const v1 = lookupChar(input, inIdx++);
    const v2 = lookupChar(input, inIdx++);
    const v3 = lookupChar(input, inIdx++);

    output[outIdx++] = (v0 << 2) | (v1 >> 4);
    output[outIdx++] = ((v1 & 0x0f) << 4) | (v2 >> 2);
    output[outIdx++] = ((v2 & 0x03) << 6) | v3;
  }

  if (rem === 2) {
    const v0 = lookupChar(input, inIdx++);
    const v1 = lookupChar(input, inIdx++);
    if ((v1 & 0x0f) !== 0) {
      throw new ScriptaCryptoError('INVALID_BASE64URL', 'Non-canonical Base64URL trailing bits.');
    }
    output[outIdx++] = (v0 << 2) | (v1 >> 4);
  } else if (rem === 3) {
    const v0 = lookupChar(input, inIdx++);
    const v1 = lookupChar(input, inIdx++);
    const v2 = lookupChar(input, inIdx++);
    if ((v2 & 0x03) !== 0) {
      throw new ScriptaCryptoError('INVALID_BASE64URL', 'Non-canonical Base64URL trailing bits.');
    }
    output[outIdx++] = (v0 << 2) | (v1 >> 4);
    output[outIdx++] = ((v1 & 0x0f) << 4) | (v2 >> 2);
  }

  return output;
}

function lookupChar(input: string, index: number): number {
  const code = input.charCodeAt(index);
  if (code >= 128) {
    throw new ScriptaCryptoError('INVALID_BASE64URL', 'Invalid Base64URL character.');
  }
  const value = DECODE_TABLE[code]!;
  if (value === -1) {
    throw new ScriptaCryptoError('INVALID_BASE64URL', 'Invalid Base64URL character.');
  }
  return value;
}
