import { CURRENT_CRYPTO_VERSION, notePayloadSchema, type NotePayload } from '@scripta/protocol';
import { buildAad } from './aad.ts';
import { decryptAes256Gcm, encryptAes256Gcm } from './aes-gcm.ts';
import { decodeBase64Url, encodeBase64Url } from './base64url.ts';
import { ScriptaCryptoError } from './errors.ts';
import { generateEncryptionKey, generateNonce } from './random.ts';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

export function serializePayload(payload: NotePayload): Uint8Array {
  const parsed = notePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ScriptaCryptoError(
      'INVALID_PAYLOAD',
      parsed.error.issues[0]?.message ?? 'Invalid note payload.',
    );
  }
  return textEncoder.encode(JSON.stringify(parsed.data));
}

export function deserializePayload(plaintextBytes: Uint8Array): NotePayload {
  let rawJson: string;
  try {
    rawJson = textDecoder.decode(plaintextBytes);
  } catch {
    throw new ScriptaCryptoError('INVALID_PAYLOAD', 'Decrypted payload is not valid UTF-8.');
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawJson);
  } catch {
    throw new ScriptaCryptoError('INVALID_PAYLOAD', 'Decrypted payload is not valid JSON.');
  }

  const validated = notePayloadSchema.safeParse(parsedUnknown);
  if (!validated.success) {
    throw new ScriptaCryptoError('INVALID_PAYLOAD', 'Decrypted payload failed schema validation.');
  }
  return validated.data;
}

export interface EncryptKeyNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly payload: NotePayload;
  readonly keyBytes?: Uint8Array;
  readonly nonceBytes?: Uint8Array;
}

export interface EncryptedKeyNoteResult {
  readonly cryptoVersion: typeof CURRENT_CRYPTO_VERSION;
  readonly key: string;
  readonly ciphertext: string;
  readonly nonce: string;
}

export async function encryptKeyModeNote(
  input: EncryptKeyNoteInput,
): Promise<EncryptedKeyNoteResult> {
  const plaintext = serializePayload(input.payload);
  const keyBytes = input.keyBytes ?? generateEncryptionKey();
  const nonceBytes = input.nonceBytes ?? generateNonce();
  const aad = buildAad({
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    encryptionMode: 'key',
    noteId: input.noteId,
    slug: input.slug,
  });

  const ciphertextBytes = await encryptAes256Gcm({
    key: keyBytes,
    nonce: nonceBytes,
    plaintext,
    aad,
  });

  return {
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    key: encodeBase64Url(keyBytes),
    ciphertext: encodeBase64Url(ciphertextBytes),
    nonce: encodeBase64Url(nonceBytes),
  };
}

export interface DecryptKeyNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly cryptoVersion: number;
  readonly ciphertext: string;
  readonly nonce: string;
  readonly key: string;
}

export async function decryptKeyModeNote(input: DecryptKeyNoteInput): Promise<NotePayload> {
  if (input.cryptoVersion !== CURRENT_CRYPTO_VERSION) {
    throw new ScriptaCryptoError(
      'UNSUPPORTED_VERSION',
      `Unsupported crypto version: ${input.cryptoVersion}`,
    );
  }

  const keyBytes = decodeBase64Url(input.key);
  const nonceBytes = decodeBase64Url(input.nonce);
  const ciphertextBytes = decodeBase64Url(input.ciphertext);

  const aad = buildAad({
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    encryptionMode: 'key',
    noteId: input.noteId,
    slug: input.slug,
  });

  try {
    const plaintext = await decryptAes256Gcm({
      key: keyBytes,
      nonce: nonceBytes,
      ciphertext: ciphertextBytes,
      aad,
    });
    return deserializePayload(plaintext);
  } finally {
    keyBytes.fill(0);
  }
}

export interface EncryptPublicNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly keyVersion: number;
  readonly keyBytes: Uint8Array;
  readonly payload: NotePayload;
  readonly nonceBytes?: Uint8Array;
}

export interface EncryptedPublicNoteResult {
  readonly cryptoVersion: typeof CURRENT_CRYPTO_VERSION;
  readonly keyVersion: number;
  readonly ciphertextBytes: Uint8Array;
  readonly nonceBytes: Uint8Array;
}

export async function encryptPublicModeNote(
  input: EncryptPublicNoteInput,
): Promise<EncryptedPublicNoteResult> {
  const plaintext = serializePayload(input.payload);
  const nonceBytes = input.nonceBytes ?? generateNonce();
  const aad = buildAad({
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    encryptionMode: 'public',
    noteId: input.noteId,
    slug: input.slug,
    keyVersion: input.keyVersion,
  });

  const ciphertextBytes = await encryptAes256Gcm({
    key: input.keyBytes,
    nonce: nonceBytes,
    plaintext,
    aad,
  });

  return {
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    keyVersion: input.keyVersion,
    ciphertextBytes,
    nonceBytes,
  };
}

export interface DecryptPublicNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly cryptoVersion: number;
  readonly keyVersion: number;
  readonly keyBytes: Uint8Array;
  readonly ciphertextBytes: Uint8Array;
  readonly nonceBytes: Uint8Array;
}

export async function decryptPublicModeNote(input: DecryptPublicNoteInput): Promise<NotePayload> {
  if (input.cryptoVersion !== CURRENT_CRYPTO_VERSION) {
    throw new ScriptaCryptoError(
      'UNSUPPORTED_VERSION',
      `Unsupported crypto version: ${input.cryptoVersion}`,
    );
  }

  const aad = buildAad({
    cryptoVersion: CURRENT_CRYPTO_VERSION,
    encryptionMode: 'public',
    noteId: input.noteId,
    slug: input.slug,
    keyVersion: input.keyVersion,
  });

  const plaintext = await decryptAes256Gcm({
    key: input.keyBytes,
    nonce: input.nonceBytes,
    ciphertext: input.ciphertextBytes,
    aad,
  });
  return deserializePayload(plaintext);
}
