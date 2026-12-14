import {
  AES_KEY_BYTES,
  AES_NONCE_BYTES,
  AES_TAG_BITS,
  MIN_CIPHERTEXT_BYTES,
} from '@scripta/protocol';
import { ScriptaCryptoError } from './errors.ts';

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export interface AesGcmEncryptInput {
  readonly key: Uint8Array;
  readonly nonce: Uint8Array;
  readonly plaintext: Uint8Array;
  readonly aad: Uint8Array;
}

export interface AesGcmDecryptInput {
  readonly key: Uint8Array;
  readonly nonce: Uint8Array;
  readonly ciphertext: Uint8Array;
  readonly aad: Uint8Array;
}

async function importAesKey(key: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  if (key.byteLength !== AES_KEY_BYTES) {
    throw new ScriptaCryptoError(
      'INVALID_KEY_LENGTH',
      `AES-256-GCM key must be exactly ${AES_KEY_BYTES} bytes.`,
    );
  }
  return crypto.subtle.importKey('raw', toBufferSource(key), { name: 'AES-GCM' }, false, [usage]);
}

export async function encryptAes256Gcm(input: AesGcmEncryptInput): Promise<Uint8Array> {
  if (input.nonce.byteLength !== AES_NONCE_BYTES) {
    throw new ScriptaCryptoError(
      'INVALID_NONCE_LENGTH',
      `AES-256-GCM nonce must be exactly ${AES_NONCE_BYTES} bytes.`,
    );
  }

  const cryptoKey = await importAesKey(input.key, 'encrypt');
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toBufferSource(input.nonce),
      additionalData: toBufferSource(input.aad),
      tagLength: AES_TAG_BITS,
    },
    cryptoKey,
    toBufferSource(input.plaintext),
  );

  return new Uint8Array(encrypted);
}

export async function decryptAes256Gcm(input: AesGcmDecryptInput): Promise<Uint8Array> {
  if (input.nonce.byteLength !== AES_NONCE_BYTES) {
    throw new ScriptaCryptoError(
      'INVALID_NONCE_LENGTH',
      `AES-256-GCM nonce must be exactly ${AES_NONCE_BYTES} bytes.`,
    );
  }

  if (input.ciphertext.byteLength < MIN_CIPHERTEXT_BYTES) {
    throw new ScriptaCryptoError('DECRYPTION_FAILED', 'Ciphertext authentication failed.');
  }

  const cryptoKey = await importAesKey(input.key, 'decrypt');
  try {
    const decrypted = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toBufferSource(input.nonce),
        additionalData: toBufferSource(input.aad),
        tagLength: AES_TAG_BITS,
      },
      cryptoKey,
      toBufferSource(input.ciphertext),
    );
    return new Uint8Array(decrypted);
  } catch {
    throw new ScriptaCryptoError(
      'DECRYPTION_FAILED',
      'Decryption failed. The key/password is incorrect or the ciphertext/metadata was tampered with.',
    );
  }
}
