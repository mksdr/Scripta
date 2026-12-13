import { describe, expect, it } from 'vitest';
import {
  ARGON2ID_V1_DEFAULT,
  EXPIRATION_PRESETS,
  MAX_PLAINTEXT_BYTES,
  RESERVED_SLUGS,
  SUPPORTED_LANGUAGES,
  argon2idParamsSchema,
  computeExpiresAt,
  createNoteRequestSchema,
  isWithinMaxRetention,
  notePayloadSchema,
  slugSchema,
  utf8ByteLength,
  validateSlug,
} from '../src/index.ts';

describe('@scripta/protocol — slug validation', () => {
  it('accepts valid slugs and normalizes uppercase ASCII to lowercase', () => {
    expect(validateSlug('example')).toEqual({ ok: true, slug: 'example' });
    expect(validateSlug('My-Note_01')).toEqual({ ok: true, slug: 'my-note_01' });
    expect(validateSlug('abc')).toEqual({ ok: true, slug: 'abc' });
    expect(validateSlug('a'.repeat(64))).toEqual({ ok: true, slug: 'a'.repeat(64) });
    expect(slugSchema.parse('Python-Code_2026')).toBe('python-code_2026');
  });

  it('rejects slugs outside length bounds (3..64)', () => {
    expect(validateSlug('')).toMatchObject({ ok: false, code: 'INVALID_SLUG' });
    expect(validateSlug('ab')).toMatchObject({ ok: false, code: 'INVALID_SLUG' });
    expect(validateSlug('a'.repeat(65))).toMatchObject({ ok: false, code: 'INVALID_SLUG' });
  });

  it('rejects all reserved paths regardless of case', () => {
    for (const reserved of RESERVED_SLUGS) {
      expect(validateSlug(reserved)).toMatchObject({ ok: false, code: 'RESERVED_SLUG' });
      expect(validateSlug(reserved.toUpperCase())).toMatchObject({
        ok: false,
        code: 'RESERVED_SLUG',
      });
    }
  });

  it('supports custom additional reserved paths', () => {
    const extra = new Set(['internal-status']);
    expect(validateSlug('internal-status', extra)).toMatchObject({
      ok: false,
      code: 'RESERVED_SLUG',
    });
    expect(validateSlug('normal-note', extra)).toEqual({ ok: true, slug: 'normal-note' });
  });

  it('blocks nested paths, traversal, encoding, whitespace, and non-ASCII bypasses', () => {
    const bypasses = [
      'a/b',
      'api/v1',
      '../api',
      './about',
      'api/',
      ' api',
      'api ',
      'my note',
      'note%2fsub',
      'note?foo=bar',
      'note#frag',
      'note.txt',
      '.hidden',
      '한글슬러그',
      '\u212Aey', // Kelvin sign folds to 'k' in Unicode toLowerCase
    ];
    for (const candidate of bypasses) {
      expect(validateSlug(candidate).ok, `Expected "${candidate}" to be rejected`).toBe(false);
    }
  });
});

