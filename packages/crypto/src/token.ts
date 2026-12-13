import { MANAGEMENT_TOKEN_BYTES, MANAGEMENT_TOKEN_HASH_BYTES } from '@scripta/protocol';
import { decodeBase64Url, encodeBase64Url } from './base64url.ts';
import { ScriptaCryptoError } from './errors.ts';
import { randomBytes } from './random.ts';

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBufferView(data));
  return new Uint8Array(digest);
}

/**
 * Constant-time comparison of two equal-length byte arrays.
 * Uses Cloudflare/WebCrypto subtle.timingSafeEqual when available, falling back
 * to a fixed-iteration XOR accumulator without early return.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }

  const subtleWithTimingSafe = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (left: BufferSource, right: BufferSource) => boolean;
  };

  if (typeof subtleWithTimingSafe.timingSafeEqual === 'function') {
    return subtleWithTimingSafe.timingSafeEqual(toArrayBufferView(a), toArrayBufferView(b));
  }

  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export interface GeneratedManagementToken {
  readonly token: string;
  readonly tokenHash: string;
  readonly tokenHashBytes: Uint8Array;
}

export async function generateManagementToken(): Promise<GeneratedManagementToken> {
  const tokenBytes = randomBytes(MANAGEMENT_TOKEN_BYTES);
  const tokenHashBytes = await sha256(tokenBytes);
  const token = encodeBase64Url(tokenBytes);
  const tokenHash = encodeBase64Url(tokenHashBytes);
  tokenBytes.fill(0);

  return {
    token,
    tokenHash,
    tokenHashBytes,
  };
}

export async function hashManagementToken(token: string | Uint8Array): Promise<Uint8Array> {
  const tokenBytes = typeof token === 'string' ? decodeBase64Url(token) : token;
  if (tokenBytes.byteLength !== MANAGEMENT_TOKEN_BYTES) {
    throw new ScriptaCryptoError(
      'INVALID_TOKEN',
      `Management token must decode to exactly ${MANAGEMENT_TOKEN_BYTES} bytes.`,
    );
  }
  return sha256(tokenBytes);
}

export async function verifyManagementToken(
  presentedToken: string,
  expectedHashBytes: Uint8Array,
): Promise<boolean> {
  if (expectedHashBytes.byteLength !== MANAGEMENT_TOKEN_HASH_BYTES) {
    return false;
  }
  try {
    const computedHash = await hashManagementToken(presentedToken);
    return constantTimeEqual(computedHash, expectedHashBytes);
  } catch {
    return false;
  }
}
