import { AES_KEY_BYTES } from '@scripta/protocol';
import { decodeBase64Url } from '@scripta/crypto/core';

export interface PublicEncryptionKeyring {
  readonly activeVersion: number;
  getActiveKey(): { readonly version: number; readonly keyBytes: Uint8Array };
  getKey(version: number): Uint8Array | undefined;
  listVersions(): number[];
}

/**
 * Parses versioned server-side AES-256-GCM keys used exclusively for Public Mode notes.
 * Expected format: "<version>:<base64url-32-byte-key>[,<version>:<base64url-32-byte-key>...]"
 * Keys are stored in Cloudflare Workers Secrets and NEVER persisted to PostgreSQL.
 */
export function parsePublicKeyring(
  rawKeys: string | undefined,
  activeVersionRaw: string | undefined,
): PublicEncryptionKeyring {
  if (!rawKeys || rawKeys.trim().length === 0) {
    throw new Error('PUBLIC_ENCRYPTION_KEYS secret is not configured.');
  }

  const keys = new Map<number, Uint8Array>();

  for (const rawEntry of rawKeys.split(',')) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    const colonIndex = entry.indexOf(':');
    if (colonIndex <= 0) {
      throw new Error('Malformed PUBLIC_ENCRYPTION_KEYS entry; expected "<version>:<base64url>".');
    }

    const versionStr = entry.slice(0, colonIndex).trim();
    const keyB64 = entry.slice(colonIndex + 1).trim();

    if (!/^[1-9][0-9]*$/.test(versionStr)) {
      throw new Error('Invalid key version in PUBLIC_ENCRYPTION_KEYS.');
    }

    const version = Number.parseInt(versionStr, 10);
    if (version > 32767) {
      throw new Error('Key version exceeds SMALLINT range.');
    }

    if (keys.has(version)) {
      throw new Error(`Duplicate key version ${version} in PUBLIC_ENCRYPTION_KEYS.`);
    }

    let decoded: Uint8Array;
    try {
      decoded = decodeBase64Url(keyB64);
    } catch {
      throw new Error(`Key version ${version} is not valid unpadded Base64URL.`);
    }

    if (decoded.byteLength !== AES_KEY_BYTES) {
      throw new Error(`Key version ${version} must decode to exactly ${AES_KEY_BYTES} bytes.`);
    }

    keys.set(version, decoded);
  }

  if (keys.size === 0) {
    throw new Error('PUBLIC_ENCRYPTION_KEYS must contain at least one valid key.');
  }

  const versions = Array.from(keys.keys()).sort((a, b) => a - b);
  let activeVersion: number;

  if (activeVersionRaw && activeVersionRaw.trim().length > 0) {
    if (!/^[1-9][0-9]*$/.test(activeVersionRaw.trim())) {
      throw new Error('PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION must be a positive integer.');
    }
    activeVersion = Number.parseInt(activeVersionRaw.trim(), 10);
    if (!keys.has(activeVersion)) {
      throw new Error(
        `PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION (${activeVersion}) is not present in PUBLIC_ENCRYPTION_KEYS.`,
      );
    }
  } else {
    activeVersion = versions[versions.length - 1]!;
  }

  return {
    activeVersion,
    getActiveKey() {
      return {
        version: activeVersion,
        keyBytes: new Uint8Array(keys.get(activeVersion)!),
      };
    },
    getKey(version: number) {
      const found = keys.get(version);
      return found ? new Uint8Array(found) : undefined;
    },
    listVersions() {
      return [...versions];
    },
  };
}