describe('@scripta/protocol — payload and UTF-8 byte limits', () => {
  it('validates plain, markdown, and all 19 code languages', () => {
    expect(
      notePayloadSchema.parse({
        version: 1,
        title: 'Plain Note',
        format: 'plain',
        content: 'Hello world',
      }),
    ).toMatchObject({ format: 'plain' });

    expect(
      notePayloadSchema.parse({
        version: 1,
        title: 'MD',
        format: 'markdown',
        content: '# Heading',
      }),
    ).toMatchObject({ format: 'markdown' });

    expect(SUPPORTED_LANGUAGES).toHaveLength(19);
    for (const language of SUPPORTED_LANGUAGES) {
      const parsed = notePayloadSchema.parse({
        version: 1,
        title: `Code (${language})`,
        format: 'code',
        language,
        content: 'x = 1',
      });
      expect(parsed.language).toBe(language);
    }
  });

  it('requires a valid language when format is code', () => {
    const res = notePayloadSchema.safeParse({
      version: 1,
      title: 'Missing lang',
      format: 'code',
      content: 'print(1)',
    });
    expect(res.success).toBe(false);
  });

  it('enforces 256 KiB limit using UTF-8 bytes rather than character count', () => {
    const exactAscii = 'a'.repeat(MAX_PLAINTEXT_BYTES);
    expect(utf8ByteLength(exactAscii)).toBe(MAX_PLAINTEXT_BYTES);
    expect(
      notePayloadSchema.safeParse({
        version: 1,
        title: '',
        format: 'plain',
        content: exactAscii,
      }).success,
    ).toBe(true);

    const overAscii = 'a'.repeat(MAX_PLAINTEXT_BYTES + 1);
    expect(
      notePayloadSchema.safeParse({
        version: 1,
        title: '',
        format: 'plain',
        content: overAscii,
      }).success,
    ).toBe(false);

    // 3-byte UTF-8 Korean character ('가'): 90,000 chars < 262,144 chars, but 270,000 bytes > 262,144 bytes
    const multibyteOver = '가'.repeat(90_000);
    expect(multibyteOver.length).toBeLessThan(MAX_PLAINTEXT_BYTES);
    expect(utf8ByteLength(multibyteOver)).toBe(270_000);
    expect(
      notePayloadSchema.safeParse({
        version: 1,
        title: '',
        format: 'plain',
        content: multibyteOver,
      }).success,
    ).toBe(false);
  });
});

describe('@scripta/protocol — KDF bounds, expiration, and API schemas', () => {
  it('accepts default Argon2id parameters and rejects unsafe or DoS parameters', () => {
    expect(argon2idParamsSchema.safeParse(ARGON2ID_V1_DEFAULT).success).toBe(true);

    // Too weak memory
    expect(
      argon2idParamsSchema.safeParse({ ...ARGON2ID_V1_DEFAULT, memoryKiB: 4096 }).success,
    ).toBe(false);

    // Excessive memory DoS (512 MiB)
    expect(
      argon2idParamsSchema.safeParse({ ...ARGON2ID_V1_DEFAULT, memoryKiB: 524_288 }).success,
    ).toBe(false);

    // Excessive iterations DoS
    expect(argon2idParamsSchema.safeParse({ ...ARGON2ID_V1_DEFAULT, iterations: 50 }).success).toBe(
      false,
    );

    // Combined work factor product > 262,144 (65536 * 5 = 327680)
    expect(
      argon2idParamsSchema.safeParse({
        algorithm: 'argon2id',
        memoryKiB: 65_536,
        iterations: 5,
        parallelism: 1,
        hashLength: 32,
      }).success,
    ).toBe(false);
  });

  it('computes and validates retention bounds', () => {
    const now = new Date('2026-12-13T00:00:00.000Z');
    for (const preset of EXPIRATION_PRESETS) {
      const exp = computeExpiresAt(preset, now);
      expect(isWithinMaxRetention(exp, now)).toBe(true);
    }

    const past = new Date(now.getTime() - 1000);
    expect(isWithinMaxRetention(past, now)).toBe(false);

    const tooFar = new Date(now.getTime() + 366 * 86_400 * 1000);
    expect(isWithinMaxRetention(tooFar, now)).toBe(false);
  });

  it('rejects plaintext payload fields in client-encrypted note creation requests', () => {
    const invalidKeyReq = createNoteRequestSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      slug: 'test-note',
      encryptionMode: 'key',
      cryptoVersion: 1,
      expiresIn: '30d',
      managementTokenHash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA',
      nonce: 'AAAAAAAAAAAAAAAA',
      payload: { version: 1, title: 'Leak', format: 'plain', content: 'secret' },
    });
    expect(invalidKeyReq.success).toBe(false);
  });
});
