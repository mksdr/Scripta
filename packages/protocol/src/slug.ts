import { z } from 'zod';
import { RESERVED_SLUGS_SET, SLUG_MAX_LENGTH, SLUG_MIN_LENGTH } from './constants.ts';

export const SLUG_REGEX = /^[a-z0-9_-]{3,64}$/;

/**
 * Case-insensitive normalization: ONLY ASCII uppercase is folded to lowercase.
 * Never strips slashes, dots, whitespace, or percent-encodings, preventing
 * path normalization bypasses (e.g. "api/", "../api", "%61pi").
 */
export function normalizeSlug(raw: string): string {
  return raw.toLowerCase();
}

export function isReservedSlug(
  normalizedSlug: string,
  additionalReserved?: ReadonlySet<string>,
): boolean {
  if (RESERVED_SLUGS_SET.has(normalizedSlug)) {
    return true;
  }
  if (additionalReserved?.has(normalizedSlug)) {
    return true;
  }
  return false;
}

export type SlugValidationResult =
  | { readonly ok: true; readonly slug: string }
  | {
      readonly ok: false;
      readonly code: 'INVALID_SLUG' | 'RESERVED_SLUG';
      readonly message: string;
    };

export function validateSlug(
  raw: string,
  additionalReserved?: ReadonlySet<string>,
): SlugValidationResult {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      code: 'INVALID_SLUG',
      message: 'Slug must be a string.',
    };
  }

  // Reject non-ASCII or control chars before case-folding to avoid Unicode fold surprises (e.g. Kelvin K)
  if (!/^[\x20-\x7E]+$/.test(raw)) {
    return {
      ok: false,
      code: 'INVALID_SLUG',
      message: 'Slug must contain only ASCII lowercase letters, numbers, hyphens, or underscores.',
    };
  }

  const normalized = normalizeSlug(raw);

  if (isReservedSlug(normalized, additionalReserved)) {
    return {
      ok: false,
      code: 'RESERVED_SLUG',
      message: `The path "${normalized}" is reserved by the system.`,
    };
  }

  if (normalized.length < SLUG_MIN_LENGTH || normalized.length > SLUG_MAX_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_SLUG',
      message: `Slug must be between ${SLUG_MIN_LENGTH} and ${SLUG_MAX_LENGTH} characters.`,
    };
  }

  if (!SLUG_REGEX.test(normalized)) {
    return {
      ok: false,
      code: 'INVALID_SLUG',
      message:
        'Slug may only contain ASCII letters (a-z), digits (0-9), hyphens (-), and underscores (_). Nested paths are not supported.',
    };
  }

  return { ok: true, slug: normalized };
}

export const slugSchema = z.string().transform((value, ctx) => {
  const result = validateSlug(value);
  if (!result.ok) {
    ctx.addIssue({
      code: 'custom',
      message: result.message,
      params: { errorCode: result.code },
    });
    return z.NEVER;
  }
  return result.slug;
});

/**
 * Schema for report target slugs — allows reporting reserved/arbitrary length slugs?
 * No, valid note slugs only (3-64 chars matching slug syntax, non-reserved).
 */
export const reportableSlugSchema = slugSchema;
