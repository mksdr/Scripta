import { describe, expect, it } from 'vitest';
import {
  ARGON2ID_V1_DEFAULT,
  RANDOM_SLUG_LENGTH,
  validateSlug,
  type NotePayload,
} from '@scripta/protocol';
import {
  ScriptaCryptoError,
  buildAad,
  buildManagementUrl,
  buildReadUrl,
  constantTimeEqual,
  decodeBase64Url,
  decryptAes256Gcm,
  decryptKeyModeNote,
  decryptPasswordModeNote,
  decryptPublicModeNote,
  deriveKeyFromPassword,
  encodeBase64Url,
  encryptAes256Gcm,
  encryptKeyModeNote,
  encryptPasswordModeNote,
  encryptPublicModeNote,
  generateEncryptionKey,
  generateManagementToken,
  generateNonce,
  generateRandomSlug,
  generateSalt,
  hashManagementToken,
  parseNoteFragment,
  verifyManagementToken,
} from '../src/index.ts';

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const SAMPLE_PAYLOAD: NotePayload = {
  version: 1,
  title: 'Example',
  format: 'code',
  language: 'python',
  content: "print('Hello, World!')",
};

describe('@scripta/crypto — Base64URL', () => {
  it('round-trips arbitrary byte lengths without padding', () => {
    for (const len of [0, 1, 2, 3, 4, 12, 16, 31, 32, 33, 64]) {
      const data = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) data[i] = (i * 37 + 13) & 0xff;
      const encoded = encodeBase64Url(data);
      expect(encoded).not.toContain('=');
      expect(encoded).not.toContain('+');
      expect(encoded).not.toContain('/');
      expect(decodeBase64Url(encoded)).toEqual(data);
    }
  });

  it('rejects padding, standard base64 chars, invalid length, and non-canonical bits', () => {
    expect(() => decodeBase64Url('AAAA=')).toThrow(ScriptaCryptoError);
    expect(() => decodeBase64Url('AA+A')).toThrow(ScriptaCryptoError);
    expect(() => decodeBase64Url('AA/A')).toThrow(ScriptaCryptoError);
    expect(() => decodeBase64Url('A')).toThrow(ScriptaCryptoError);
    expect(() => decodeBase64Url('AA AA')).toThrow(ScriptaCryptoError);
    // 1 byte 0x00 encodes canonically as 'AA'; 'AB' has non-zero trailing bit
    expect(() => decodeBase64Url('AB')).toThrow(ScriptaCryptoError);
  });
});

describe('@scripta/crypto — random slug and URL fragment', () => {
  it('generates valid random slugs with >= 128 bits entropy', () => {
    const slugs = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const slug = generateRandomSlug();
      expect(slug).toHaveLength(RANDOM_SLUG_LENGTH);
      expect(validateSlug(slug)).toEqual({ ok: true, slug });
      slugs.add(slug);
    }
    expect(slugs.size).toBe(50);
  });

  it('parses and builds read and management URLs cleanly', async () => {
    const key = encodeBase64Url(generateEncryptionKey());
    const { token } = await generateManagementToken();

    const readUrl = buildReadUrl('https://scripta.example.com/', 'my-note', key);
    expect(readUrl).toBe(`https://scripta.example.com/my-note#key=${key}`);

    const manageUrl = buildManagementUrl('https://scripta.example.com', 'my-note', token, key);
    expect(manageUrl).toBe(`https://scripta.example.com/my-note#key=${key}&manage=${token}`);

    const parsed = parseNoteFragment(new URL(manageUrl).hash);
    expect(parsed).toEqual({
      key,
      manage: token,
      hasInvalidKey: false,
      hasInvalidManage: false,
    });

    const invalidParsed = parseNoteFragment('#key=too-short&manage=bad');
    expect(invalidParsed.key).toBeUndefined();
    expect(invalidParsed.manage).toBeUndefined();
    expect(invalidParsed.hasInvalidKey).toBe(true);
    expect(invalidParsed.hasInvalidManage).toBe(true);
  });
});

describe('@scripta/crypto — Management Token', () => {
  it('generates 256-bit tokens, hashes with SHA-256, and verifies in constant time', async () => {
    const generated = await generateManagementToken();
    expect(decodeBase64Url(generated.token)).toHaveLength(32);
    expect(generated.tokenHashBytes).toHaveLength(32);

    expect(await verifyManagementToken(generated.token, generated.tokenHashBytes)).toBe(true);

    const other = await generateManagementToken();
    expect(await verifyManagementToken(other.token, generated.tokenHashBytes)).toBe(false);
    expect(await verifyManagementToken('invalid-short', generated.tokenHashBytes)).toBe(false);

    const recomputed = await hashManagementToken(generated.token);
    expect(constantTimeEqual(recomputed, generated.tokenHashBytes)).toBe(true);
  });
});

