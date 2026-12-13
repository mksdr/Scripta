import {
  ENCRYPTION_MODE_CODE,
  KDF_SALT_BYTES,
  type Argon2idParams,
  type CryptoVersion,
  type EncryptionMode,
} from '@scripta/protocol';
import { ScriptaCryptoError } from './errors.ts';

const textEncoder = new TextEncoder();

/** ASCII "scripta-aad" (11 bytes) domain separation prefix */
const AAD_MAGIC = textEncoder.encode('scripta-aad');

const KDF_ID_ARGON2ID = 1;

export type AadInput =
  | {
      readonly cryptoVersion: CryptoVersion;
      readonly encryptionMode: 'public';
      readonly noteId: string;
      readonly slug: string;
      readonly keyVersion: number;
    }
  | {
      readonly cryptoVersion: CryptoVersion;
      readonly encryptionMode: 'password';
      readonly noteId: string;
      readonly slug: string;
      readonly kdfParams: Argon2idParams;
      readonly salt: Uint8Array;
    }
  | {
      readonly cryptoVersion: CryptoVersion;
      readonly encryptionMode: 'key';
      readonly noteId: string;
      readonly slug: string;
    };

/**
 * Builds canonical, unambiguous binary Additional Authenticated Data (AAD) for AES-256-GCM.
 *
 * Binary layout (big-endian integers, length-prefixed strings/bytes):
 *   magic          : 11 bytes  ("scripta-aad")
 *   cryptoVersion  : uint16 BE (0x0001)
 *   modeCode       : uint8     (1=public, 2=password, 3=key)
 *   noteIdLen      : uint16 BE
 *   noteId         : UTF-8 bytes (canonical lowercase UUID)
 *   slugLen        : uint16 BE
 *   slug           : UTF-8 bytes (normalized lowercase slug)
 *   modeContext    :
 *     - public   (1): uint16 BE keyVersion
 *     - password (2): uint8 kdfId(1) || uint32 BE memoryKiB || uint32 BE iterations
 *                     || uint8 parallelism || uint16 BE saltLen || salt bytes
 *     - key      (3): uint8 0x00
 */
export function buildAad(input: AadInput): Uint8Array {
  if (input.cryptoVersion !== 1) {
    throw new ScriptaCryptoError(
      'UNSUPPORTED_VERSION',
      `Unsupported crypto version: ${String(input.cryptoVersion)}`,
    );
  }

  const noteIdBytes = textEncoder.encode(input.noteId);
  const slugBytes = textEncoder.encode(input.slug);
  const modeCode = ENCRYPTION_MODE_CODE[input.encryptionMode as EncryptionMode];

  let contextSize = 0;
  if (input.encryptionMode === 'public') {
    if (!Number.isInteger(input.keyVersion) || input.keyVersion < 1 || input.keyVersion > 65535) {
      throw new ScriptaCryptoError('INVALID_KEY_LENGTH', 'Invalid public key version.');
    }
    contextSize = 2;
  } else if (input.encryptionMode === 'password') {
    if (input.salt.byteLength !== KDF_SALT_BYTES) {
      throw new ScriptaCryptoError(
        'INVALID_SALT_LENGTH',
        `Salt must be exactly ${KDF_SALT_BYTES} bytes.`,
      );
    }
    contextSize = 1 + 4 + 4 + 1 + 2 + input.salt.byteLength;
  } else {
    contextSize = 1;
  }

  const totalLen =
    AAD_MAGIC.byteLength +
    2 + // cryptoVersion
    1 + // modeCode
    2 +
    noteIdBytes.byteLength +
    2 +
    slugBytes.byteLength +
    contextSize;

  const buffer = new ArrayBuffer(totalLen);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let offset = 0;
  bytes.set(AAD_MAGIC, offset);
  offset += AAD_MAGIC.byteLength;

  view.setUint16(offset, input.cryptoVersion, false);
  offset += 2;

  view.setUint8(offset, modeCode);
  offset += 1;

  view.setUint16(offset, noteIdBytes.byteLength, false);
  offset += 2;
  bytes.set(noteIdBytes, offset);
  offset += noteIdBytes.byteLength;

  view.setUint16(offset, slugBytes.byteLength, false);
  offset += 2;
  bytes.set(slugBytes, offset);
  offset += slugBytes.byteLength;

  if (input.encryptionMode === 'public') {
    view.setUint16(offset, input.keyVersion, false);
    offset += 2;
  } else if (input.encryptionMode === 'password') {
    view.setUint8(offset, KDF_ID_ARGON2ID);
    offset += 1;
    view.setUint32(offset, input.kdfParams.memoryKiB, false);
    offset += 4;
    view.setUint32(offset, input.kdfParams.iterations, false);
    offset += 4;
    view.setUint8(offset, input.kdfParams.parallelism);
    offset += 1;
    view.setUint16(offset, input.salt.byteLength, false);
    offset += 2;
    bytes.set(input.salt, offset);
    offset += input.salt.byteLength;
  } else {
    view.setUint8(offset, 0);
    offset += 1;
  }

  return bytes;
}
