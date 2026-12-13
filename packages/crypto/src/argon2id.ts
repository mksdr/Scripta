import { argon2id } from 'hash-wasm';
import {
  ARGON2ID_V1_DEFAULT,
  KDF_SALT_BYTES,
  argon2idParamsSchema,
  type Argon2idParams,
} from '@scripta/protocol';
import { ScriptaCryptoError } from './errors.ts';

/**
 * Validates untrusted KDF parameters strictly against protocol v1 bounds
 * BEFORE allocating WASM memory or running Argon2id.
 */
export function validateArgon2idParams(params: unknown): Argon2idParams {
  const parsed = argon2idParamsSchema.safeParse(params);
  if (!parsed.success) {
    throw new ScriptaCryptoError(
      'INVALID_KDF_PARAMS',
      parsed.error.issues[0]?.message ?? 'Argon2id parameters are outside safe protocol bounds.',
    );
  }
  return parsed.data;
}

export interface DerivePasswordKeyInput {
  readonly password: string;
  readonly salt: Uint8Array;
  readonly params?: Argon2idParams;
}

export async function deriveKeyFromPassword(input: DerivePasswordKeyInput): Promise<Uint8Array> {
  if (typeof input.password !== 'string' || input.password.length === 0) {
    throw new ScriptaCryptoError('INVALID_KDF_PARAMS', 'Password must not be empty.');
  }

  if (input.salt.byteLength !== KDF_SALT_BYTES) {
    throw new ScriptaCryptoError(
      'INVALID_SALT_LENGTH',
      `Salt must be exactly ${KDF_SALT_BYTES} bytes.`,
    );
  }

  const validated = validateArgon2idParams(input.params ?? ARGON2ID_V1_DEFAULT);

  return argon2id({
    password: input.password,
    salt: input.salt,
    memorySize: validated.memoryKiB,
    iterations: validated.iterations,
    parallelism: validated.parallelism,
    hashLength: validated.hashLength,
    outputType: 'binary',
  });
}