describe('@scripta/crypto — AES-256-GCM, Key Mode, Public Mode, and tampering', () => {
  it('encrypts and decrypts Key Mode notes and blocks tampering of ciphertext, nonce, key, or AAD', async () => {
    const noteId = '550e8400-e29b-41d4-a716-446655440000';
    const slug = 'my-secret-note';
    const encrypted = await encryptKeyModeNote({ noteId, slug, payload: SAMPLE_PAYLOAD });

    const decrypted = await decryptKeyModeNote({
      noteId,
      slug,
      cryptoVersion: encrypted.cryptoVersion,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      key: encrypted.key,
    });
    expect(decrypted).toEqual(SAMPLE_PAYLOAD);

    // Wrong key
    const wrongKey = encodeBase64Url(generateEncryptionKey());
    await expect(
      decryptKeyModeNote({
        noteId,
        slug,
        cryptoVersion: 1,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        key: wrongKey,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Tampered ciphertext byte
    const ctBytes = decodeBase64Url(encrypted.ciphertext);
    ctBytes[0] = ctBytes[0]! ^ 0xff;
    await expect(
      decryptKeyModeNote({
        noteId,
        slug,
        cryptoVersion: 1,
        ciphertext: encodeBase64Url(ctBytes),
        nonce: encrypted.nonce,
        key: encrypted.key,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Tampered AAD (different slug)
    await expect(
      decryptKeyModeNote({
        noteId,
        slug: 'other-slug',
        cryptoVersion: 1,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        key: encrypted.key,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Tampered AAD (different noteId)
    await expect(
      decryptKeyModeNote({
        noteId: '660e8400-e29b-41d4-a716-446655440000',
        slug,
        cryptoVersion: 1,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        key: encrypted.key,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Wrong nonce
    await expect(
      decryptKeyModeNote({
        noteId,
        slug,
        cryptoVersion: 1,
        ciphertext: encrypted.ciphertext,
        nonce: encodeBase64Url(generateNonce()),
        key: encrypted.key,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Unsupported crypto version
    await expect(
      decryptKeyModeNote({
        noteId,
        slug,
        cryptoVersion: 2,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        key: encrypted.key,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_VERSION' });
  });

  it('encrypts and decrypts Public Mode notes with keyVersion bound in AAD', async () => {
    const keyBytes = generateEncryptionKey();
    const encrypted = await encryptPublicModeNote({
      noteId: '550e8400-e29b-41d4-a716-446655440000',
      slug: 'public-example',
      keyVersion: 1,
      keyBytes,
      payload: SAMPLE_PAYLOAD,
    });

    const decrypted = await decryptPublicModeNote({
      noteId: '550e8400-e29b-41d4-a716-446655440000',
      slug: 'public-example',
      cryptoVersion: 1,
      keyVersion: 1,
      keyBytes,
      ciphertextBytes: encrypted.ciphertextBytes,
      nonceBytes: encrypted.nonceBytes,
    });
    expect(decrypted).toEqual(SAMPLE_PAYLOAD);

    // Wrong keyVersion in AAD must fail authentication even with same key bytes
    await expect(
      decryptPublicModeNote({
        noteId: '550e8400-e29b-41d4-a716-446655440000',
        slug: 'public-example',
        cryptoVersion: 1,
        keyVersion: 2,
        keyBytes,
        ciphertextBytes: encrypted.ciphertextBytes,
        nonceBytes: encrypted.nonceBytes,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });
  });

  it('rejects invalid key or nonce lengths in AES-GCM primitives', async () => {
    const aad = new Uint8Array([1, 2, 3]);
    await expect(
      encryptAes256Gcm({
        key: new Uint8Array(16),
        nonce: new Uint8Array(12),
        plaintext: new Uint8Array([1]),
        aad,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_KEY_LENGTH' });

    await expect(
      decryptAes256Gcm({
        key: new Uint8Array(32),
        nonce: new Uint8Array(8),
        ciphertext: new Uint8Array(32),
        aad,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_NONCE_LENGTH' });
  });
});

describe('@scripta/crypto — Argon2id and Password Mode', () => {
  it('encrypts and decrypts Password Mode with default 64 MiB / 3 iterations', async () => {
    const noteId = '550e8400-e29b-41d4-a716-446655440000';
    const slug = 'pw-note-default';
    const encrypted = await encryptPasswordModeNote({
      noteId,
      slug,
      payload: SAMPLE_PAYLOAD,
      password: 'correct horse battery staple',
      kdfParams: ARGON2ID_V1_DEFAULT,
    });

    const decrypted = await decryptPasswordModeNote({
      noteId,
      slug,
      cryptoVersion: encrypted.cryptoVersion,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      salt: encrypted.salt,
      kdfParams: encrypted.kdfParams,
      password: 'correct horse battery staple',
    });
    expect(decrypted).toEqual(SAMPLE_PAYLOAD);

    // Wrong password
    await expect(
      decryptPasswordModeNote({
        noteId,
        slug,
        cryptoVersion: encrypted.cryptoVersion,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        salt: encrypted.salt,
        kdfParams: encrypted.kdfParams,
        password: 'wrong password',
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });
  }, 15_000);

  it('rejects untrusted excessive KDF parameters before executing Argon2id', async () => {
    await expect(
      deriveKeyFromPassword({
        password: 'test',
        salt: generateSalt(),
        params: {
          algorithm: 'argon2id',
          memoryKiB: 1_048_576, // 1 GiB DoS attempt
          iterations: 10,
          parallelism: 1,
          hashLength: 32,
        },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_KDF_PARAMS' });
  });
});

describe('@scripta/crypto — Deterministic Protocol v1 Test Vectors', () => {
  const VECTOR_NOTE_ID = '00000000-0000-4000-8000-000000000001';
  const VECTOR_SLUG = 'vector-note';
  const VECTOR_KEY = hexToBytes('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
  const VECTOR_NONCE = hexToBytes('a0a1a2a3a4a5a6a7a8a9aaab');
  const VECTOR_SALT = hexToBytes('101112131415161718191a1b1c1d1e1f');

  it('produces deterministic Key Mode AAD and ciphertext matching spec', async () => {
    const aad = buildAad({
      cryptoVersion: 1,
      encryptionMode: 'key',
      noteId: VECTOR_NOTE_ID,
      slug: VECTOR_SLUG,
    });
    expect(bytesToHex(aad)).toBe(
      '736372697074612d616164000103002430303030303030302d303030302d343030302d383030302d303030303030303030303031000b766563746f722d6e6f746500',
    );

    const enc = await encryptKeyModeNote({
      noteId: VECTOR_NOTE_ID,
      slug: VECTOR_SLUG,
      payload: SAMPLE_PAYLOAD,
      keyBytes: VECTOR_KEY,
      nonceBytes: VECTOR_NONCE,
    });

    // Pinned canonical v1 Key Mode vector (verified against docs/encryption-format.md)
    expect(enc.key).toBe('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8');
    expect(enc.nonce).toBe('oKGio6Slpqeoqaqr');
    expect(enc.ciphertext).toBe(
      'nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHT5Mh1IIVKDt-O5P1Dz5l_8Q',
    );

    const pubEnc = await encryptPublicModeNote({
      noteId: VECTOR_NOTE_ID,
      slug: VECTOR_SLUG,
      keyVersion: 1,
      keyBytes: VECTOR_KEY,
      payload: SAMPLE_PAYLOAD,
      nonceBytes: VECTOR_NONCE,
    });
    expect(encodeBase64Url(pubEnc.ciphertextBytes)).toBe(
      'nToKSDe4a9AMR73iK1i0twTAPDKolQcU_WNW6hqJWSO0GTWSzlZxB33_a6xsWK_bK3ooLxexfRtjZCku3QTt39qeqU1TyoqUkYyLOrXsvMikZd-M4on8FoIaErrm9T_466UMgiHTyzWxQ-JYUJ0MlV6mOdb0fQ',
    );

    const dec = await decryptKeyModeNote({
      noteId: VECTOR_NOTE_ID,
      slug: VECTOR_SLUG,
      cryptoVersion: 1,
      ciphertext: enc.ciphertext,
      nonce: enc.nonce,
      key: enc.key,
    });
    expect(dec).toEqual(SAMPLE_PAYLOAD);
  });

  it('produces deterministic Password Mode Argon2id key and ciphertext', async () => {
    const kdfParams = {
      algorithm: 'argon2id' as const,
      memoryKiB: 19_456,
      iterations: 2,
      parallelism: 1,
      hashLength: 32 as const,
    };

    const derived = await deriveKeyFromPassword({
      password: 'scripta-test-vector-password',
      salt: VECTOR_SALT,
      params: kdfParams,
    });
    expect(bytesToHex(derived)).toBe(
      '1bbe8b0039ed4e364a508fcf9ccb0994e97d5b8629f9cd529e8c6275e525792c',
    );

    const enc1 = await encryptPasswordModeNote({
      noteId: VECTOR_NOTE_ID,
      slug: VECTOR_SLUG,
      payload: SAMPLE_PAYLOAD,
      password: 'scripta-test-vector-password',
      kdfParams,
      saltBytes: VECTOR_SALT,
      nonceBytes: VECTOR_NONCE,
    });
    expect(enc1.salt).toBe('EBESExQVFhcYGRobHB0eHw');
    expect(enc1.ciphertext).toBe(
      'cY_aU9omKfoqwfsrXFbeDiyUCljd-KBHpOF3rgIeAxi4fBAIZSNmlIkUq2xAuauMkzPnjlZZ13UWWlRQ0v9QaHZFkbvaJ_lG2p4BSHLHSiw4e-fsGZWnsCZNT-dytAh7meZgFr-uMZVejWNZzZFaoMlJiaKQHQ',
    );
  });
});
