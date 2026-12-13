import { useState } from 'react';
import { AES_KEY_BYTES, MANAGEMENT_TOKEN_BYTES, type Argon2idParams } from '@scripta/protocol';
import { decodeBase64Url } from '../services/client-crypto.ts';
import { en } from '../i18n/en.ts';

export interface UnlockViewProps {
  readonly mode: 'key' | 'password';
  readonly slug: string;
  readonly kdfParams?: Argon2idParams;
  readonly errorMessage: string | null;
  readonly busy: boolean;
  readonly initialKeyError?: boolean;
  readonly onUnlockKey: (key: string) => Promise<void>;
  readonly onUnlockPassword: (password: string) => Promise<void>;
  readonly hasManagementToken: boolean;
  readonly onApplyManagementToken: (token: string) => void;
}

export function UnlockView({
  mode,
  slug,
  kdfParams,
  errorMessage,
  busy,
  initialKeyError = false,
  onUnlockKey,
  onUnlockPassword,
  hasManagementToken,
  onApplyManagementToken,
}: UnlockViewProps) {
  const [keyInput, setKeyInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [showManageInput, setShowManageInput] = useState(false);
  const [manageInput, setManageInput] = useState('');
  const [manageError, setManageError] = useState<string | null>(null);

  const handleKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = keyInput.trim();
    try {
      const decoded = decodeBase64Url(trimmed);
      if (decoded.byteLength !== AES_KEY_BYTES) {
        setLocalError('Decryption key must be a valid 256-bit (43-character) Base64URL string.');
        return;
      }
    } catch {
      setLocalError('Decryption key must be valid unpadded Base64URL.');
      return;
    }
    await onUnlockKey(trimmed);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!passwordInput) {
      setLocalError('Please enter a password.');
      return;
    }
    await onUnlockPassword(passwordInput);
  };

  const handleManageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManageError(null);
    const trimmed = manageInput.trim();
    try {
      const decoded = decodeBase64Url(trimmed);
      if (decoded.byteLength !== MANAGEMENT_TOKEN_BYTES) {
        setManageError('Management token must be a valid 256-bit Base64URL string.');
        return;
      }
    } catch {
      setManageError('Management token is not valid Base64URL.');
      return;
    }
    onApplyManagementToken(trimmed);
    setManageInput('');
    setShowManageInput(false);
  };

  const displayError = localError ?? errorMessage;

  return (
    <div className="row justify-content-center">
      <div className="col-lg-7">
        <div className="scripta-card p-4">
          <div className="d-flex align-items-center justify-content-between mb-2">
            <h1 className="h4 mb-0">
              {mode === 'key' ? en.unlock.keyHeading : en.unlock.passwordHeading}
            </h1>
            <span className="badge text-bg-secondary font-monospace">/{slug}</span>
          </div>

          <p className="text-body-secondary small">
            {mode === 'key' ? en.unlock.keyDesc : en.unlock.passwordDesc}
          </p>

          {initialKeyError && mode === 'key' ? (
            <div className="alert alert-warning small" role="alert">
              The URL fragment did not contain a valid decryption key. Paste the key below or open
              the complete Read Link (including <code>#key=...</code>).
            </div>
          ) : null}

          {mode === 'password' && kdfParams ? (
            <p className="small text-body-secondary mb-3">
              Key derivation: <code>Argon2id</code> ({Math.round(kdfParams.memoryKiB / 1024)} MiB,{' '}
              {kdfParams.iterations} iterations, p={kdfParams.parallelism}) · runs locally in your
              browser.
            </p>
          ) : null}

          {displayError ? (
            <div className="alert alert-danger small" role="alert" data-testid="unlock-error">
              {displayError}
            </div>
          ) : null}

          {mode === 'key' ? (
            <form onSubmit={(e) => void handleKeySubmit(e)} noValidate>
              <div className="mb-3">
                <label htmlFor="unlock-key-input" className="form-label fw-semibold">
                  {en.unlock.keyLabel}
                </label>
                <input
                  id="unlock-key-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className="form-control font-monospace"
                  placeholder={en.unlock.keyPlaceholder}
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  disabled={busy}
                  data-testid="unlock-key-input"
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
                data-testid="unlock-submit-btn"
              >
                {busy ? 'Decrypting…' : en.unlock.unlockBtn}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handlePasswordSubmit(e)} noValidate>
              <div className="mb-3">
                <label htmlFor="unlock-password-input" className="form-label fw-semibold">
                  {en.unlock.passwordLabel}
                </label>
                <input
                  id="unlock-password-input"
                  type="password"
                  autoComplete="current-password"
                  className="form-control"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  disabled={busy}
                  data-testid="unlock-password-input"
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
                data-testid="unlock-submit-btn"
              >
                {busy ? (
                  <>
                    <span
                      className="spinner-border spinner-border-sm me-2"
                      role="status"
                      aria-hidden="true"
                    />
                    {en.unlock.unlockingBtn}
                  </>
                ) : (
                  en.unlock.unlockBtn
                )}
              </button>
            </form>
          )}

          {!hasManagementToken ? (
            <div className="mt-4 pt-3 border-top">
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none"
                onClick={() => setShowManageInput((v) => !v)}
              >
                {en.unlock.ownerManageToggle}
              </button>
              {showManageInput ? (
                <form onSubmit={handleManageSubmit} className="mt-2">
                  <label htmlFor="unlock-manage-token" className="form-label small">
                    {en.unlock.manageTokenLabel}
                  </label>
                  <div className="input-group input-group-sm">
                    <input
                      id="unlock-manage-token"
                      type="password"
                      className="form-control font-monospace"
                      value={manageInput}
                      onChange={(e) => setManageInput(e.target.value)}
                      autoComplete="off"
                    />
                    <button type="submit" className="btn btn-outline-secondary">
                      {en.unlock.applyManageBtn}
                    </button>
                  </div>
                  {manageError ? <div className="text-danger small mt-1">{manageError}</div> : null}
                  <div className="form-text">
                    A management token authorizes deletion or expiration updates, but cannot decrypt
                    this note without the key or password.
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
