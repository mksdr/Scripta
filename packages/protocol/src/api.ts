import { z } from 'zod';
import {
  ABUSE_REPORT_REASONS,
  EXPIRATION_PRESETS,
  EXPIRATION_PRESET_SECONDS,
  MAX_REPORT_DETAILS_LENGTH,
  MAX_RETENTION_SECONDS,
  type ExpirationPreset,
} from './constants.ts';
import {
  argon2idParamsSchema,
  ciphertextBase64UrlSchema,
  cryptoVersionSchema,
  managementTokenHashBase64UrlSchema,
  nonceBase64UrlSchema,
  saltBase64UrlSchema,
  uuidSchema,
} from './encryption.ts';
import { notePayloadSchema } from './payload.ts';
import { reportableSlugSchema, slugSchema } from './slug.ts';

export const expirationPresetSchema = z.enum(EXPIRATION_PRESETS);

export function computeExpiresAt(preset: ExpirationPreset, now: Date = new Date()): Date {
  const seconds = EXPIRATION_PRESET_SECONDS[preset];
  return new Date(now.getTime() + seconds * 1_000);
}

export function isWithinMaxRetention(expiresAt: Date, referenceTime: Date = new Date()): boolean {
  const deltaMs = expiresAt.getTime() - referenceTime.getTime();
  return deltaMs > 0 && deltaMs <= MAX_RETENTION_SECONDS * 1_000;
}

export const revisionSchema = z.number().int().positive();

const createPublicNoteRequestSchema = z
  .object({
    id: uuidSchema.optional(),
    slug: slugSchema.optional(),
    encryptionMode: z.literal('public'),
    expiresIn: expirationPresetSchema,
    managementTokenHash: managementTokenHashBase64UrlSchema,
    payload: notePayloadSchema,
  })
  .strict();

const createPasswordNoteRequestSchema = z
  .object({
    id: uuidSchema,
    slug: slugSchema,
    encryptionMode: z.literal('password'),
    cryptoVersion: cryptoVersionSchema,
    expiresIn: expirationPresetSchema,
    managementTokenHash: managementTokenHashBase64UrlSchema,
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
    salt: saltBase64UrlSchema,
    kdfParams: argon2idParamsSchema,
  })
  .strict();

const createKeyNoteRequestSchema = z
  .object({
    id: uuidSchema,
    slug: slugSchema,
    encryptionMode: z.literal('key'),
    cryptoVersion: cryptoVersionSchema,
    expiresIn: expirationPresetSchema,
    managementTokenHash: managementTokenHashBase64UrlSchema,
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
  })
  .strict();

export const createNoteRequestSchema = z.discriminatedUnion('encryptionMode', [
  createPublicNoteRequestSchema,
  createPasswordNoteRequestSchema,
  createKeyNoteRequestSchema,
]);

export type CreateNoteRequest = z.infer<typeof createNoteRequestSchema>;

const noteMetaResponseFields = {
  id: uuidSchema,
  slug: slugSchema,
  cryptoVersion: cryptoVersionSchema,
  revision: revisionSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
};

export const createNoteResponseSchema = z
  .object({
    ...noteMetaResponseFields,
    encryptionMode: z.enum(['public', 'password', 'key']),
  })
  .strict();

export type CreateNoteResponse = z.infer<typeof createNoteResponseSchema>;

export const getPublicNoteResponseSchema = z
  .object({
    ...noteMetaResponseFields,
    encryptionMode: z.literal('public'),
    payload: notePayloadSchema,
  })
  .strict();

export const getPasswordNoteResponseSchema = z
  .object({
    ...noteMetaResponseFields,
    encryptionMode: z.literal('password'),
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
    salt: saltBase64UrlSchema,
    kdfParams: argon2idParamsSchema,
  })
  .strict();

export const getKeyNoteResponseSchema = z
  .object({
    ...noteMetaResponseFields,
    encryptionMode: z.literal('key'),
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
  })
  .strict();

