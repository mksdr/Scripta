import { AES_KEY_BYTES, MANAGEMENT_TOKEN_BYTES } from '@scripta/protocol';
import { decodeBase64Url } from './base64url.ts';

export interface ParsedNoteFragment {
  readonly key?: string;
  readonly manage?: string;
  readonly hasInvalidKey: boolean;
  readonly hasInvalidManage: boolean;
}

function isValidEncodedSecret(raw: string, expectedBytes: number): boolean {
  try {
    return decodeBase64Url(raw).byteLength === expectedBytes;
  } catch {
    return false;
  }
}

/**
 * Parses URL fragment parameters of the form:
 *   #key=BASE64URL_KEY
 *   #manage=MANAGEMENT_TOKEN
 *   #key=BASE64URL_KEY&manage=MANAGEMENT_TOKEN
 *
 * Fragment secrets never leave the browser and are never sent in HTTP requests.
 */
export function parseNoteFragment(hash: string): ParsedNoteFragment {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed) {
    return { hasInvalidKey: false, hasInvalidManage: false };
  }

  let key: string | undefined;
  let manage: string | undefined;
  let hasInvalidKey = false;
  let hasInvalidManage = false;

  for (const part of trimmed.split('&')) {
    if (!part) continue;
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;

    const paramName = part.slice(0, eqIndex);
    const paramValue = part.slice(eqIndex + 1);

    if (paramName === 'key') {
      if (isValidEncodedSecret(paramValue, AES_KEY_BYTES)) {
        key = paramValue;
        hasInvalidKey = false;
      } else {
        key = undefined;
        hasInvalidKey = true;
      }
    } else if (paramName === 'manage') {
      if (isValidEncodedSecret(paramValue, MANAGEMENT_TOKEN_BYTES)) {
        manage = paramValue;
        hasInvalidManage = false;
      } else {
        manage = undefined;
        hasInvalidManage = true;
      }
    }
  }

  return {
    ...(key !== undefined ? { key } : {}),
    ...(manage !== undefined ? { manage } : {}),
    hasInvalidKey,
    hasInvalidManage,
  };
}

function buildNotePath(origin: string, slug: string): string {
  let end = origin.length;
  while (origin[end - 1] === '/') end--;
  return `${origin.slice(0, end)}/${slug}`;
}

export function buildReadUrl(origin: string, slug: string, key?: string): string {
  const base = buildNotePath(origin, slug);
  return key ? `${base}#key=${key}` : base;
}

export function buildManagementUrl(
  origin: string,
  slug: string,
  manageToken: string,
  key?: string,
): string {
  const base = buildNotePath(origin, slug);
  if (key) {
    return `${base}#key=${key}&manage=${manageToken}`;
  }
  return `${base}#manage=${manageToken}`;
}
