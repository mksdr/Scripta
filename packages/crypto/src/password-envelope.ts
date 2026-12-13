import {
  ARGON2ID_V1_DEFAULT,
  CURRENT_CRYPTO_VERSION,
  type Argon2idParams,
  type NotePayload,
} from '@scripta/protocol';
import { buildAad } from './aad.ts';
import { decryptAes256Gcm, encryptAes256Gcm } from './aes-gcm.ts';
import { deriveKeyFromPassword, validateArgon2idParams } from './argon2id.ts';
import { decodeBase64Url, encodeBase64Url } from './base64url.ts';
import { deserializePayload, serializePayload } from './core-envelope.ts';
import { ScriptaCryptoError } from './errors.ts';
import { generateNonce, generateSalt } from './random.ts';

export interface EncryptPasswordNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly payload: NotePayload;
  readonly password: string;
  readonly kdfParams?: Argon2idParams;
  readonly saltBytes?: Uint8Array;
  readonly nonceBytes?: Uint8Array;
}

export interface EncryptedPasswordNoteResult {
  readonly cryptoVersion: typeof CURRENT_CRYPTO_VERSION;
  readonly ciphertext: string;
  readonly nonce: string;
  readonly salt: string;
  readonly kdfParams: Argon2idParams;
}

export async function encryptPasswordModeNote(
  input: EncryptPasswordNoteInput,
): Promise<EncryptedPasswordNoteResult> {
  const plaintext = serializePayload(input.payload);
  const kdfParams = validateArgon2idParams(input.kdfParams ?? ARGON2ID_V1_DEFAULT);
  const saltBytes = input.saltBytes ?? generateSalt();
  const nonceBytes = input.nonceBytes ?? generateNonce();

  const derivedKey = await deriveKeyFromPassword({
    password: input.password,
    salt: saltBytes,
    params: kdfParams,
  });

  try {
    const aad = buildAad({
      cryptoVersion: CURRENT_CRYPTO_VERSION,
      encryptionMode: 'password',
      noteId: input.noteId,
      slug: input.slug,
      kdfParams,
      salt: saltBytes,
    });

    const ciphertextBytes = await encryptAes256Gcm({
      key: derivedKey,
      nonce: nonceBytes,
      plaintext,
      aad,
    });

    return {
      cryptoVersion: CURRENT_CRYPTO_VERSION,
      ciphertext: encodeBase64Url(ciphertextBytes),
      nonce: encodeBase64Url(nonceBytes),
      salt: encodeBase64Url(saltBytes),
      kdfParams,
    };
  } finally {
    derivedKey.fill(0);
  }
}

export interface DecryptPasswordNoteInput {
  readonly noteId: string;
  readonly slug: string;
  readonly cryptoVersion: number;
  readonly ciphertext: string;
  readonly nonce: string;
  readonly salt: string;
  readonly kdfParams: unknown;
  readonly password: string;
}

export async function decryptPasswordModeNote(
  input: DecryptPasswordNoteInput,
): Promise<NotePayload> {
  if (input.cryptoVersion !== CURRENT_CRYPTO_VERSION) {
    throw new ScriptaCryptoError(
      'UNSUPPORTED_VERSION',
      `Unsupported crypto version: ${input.cryptoVersion}`,
    );
  }

  const kdfParams = validateArgon2idParams(input.kdfParams);
  const saltBytes = decodeBase64Url(input.salt);
  const nonceBytes = decodeBase64Url(input.nonce);
  const ciphertextBytes = decodeBase64Url(input.ciphertext);

  const derivedKey = await deriveKeyFromPassword({
    password: input.password,
    salt: saltBytes,
    params: kdfParams,
  });

  try {
    const aad = buildAad({
      cryptoVersion: CURRENT_CRYPTO_VERSION,
      encryptionMode: 'password',
      noteId: input.noteId,
      slug: input.slug,
      kdfParams,
      salt: saltBytes,
    });

    const plaintext = await decryptAes256Gcm({
      key: derivedKey,
      nonce: nonceBytes,
      ciphertext: ciphertextBytes,
      aad,
    });

    return deserializePayload(plaintext);
  } finally {
    derivedKey.fill(0);
  }
}