export const getNoteResponseSchema = z.discriminatedUnion('encryptionMode', [
  getPublicNoteResponseSchema,
  getPasswordNoteResponseSchema,
  getKeyNoteResponseSchema,
]);

export type GetNoteResponse = z.infer<typeof getNoteResponseSchema>;
export type GetPublicNoteResponse = z.infer<typeof getPublicNoteResponseSchema>;
export type GetPasswordNoteResponse = z.infer<typeof getPasswordNoteResponseSchema>;
export type GetKeyNoteResponse = z.infer<typeof getKeyNoteResponseSchema>;

const updatePublicNoteRequestSchema = z
  .object({
    expectedRevision: revisionSchema,
    encryptionMode: z.literal('public'),
    expiresIn: expirationPresetSchema.optional(),
    payload: notePayloadSchema,
  })
  .strict();

const updatePasswordNoteRequestSchema = z
  .object({
    expectedRevision: revisionSchema,
    encryptionMode: z.literal('password'),
    cryptoVersion: cryptoVersionSchema,
    expiresIn: expirationPresetSchema.optional(),
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
    salt: saltBase64UrlSchema,
    kdfParams: argon2idParamsSchema,
  })
  .strict();

const updateKeyNoteRequestSchema = z
  .object({
    expectedRevision: revisionSchema,
    encryptionMode: z.literal('key'),
    cryptoVersion: cryptoVersionSchema,
    expiresIn: expirationPresetSchema.optional(),
    ciphertext: ciphertextBase64UrlSchema,
    nonce: nonceBase64UrlSchema,
  })
  .strict();

export const updateNoteRequestSchema = z.discriminatedUnion('encryptionMode', [
  updatePublicNoteRequestSchema,
  updatePasswordNoteRequestSchema,
  updateKeyNoteRequestSchema,
]);

export type UpdateNoteRequest = z.infer<typeof updateNoteRequestSchema>;

export const updateNoteResponseSchema = createNoteResponseSchema;
export type UpdateNoteResponse = z.infer<typeof updateNoteResponseSchema>;

export const updateSettingsRequestSchema = z
  .object({
    expectedRevision: revisionSchema,
    expiresIn: expirationPresetSchema,
  })
  .strict();

export type UpdateSettingsRequest = z.infer<typeof updateSettingsRequestSchema>;

export const updateSettingsResponseSchema = z
  .object({
    id: uuidSchema,
    slug: slugSchema,
    revision: revisionSchema,
    updatedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
  })
  .strict();

export type UpdateSettingsResponse = z.infer<typeof updateSettingsResponseSchema>;

export const rotateTokenRequestSchema = z
  .object({
    expectedRevision: revisionSchema,
    newManagementTokenHash: managementTokenHashBase64UrlSchema,
  })
  .strict();

export type RotateTokenRequest = z.infer<typeof rotateTokenRequestSchema>;

export const rotateTokenResponseSchema = z
  .object({
    id: uuidSchema,
    slug: slugSchema,
    revision: revisionSchema,
    updatedAt: z.string().datetime(),
  })
  .strict();

export type RotateTokenResponse = z.infer<typeof rotateTokenResponseSchema>;

export const createReportRequestSchema = z
  .object({
    slug: reportableSlugSchema,
    reason: z.enum(ABUSE_REPORT_REASONS),
    details: z.string().trim().max(MAX_REPORT_DETAILS_LENGTH).optional(),
  })
  .strict();

export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;

export const createReportResponseSchema = z
  .object({
    id: uuidSchema,
    status: z.literal('received'),
    createdAt: z.string().datetime(),
  })
  .strict();

export type CreateReportResponse = z.infer<typeof createReportResponseSchema>;

export const healthResponseSchema = z
  .object({
    status: z.enum(['ok', 'degraded']),
    database: z.enum(['ok', 'error']),
    readOnly: z.boolean(),
    timestamp: z.string().datetime(),
  })
  .strict();

export type HealthResponse = z.infer<typeof healthResponseSchema>;
