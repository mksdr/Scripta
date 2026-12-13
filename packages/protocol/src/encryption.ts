import { z } from 'zod';
import {
  ARGON2ID_V1_BOUNDS,
  CURRENT_CRYPTO_VERSION,
  KDF_SALT_BYTES,
  AES_NONCE_BYTES,
  MANAGEMENT_TOKEN_HASH_BYTES,
  MIN_CIPHERTEXT_BYTES,
  MAX_CIPHERTEXT_BYTES,
} from './constants.ts';

export const encryptionModeSchema = z.enum(['public', 'password', 'key']);
export type EncryptionMode = z.infer<typeof encryptionModeSchema>;

export const ENCRYPTION_MODE_CODE = {
  public: 1,
  password: 2,
  key: 3,
} as const satisfies Record<EncryptionMode, number>;

export type EncryptionModeCode = (typeof ENCRYPTION_MODE_CODE)[EncryptionMode];

export function encryptionModeFromCode(code: number): EncryptionMode | null {
  switch (code) {
    case 1:
      return 'public';
    case 2:
      return 'password';
    case 3:
      return 'key';
    default:
      return null;
  }
}

export const cryptoVersionSchema = z.literal(CURRENT_CRYPTO_VERSION);
export type CryptoVersion = z.infer<typeof cryptoVersionSchema>;

export const UUID_V4_OR_CANONICAL_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const uuidSchema = z
  .string()
  .regex(UUID_V4_OR_CANONICAL_REGEX, 'Must be a canonical lowercase UUID.');

/**
 * RFC 4648 Section 5 Base64URL without padding ('=').
 * Length mod 4 === 1 is impossible for valid Base64URL encodings.
 */
export const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;

export function isValidBase64UrlString(value: string): boolean {
  if (value.length === 0 || value.length % 4 === 1) {
    return false;
  }
  return BASE64URL_REGEX.test(value);
}

export function base64UrlDecodedByteLength(value: string): number {
  return Math.floor((value.length * 3) / 4);
}

export function base64UrlWithExactBytes(expectedBytes: number, fieldName: string) {
  return z
    .string()
    .refine(isValidBase64UrlString, {
      message: `${fieldName} must be valid unpadded Base64URL.`,
    })
    .refine((value) => base64UrlDecodedByteLength(value) === expectedBytes, {
      message: `${fieldName} must decode to exactly ${expectedBytes} bytes.`,
    });
}

export const nonceBase64UrlSchema = base64UrlWithExactBytes(AES_NONCE_BYTES, 'nonce');
export const saltBase64UrlSchema = base64UrlWithExactBytes(KDF_SALT_BYTES, 'salt');
export const managementTokenHashBase64UrlSchema = base64UrlWithExactBytes(
  MANAGEMENT_TOKEN_HASH_BYTES,
  'managementTokenHash',
);

export const ciphertextBase64UrlSchema = z
  .string()
  .refine(isValidBase64UrlString, {
    message: 'ciphertext must be valid unpadded Base64URL.',
  })
  .refine(
    (value) => {
      const byteLen = base64UrlDecodedByteLength(value);
      return byteLen >= MIN_CIPHERTEXT_BYTES && byteLen <= MAX_CIPHERTEXT_BYTES;
    },
    {
      message: `ciphertext decoded size must be between ${MIN_CIPHERTEXT_BYTES} and ${MAX_CIPHERTEXT_BYTES} bytes.`,
    },
  );

export const argon2idParamsSchema = z
  .object({
    algorithm: z.literal('argon2id'),
    memoryKiB: z
      .number()
      .int()
      .min(ARGON2ID_V1_BOUNDS.minMemoryKiB)
      .max(ARGON2ID_V1_BOUNDS.maxMemoryKiB),
    iterations: z
      .number()
      .int()
      .min(ARGON2ID_V1_BOUNDS.minIterations)
      .max(ARGON2ID_V1_BOUNDS.maxIterations),
    parallelism: z
      .number()
      .int()
      .min(ARGON2ID_V1_BOUNDS.minParallelism)
      .max(ARGON2ID_V1_BOUNDS.maxParallelism),
    hashLength: z.literal(ARGON2ID_V1_BOUNDS.hashLength),
  })
  .strict()
  .refine(
    (params) =>
      params.memoryKiB * params.iterations <= ARGON2ID_V1_BOUNDS.maxMemoryIterationsProduct,
    {
      message: `Argon2id work factor (memoryKiB * iterations) exceeds safe ceiling (${ARGON2ID_V1_BOUNDS.maxMemoryIterationsProduct}).`,
    },
  );

export type Argon2idParams = z.infer<typeof argon2idParamsSchema>;
