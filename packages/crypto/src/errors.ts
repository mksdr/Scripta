export type CryptoErrorCode =
  | 'INVALID_BASE64URL'
  | 'INVALID_KEY_LENGTH'
  | 'INVALID_NONCE_LENGTH'
  | 'INVALID_SALT_LENGTH'
  | 'INVALID_TOKEN'
  | 'INVALID_KDF_PARAMS'
  | 'UNSUPPORTED_VERSION'
  | 'DECRYPTION_FAILED'
  | 'INVALID_PAYLOAD';

export class ScriptaCryptoError extends Error {
  public readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = 'ScriptaCryptoError';
    this.code = code;
  }
}
