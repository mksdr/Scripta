import {
  AES_KEY_BYTES,
  AES_NONCE_BYTES,
  KDF_SALT_BYTES,
  RANDOM_SLUG_ALPHABET,
  RANDOM_SLUG_LENGTH,
} from '@scripta/protocol';

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function generateUuidV4(): string {
  return crypto.randomUUID().toLowerCase();
}

export function generateEncryptionKey(): Uint8Array {
  return randomBytes(AES_KEY_BYTES);
}

export function generateNonce(): Uint8Array {
  return randomBytes(AES_NONCE_BYTES);
}

export function generateSalt(): Uint8Array {
  return randomBytes(KDF_SALT_BYTES);
}

/**
 * Generates a cryptographically secure random slug using unbiased rejection sampling.
 * Default: 26 characters from 36-char lowercase alphanumeric alphabet (~134.4 bits entropy >= 128 bits).
 */
export function generateRandomSlug(length: number = RANDOM_SLUG_LENGTH): string {
  const alphabetLen = RANDOM_SLUG_ALPHABET.length; // 36
  // Largest multiple of 36 less than 256 is 252 (7 * 36) -> rejection threshold avoids modulo bias
  const limit = Math.floor(256 / alphabetLen) * alphabetLen;
  let result = '';
  const buf = new Uint8Array(length * 2);

  while (result.length < length) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && result.length < length; i += 1) {
      const byte = buf[i]!;
      if (byte < limit) {
        result += RANDOM_SLUG_ALPHABET[byte % alphabetLen]!;
      }
    }
  }

  return result;
}
