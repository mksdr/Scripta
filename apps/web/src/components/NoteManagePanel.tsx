import { useState } from 'react';
import {
  DEFAULT_EXPIRATION_PRESET,
  EXPIRATION_PRESETS,
  type ExpirationPreset,
} from '@scripta/protocol';
import { en } from '../i18n/en.ts';

export interface NoteManagePanelProps {
  readonly canEditContent: boolean;
  readonly busy: boolean;
  readonly expiresAt: string;
  readonly onStartEdit: () => void;
  readonly onUpdateExpiration: (preset: ExpirationPreset) => Promise<void>;
  readonly onRotateToken: () => Promise<void>;
  readonly onDelete: () => Promise<void>;
}

export function NoteManagePanel({
  canEditContent,
  busy,
  expiresAt,
  onStartEdit,
  onUpdateExpiration,
  onRotateToken,
  onDelete,
}: NoteManagePanelProps) {
  const [preset, setPreset] = useState<ExpirationPreset>(DEFAULT_EXPIRATION_PRESET);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <section
      className="scripta-card p-3 mt-4"
      aria-label="Note management"
      data-testid="manage-panel"
    >
      <h2 className="h5 mb-3">{en.manage.heading}</h2>

      <div className="row g-3">
        <div className="col-md-6">
          <div className="border rounded p-3 h-100">
            <h3 className="h6">Content & Encryption</h3>
            <p className="small text-body-secondary">
              {canEditContent
                ? 'Edit note content, format, or explicitly convert encryption mode (re-encrypted locally with a fresh nonce).'
                : 'Decrypt the note first to edit content or convert encryption modes. You can still update expiration or delete below.'}
            </p>
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              disabled={!canEditContent || busy}
              onClick={onStartEdit}
              data-testid="manage-edit-btn"
            >
              {en.manage.editBtn}
            </button>
          </div>
        </div>

        <div className="col-md-6">
          <div className="border rounded p-3 h-100">
            <h3 className="h6">{en.manage.expirationLabel}</h3>
            <p className="small text-body-secondary mb-2">
              Current expiration: <code>{new Date(expiresAt).toLocaleString()}</code>
            </p>
            <div className="input-group input-group-sm">
              <label htmlFor="manage-expiration-select" className="visually-hidden">
                New expiration
              </label>
              <select
                id="manage-expiration-select"
                className="form-select"
                value={preset}
                onChange={(e) => setPreset(e.target.value as ExpirationPreset)}
                disabled={busy}
              >
                {EXPIRATION_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {en.expiration[p]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline-secondary"
                disabled={busy}
                onClick={() => void onUpdateExpiration(preset)}
                data-testid="manage-expiration-btn"
              >
                {en.manage.updateExpirationBtn}
              </button>
            </div>
          </div>
        </div>

        <div className="col-md-6">
          <div className="border rounded p-3 h-100">
            <h3 className="h6">{en.manage.rotateHeading}</h3>
            <p className="small text-body-secondary">{en.manage.rotateDesc}</p>
            <button
              type="button"
              className="btn btn-outline-warning btn-sm"
              disabled={busy}
              onClick={() => void onRotateToken()}
              data-testid="manage-rotate-token-btn"
            >
              {en.manage.rotateBtn}
            </button>
          </div>
        </div>

        <div className="col-md-6">
          <div className="border border-danger-subtle rounded p-3 h-100">
            <h3 className="h6 text-danger-emphasis">{en.manage.deleteHeading}</h3>
            <p className="small text-body-secondary">{en.manage.deleteDesc}</p>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                data-testid="manage-delete-btn"
              >
                {en.manage.deleteBtn}
              </button>
            ) : (
              <div className="d-flex flex-wrap align-items-center gap-2">
                <span className="small text-danger fw-semibold">{en.manage.deleteConfirm}</span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => void onDelete()}
                  data-testid="manage-delete-confirm-btn"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
