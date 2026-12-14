import { z } from 'zod';
import {
  CURRENT_PAYLOAD_VERSION,
  MAX_PAYLOAD_JSON_BYTES,
  MAX_PLAINTEXT_BYTES,
  MAX_TITLE_LENGTH,
  SUPPORTED_LANGUAGES,
} from './constants.ts';

const textEncoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export const documentFormatSchema = z.enum(['plain', 'markdown', 'code']);
export type DocumentFormat = z.infer<typeof documentFormatSchema>;

export const codeLanguageSchema = z.enum(SUPPORTED_LANGUAGES);

export const notePayloadSchema = z
  .object({
    version: z.literal(CURRENT_PAYLOAD_VERSION),
    title: z.string().max(MAX_TITLE_LENGTH),
    format: documentFormatSchema,
    language: codeLanguageSchema.nullable().optional(),
    content: z.string(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const contentBytes = utf8ByteLength(data.content);
    if (contentBytes > MAX_PLAINTEXT_BYTES) {
      ctx.addIssue({
        code: 'custom',
        path: ['content'],
        message: `Note content exceeds maximum limit of ${MAX_PLAINTEXT_BYTES} UTF-8 bytes (256 KiB).`,
      });
    }

    if (data.format === 'code' && !data.language) {
      ctx.addIssue({
        code: 'custom',
        path: ['language'],
        message: 'A supported programming language is required when format is "code".',
      });
    }

    const totalJsonBytes = utf8ByteLength(JSON.stringify(data));
    if (totalJsonBytes > MAX_PAYLOAD_JSON_BYTES) {
      ctx.addIssue({
        code: 'custom',
        path: ['content'],
        message: `Serialized payload exceeds maximum limit of ${MAX_PAYLOAD_JSON_BYTES} bytes.`,
      });
    }
  });

export type NotePayload = z.infer<typeof notePayloadSchema>;
