import type { Argon2idParams, NotePayload } from '@scripta/protocol';
import {
  ScriptaCryptoError,
  decryptPasswordModeNote,
  encryptPasswordModeNote,
  type EncryptedPasswordNoteResult,
} from '@scripta/crypto';

export type CryptoWorkerRequest =
  | {
      readonly id: number;
      readonly op: 'encrypt-password';
      readonly noteId: string;
      readonly slug: string;
      readonly payload: NotePayload;
      readonly password: string;
      readonly kdfParams?: Argon2idParams;
    }
  | {
      readonly id: number;
      readonly op: 'decrypt-password';
      readonly noteId: string;
      readonly slug: string;
      readonly cryptoVersion: number;
      readonly ciphertext: string;
      readonly nonce: string;
      readonly salt: string;
      readonly kdfParams: unknown;
      readonly password: string;
    };

export type CryptoWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly result: EncryptedPasswordNoteResult | NotePayload;
    }
  | { readonly id: number; readonly ok: false; readonly code: string; readonly message: string };

self.addEventListener('message', async (event: MessageEvent<CryptoWorkerRequest>) => {
  // Dedicated worker messages arrive on the owning page's channel with an empty origin.
  if (event.origin !== '') return;
  const req = event.data;
  try {
    if (req.op === 'encrypt-password') {
      const result = await encryptPasswordModeNote({
        noteId: req.noteId,
        slug: req.slug,
        payload: req.payload,
        password: req.password,
        kdfParams: req.kdfParams,
      });
      const response: CryptoWorkerResponse = { id: req.id, ok: true, result };
      self.postMessage(response);
      return;
    }

    const result = await decryptPasswordModeNote({
      noteId: req.noteId,
      slug: req.slug,
      cryptoVersion: req.cryptoVersion,
      ciphertext: req.ciphertext,
      nonce: req.nonce,
      salt: req.salt,
      kdfParams: req.kdfParams,
      password: req.password,
    });
    const response: CryptoWorkerResponse = { id: req.id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const code = err instanceof ScriptaCryptoError ? err.code : 'DECRYPTION_FAILED';
    const message =
      err instanceof Error ? err.message : 'Cryptographic operation failed in Web Worker.';
    const response: CryptoWorkerResponse = { id: req.id, ok: false, code, message };
    self.postMessage(response);
  }
});
