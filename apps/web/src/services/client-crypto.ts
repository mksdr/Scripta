import type { Argon2idParams, NotePayload } from '@scripta/protocol';
import {
  ScriptaCryptoError,
  decodeBase64Url,
  decryptKeyModeNote,
  encryptKeyModeNote,
  generateManagementToken,
  generateRandomSlug,
  generateUuidV4,
  type CryptoErrorCode,
  type EncryptedKeyNoteResult,
} from '@scripta/crypto/core';
import type { EncryptedPasswordNoteResult } from '@scripta/crypto';
import type { CryptoWorkerRequest, CryptoWorkerResponse } from './crypto-worker.ts';

export {
  decodeBase64Url,
  decryptKeyModeNote,
  encryptKeyModeNote,
  generateManagementToken,
  generateRandomSlug,
  generateUuidV4,
  ScriptaCryptoError,
  type EncryptedKeyNoteResult,
  type EncryptedPasswordNoteResult,
};

let workerInstance: Worker | null = null;
let nextRequestId = 1;

function getCryptoWorker(): Worker | null {
  if (typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./crypto-worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

function callWorker<T>(
  payload:
    | Omit<Extract<CryptoWorkerRequest, { op: 'encrypt-password' }>, 'id'>
    | Omit<Extract<CryptoWorkerRequest, { op: 'decrypt-password' }>, 'id'>,
): Promise<T> {
  const worker = getCryptoWorker();
  if (!worker) {
    return Promise.reject(new Error('WORKER_UNAVAILABLE'));
  }

  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    const onMessage = (event: MessageEvent<CryptoWorkerResponse>) => {
      if (event.data.id !== id) return;
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      if (event.data.ok) {
        resolve(event.data.result as T);
      } else {
        reject(new ScriptaCryptoError(event.data.code as CryptoErrorCode, event.data.message));
      }
    };

    const onError = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      reject(new ScriptaCryptoError('DECRYPTION_FAILED', 'Crypto worker encountered an error.'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ ...payload, id });
  });
}

/**
 * Encrypts a Password Mode note using Argon2id inside a Web Worker to avoid blocking the UI thread.
 * Falls back to lazy dynamic import when Web Workers are unavailable (e.g. unit test environments).
 */
export async function encryptPasswordNoteClient(input: {
  readonly noteId: string;
  readonly slug: string;
  readonly payload: NotePayload;
  readonly password: string;
  readonly kdfParams?: Argon2idParams;
}): Promise<EncryptedPasswordNoteResult> {
  try {
    return await callWorker<EncryptedPasswordNoteResult>({
      op: 'encrypt-password',
      ...input,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'WORKER_UNAVAILABLE') {
      const mod = await import('@scripta/crypto');
      return mod.encryptPasswordModeNote(input);
    }
    throw err;
  }
}

export async function decryptPasswordNoteClient(input: {
  readonly noteId: string;
  readonly slug: string;
  readonly cryptoVersion: number;
  readonly ciphertext: string;
  readonly nonce: string;
  readonly salt: string;
  readonly kdfParams: unknown;
  readonly password: string;
}): Promise<NotePayload> {
  try {
    return await callWorker<NotePayload>({
      op: 'decrypt-password',
      ...input,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'WORKER_UNAVAILABLE') {
      const mod = await import('@scripta/crypto');
      return mod.decryptPasswordModeNote(input);
    }
    throw err;
  }
}
