import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ARGON2ID_V1_DEFAULT,
  CURRENT_CRYPTO_VERSION,
  DEFAULT_EXPIRATION_PRESET,
  LANGUAGE_METADATA,
  MANAGEMENT_TOKEN_BYTES,
  utf8ByteLength,
  type ExpirationPreset,
  type GetNoteResponse,
  type NotePayload,
} from '@scripta/protocol';
import { parseNoteFragment } from '@scripta/crypto/core';
import {
  ApiClientError,
  createNoteApi,
  deleteNoteApi,
  fetchNote,
  rotateManagementTokenApi,
  updateNoteApi,
  updateNoteSettingsApi,
} from '../services/api-client.ts';
import {
  ScriptaCryptoError,
  decodeBase64Url,
  decryptKeyModeNote,
  decryptPasswordNoteClient,
  encryptKeyModeNote,
  encryptPasswordNoteClient,
  generateManagementToken,
  generateUuidV4,
} from '../services/client-crypto.ts';
import type { ResolvedTheme } from '../hooks/useTheme.ts';
import { NoteEditorView, type NoteEditorSaveInput } from '../components/NoteEditorView.tsx';
import { NoteManagePanel } from '../components/NoteManagePanel.tsx';
import { PlainTextViewer } from '../components/PlainTextViewer.tsx';
import { SecurityBadge } from '../components/SecurityBadge.tsx';
import { ShareLinksPanel } from '../components/ShareLinksPanel.tsx';
import { UnlockView } from '../components/UnlockView.tsx';

const LazyCodeEditor = lazy(() => import('../editor/CodeEditor.tsx'));
const LazyMarkdownPreview = lazy(() => import('../editor/MarkdownPreview.tsx'));

export interface NotePageProps {
  readonly slug: string;
  readonly theme: ResolvedTheme;
  readonly onDirtyChange?: (dirty: boolean) => void;
  readonly onNavigate: (path: string) => void;
}

type ViewState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'create' }
  | {
      readonly kind: 'locked';
      readonly note: Extract<GetNoteResponse, { encryptionMode: 'key' | 'password' }>;
    }
  | { readonly kind: 'view'; readonly note: GetNoteResponse; readonly payload: NotePayload }
  | { readonly kind: 'edit'; readonly note: GetNoteResponse; readonly payload: NotePayload }
  | { readonly kind: 'deleted' }
  | { readonly kind: 'error'; readonly message: string };

function downloadText(payload: NotePayload, slug: string): void {
  const base =
    (payload.title.trim() || slug || 'note').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60) ||
    'note';
  const ext =
    payload.format === 'markdown'
      ? 'md'
      : payload.format === 'code' && payload.language
        ? LANGUAGE_METADATA[payload.language].extension
        : 'txt';
  const blob = new Blob([payload.content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${base}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function NotePage({ slug, theme, onNavigate, onDirtyChange }: NotePageProps) {
  const [view, setView] = useState<ViewState>({ kind: 'loading' });
  const [readKey, setReadKey] = useState<string | undefined>(undefined);
  const [managementToken, setManagementToken] = useState<string | undefined>(undefined);
  const [hadInvalidFragmentKey, setHadInvalidFragmentKey] = useState(false);

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [highlightSharePanel, setHighlightSharePanel] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);
  const [showManageTokenForm, setShowManageTokenForm] = useState(false);
  const [manualManageToken, setManualManageToken] = useState('');
  const [manualManageError, setManualManageError] = useState<string | null>(null);

  const initialFragment = useRef<ReturnType<typeof parseNoteFragment> | null>(null);
  const loadGeneration = useRef(0);
  const invalidateLoad = useCallback(() => {
    ++loadGeneration.current;
  }, []);
  const loadNote = useCallback(
    async (candidateKey?: string) => {
      const generation = ++loadGeneration.current;
      setView({ kind: 'loading' });
      setActionError(null);
      try {
        const fetched = await fetchNote(slug);
        if (generation !== loadGeneration.current) return;
        if (!fetched) {
          setView({ kind: 'create' });
          return;
        }

        if (fetched.encryptionMode === 'public') {
          setView({ kind: 'view', note: fetched, payload: fetched.payload });
          return;
        }

        if (fetched.encryptionMode === 'key' && candidateKey) {
          try {
            const payload = await decryptKeyModeNote({
              noteId: fetched.id,
              slug: fetched.slug,
              cryptoVersion: fetched.cryptoVersion,
              ciphertext: fetched.ciphertext,
              nonce: fetched.nonce,
              key: candidateKey,
            });
            if (generation !== loadGeneration.current) return;
            setReadKey(candidateKey);
            setView({ kind: 'view', note: fetched, payload });
            return;
          } catch (err) {
            if (generation !== loadGeneration.current) return;
            setActionError(
              err instanceof ScriptaCryptoError
                ? err.message
                : 'Decryption failed with the provided URL key.',
            );
            setView({ kind: 'locked', note: fetched });
            return;
          }
        }

        setView({ kind: 'locked', note: fetched });
      } catch (err) {
        if (generation !== loadGeneration.current) return;
        setView({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to load note.',
        });
      }
    },
    [slug],
  );

  // Parse sensitive URL fragment into memory only and immediately scrub browser address bar.
  // Also listen for `hashchange` so pasting a #key=... or #manage=... URL while already on /:slug works seamlessly.
  useEffect(() => {
    const consumeCurrentHash = (initialLoad: boolean) => {
      const rawHash = window.location.hash;
      const parsed = initialLoad
        ? (initialFragment.current ??= parseNoteFragment(rawHash))
        : parseNoteFragment(rawHash);
      if (rawHash) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search,
        );
      }

      if (initialLoad) {
        setReadKey(parsed.key);
        setManagementToken(parsed.manage);
        setHadInvalidFragmentKey(parsed.hasInvalidKey);
        setShowSharePanel(false);
        setHighlightSharePanel(false);
        setStatusNotice(null);
        void loadNote(parsed.key);
        return;
      }

      if (parsed.manage) {
        setManagementToken(parsed.manage);
      }
      if (parsed.key) {
        setReadKey(parsed.key);
        setHadInvalidFragmentKey(false);
        void loadNote(parsed.key);
      } else if (parsed.hasInvalidKey) {
        setHadInvalidFragmentKey(true);
      }
    };

    consumeCurrentHash(true);

    const pathname = window.location.pathname;
    const onHashChange = () => {
      if (window.location.pathname === pathname) consumeCurrentHash(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      invalidateLoad();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [slug, loadNote, invalidateLoad]);

  const handleCreateNote = async (input: NoteEditorSaveInput) => {
    setBusy(true);
    setActionError(null);
    try {
      const noteId = generateUuidV4();
      const mgmt = await generateManagementToken();

      let nextReadKey: string | undefined;

      if (input.encryptionMode === 'public') {
        const created = await createNoteApi({
          id: noteId,
          slug,
          encryptionMode: 'public',
          expiresIn: input.expiresIn ?? DEFAULT_EXPIRATION_PRESET,
          managementTokenHash: mgmt.tokenHash,
          payload: input.payload,
        });
        setManagementToken(mgmt.token);
        setReadKey(undefined);
        setShowSharePanel(true);
        setHighlightSharePanel(true);
        setStatusNotice('Public note saved and encrypted at rest on the server.');
        setView({
          kind: 'view',
          note: {
            ...created,
            encryptionMode: 'public',
            payload: input.payload,
          },
          payload: input.payload,
        });
        return;
      }

      if (input.encryptionMode === 'key') {
        const encrypted = await encryptKeyModeNote({
          noteId,
          slug,
          payload: input.payload,
        });
        const created = await createNoteApi({
          id: noteId,
          slug,
          encryptionMode: 'key',
          cryptoVersion: CURRENT_CRYPTO_VERSION,
          expiresIn: input.expiresIn ?? DEFAULT_EXPIRATION_PRESET,
          managementTokenHash: mgmt.tokenHash,
          ciphertext: encrypted.ciphertext,
          nonce: encrypted.nonce,
        });
        nextReadKey = encrypted.key;
        setManagementToken(mgmt.token);
        setReadKey(nextReadKey);
        setShowSharePanel(true);
        setHighlightSharePanel(true);
        setStatusNotice('End-to-end encrypted note saved. Copy your links below before leaving.');
        setView({
          kind: 'view',
          note: {
            ...created,
            encryptionMode: 'key',
            ciphertext: encrypted.ciphertext,
            nonce: encrypted.nonce,
          },
          payload: input.payload,
        });
        return;
      }

      const encrypted = await encryptPasswordNoteClient({
        noteId,
        slug,
        payload: input.payload,
        password: input.password ?? '',
        kdfParams: ARGON2ID_V1_DEFAULT,
      });
      const created = await createNoteApi({
        id: noteId,
        slug,
        encryptionMode: 'password',
        cryptoVersion: CURRENT_CRYPTO_VERSION,
        expiresIn: input.expiresIn ?? DEFAULT_EXPIRATION_PRESET,
        managementTokenHash: mgmt.tokenHash,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        salt: encrypted.salt,
        kdfParams: encrypted.kdfParams,
      });
      setManagementToken(mgmt.token);
      setReadKey(undefined);
      setShowSharePanel(true);
      setHighlightSharePanel(true);
      setStatusNotice('Password-encrypted note saved locally with Argon2id + AES-256-GCM.');
      setView({
        kind: 'view',
        note: {
          ...created,
          encryptionMode: 'password',
          ciphertext: encrypted.ciphertext,
          nonce: encrypted.nonce,
          salt: encrypted.salt,
          kdfParams: encrypted.kdfParams,
        },
        payload: input.payload,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateNote = async (input: NoteEditorSaveInput) => {
    if (view.kind !== 'edit' || !managementToken) return;
    setBusy(true);
    setActionError(null);
    try {
      const existing = view.note;
      const modeChanged = existing.encryptionMode !== input.encryptionMode;

      if (input.encryptionMode === 'public') {
        const updated = await updateNoteApi(slug, managementToken, {
          expectedRevision: existing.revision,
          encryptionMode: 'public',
          expiresIn: input.expiresIn,
          payload: input.payload,
        });
        setReadKey(undefined);
        if (modeChanged) {
          setShowSharePanel(true);
          setHighlightSharePanel(true);
        }
        setStatusNotice('Note updated successfully.');
        setView({
          kind: 'view',
          note: { ...updated, encryptionMode: 'public', payload: input.payload },
          payload: input.payload,
        });
        return;
      }

      if (input.encryptionMode === 'key') {
        const keyBytes = !modeChanged && readKey ? decodeBase64Url(readKey) : undefined;
        const encrypted = await encryptKeyModeNote({
          noteId: existing.id,
          slug: existing.slug,
          payload: input.payload,
          keyBytes,
        });
        const updated = await updateNoteApi(slug, managementToken, {
          expectedRevision: existing.revision,
          encryptionMode: 'key',
          cryptoVersion: CURRENT_CRYPTO_VERSION,
          expiresIn: input.expiresIn,
          ciphertext: encrypted.ciphertext,
          nonce: encrypted.nonce,
        });
        setReadKey(encrypted.key);
        if (modeChanged) {
          setShowSharePanel(true);
          setHighlightSharePanel(true);
        }
        setStatusNotice(
          modeChanged
            ? 'Encryption converted to Key Mode. Save your new Read & Management Links below.'
            : 'Note re-encrypted with a fresh nonce and saved.',
        );
        setView({
          kind: 'view',
          note: {
            ...updated,
            encryptionMode: 'key',
            ciphertext: encrypted.ciphertext,
            nonce: encrypted.nonce,
          },
          payload: input.payload,
        });
        return;
      }

      const encrypted = await encryptPasswordNoteClient({
        noteId: existing.id,
        slug: existing.slug,
        payload: input.payload,
        password: input.password ?? '',
        kdfParams: ARGON2ID_V1_DEFAULT,
      });
      const updated = await updateNoteApi(slug, managementToken, {
        expectedRevision: existing.revision,
        encryptionMode: 'password',
        cryptoVersion: CURRENT_CRYPTO_VERSION,
        expiresIn: input.expiresIn,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        salt: encrypted.salt,
        kdfParams: encrypted.kdfParams,
      });
      setReadKey(undefined);
      if (modeChanged) {
        setShowSharePanel(true);
        setHighlightSharePanel(true);
      }
      setStatusNotice('Note re-encrypted with Password Mode and saved.');
      setView({
        kind: 'view',
        note: {
          ...updated,
          encryptionMode: 'password',
          ciphertext: encrypted.ciphertext,
          nonce: encrypted.nonce,
          salt: encrypted.salt,
          kdfParams: encrypted.kdfParams,
        },
        payload: input.payload,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'REVISION_CONFLICT') {
        setActionError(
          'This note was modified elsewhere (revision conflict). Copy your edits, reload the note, and try again.',
        );
      } else {
        setActionError(err instanceof Error ? err.message : 'Failed to update note.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockKey = async (key: string) => {
    if (view.kind !== 'locked' || view.note.encryptionMode !== 'key') return;
    setBusy(true);
    setActionError(null);
    try {
      const payload = await decryptKeyModeNote({
        noteId: view.note.id,
        slug: view.note.slug,
        cryptoVersion: view.note.cryptoVersion,
        ciphertext: view.note.ciphertext,
        nonce: view.note.nonce,
        key,
      });
      setReadKey(key);
      setView({ kind: 'view', note: view.note, payload });
    } catch (err) {
      setActionError(
        err instanceof ScriptaCryptoError
          ? err.message
          : 'Invalid decryption key or tampered ciphertext.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockPassword = async (password: string) => {
    if (view.kind !== 'locked' || view.note.encryptionMode !== 'password') return;
    setBusy(true);
    setActionError(null);
    try {
      const payload = await decryptPasswordNoteClient({
        noteId: view.note.id,
        slug: view.note.slug,
        cryptoVersion: view.note.cryptoVersion,
        ciphertext: view.note.ciphertext,
        nonce: view.note.nonce,
        salt: view.note.salt,
        kdfParams: view.note.kdfParams,
        password,
      });
      setView({ kind: 'view', note: view.note, payload });
    } catch (err) {
      setActionError(
        err instanceof ScriptaCryptoError
          ? err.message
          : 'Incorrect password or tampered ciphertext.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateExpiration = async (preset: ExpirationPreset) => {
    if ((view.kind !== 'view' && view.kind !== 'locked') || !managementToken) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await updateNoteSettingsApi(slug, managementToken, {
        expectedRevision: view.note.revision,
        expiresIn: preset,
      });
      const updatedNote = {
        ...view.note,
        revision: updated.revision,
        updatedAt: updated.updatedAt,
        expiresAt: updated.expiresAt,
      };
      if (view.kind === 'view') {
        setView({ kind: 'view', note: updatedNote, payload: view.payload });
      } else {
        setView({
          kind: 'locked',
          note: updatedNote as Extract<GetNoteResponse, { encryptionMode: 'key' | 'password' }>,
        });
      }
      setStatusNotice(`Expiration updated to ${new Date(updated.expiresAt).toLocaleString()}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update expiration.');
    } finally {
      setBusy(false);
    }
  };

  const handleRotateToken = async () => {
    if ((view.kind !== 'view' && view.kind !== 'locked') || !managementToken) return;
    setBusy(true);
    setActionError(null);
    try {
      const nextMgmt = await generateManagementToken();
      const rotated = await rotateManagementTokenApi(slug, managementToken, {
        expectedRevision: view.note.revision,
        newManagementTokenHash: nextMgmt.tokenHash,
      });
      setManagementToken(nextMgmt.token);
      const updatedNote = {
        ...view.note,
        revision: rotated.revision,
        updatedAt: rotated.updatedAt,
      };
      if (view.kind === 'view') {
        setView({ kind: 'view', note: updatedNote, payload: view.payload });
      } else {
        setView({
          kind: 'locked',
          note: updatedNote as Extract<GetNoteResponse, { encryptionMode: 'key' | 'password' }>,
        });
      }
      setShowSharePanel(true);
      setHighlightSharePanel(true);
      setStatusNotice(
        'Management token rotated. The previous management link is now invalid — save your new link above.',
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to rotate management token.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNote = async () => {
    if (!managementToken) return;
    setBusy(true);
    setActionError(null);
    try {
      await deleteNoteApi(slug, managementToken);
      setReadKey(undefined);
      setManagementToken(undefined);
      setShowSharePanel(false);
      setView({ kind: 'deleted' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete note.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualManageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualManageError(null);
    const trimmed = manualManageToken.trim();
    try {
      if (decodeBase64Url(trimmed).byteLength !== MANAGEMENT_TOKEN_BYTES) {
        setManualManageError('Management token must be a 256-bit (43-char) Base64URL string.');
        return;
      }
    } catch {
      setManualManageError('Invalid Base64URL token.');
      return;
    }
    setManagementToken(trimmed);
    setManualManageToken('');
    setShowManageTokenForm(false);
  };

  if (view.kind === 'loading') {
    return (
      <div className="py-5 text-center text-body-secondary">
        <div className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
        Loading /{slug}…
      </div>
    );
  }

  if (view.kind === 'error') {
    return (
      <div className="alert alert-danger" role="alert">
        <h1 className="h5">Unable to load note</h1>
        <p className="mb-3">{view.message}</p>
        <button
          type="button"
          className="btn btn-outline-danger btn-sm"
          onClick={() => void loadNote(readKey)}
        >
          Retry
        </button>
      </div>
    );
  }

  if (view.kind === 'deleted') {
    return (
      <div className="scripta-card p-4 text-center" data-testid="note-deleted-state">
        <h1 className="h4 mb-2">Note Deleted</h1>
        <p className="text-body-secondary mb-3">
          <code>/{slug}</code> has been permanently removed and locked against immediate reuse.
        </p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('/')}>
          Return to Homepage
        </button>
      </div>
    );
  }

  if (view.kind === 'create') {
    return (
      <NoteEditorView
        mode="create"
        slug={slug}
        theme={theme}
        busy={busy}
        errorMessage={actionError}
        onDirtyChange={onDirtyChange}
        onSave={handleCreateNote}
      />
    );
  }

  if (view.kind === 'edit') {
    return (
      <NoteEditorView
        mode="edit"
        slug={slug}
        initialPayload={view.payload}
        initialEncryptionMode={view.note.encryptionMode}
        theme={theme}
        busy={busy}
        errorMessage={actionError}
        onDirtyChange={onDirtyChange}
        onSave={handleUpdateNote}
        onCancel={() => {
          setActionError(null);
          setView({ kind: 'view', note: view.note, payload: view.payload });
        }}
      />
    );
  }

  const notice = statusNotice ? (
    <div className="alert alert-success alert-dismissible fade show small" role="status">
      {statusNotice}
      <button
        type="button"
        className="btn-close"
        aria-label="Close notice"
        onClick={() => setStatusNotice(null)}
      />
    </div>
  ) : null;

  const shareLinks = showSharePanel ? (
    <ShareLinksPanel
      slug={slug}
      managementOnly={view.kind === 'locked'}
      readKey={view.kind === 'view' && view.note.encryptionMode === 'key' ? readKey : undefined}
      managementToken={managementToken}
      highlighted={highlightSharePanel}
      onDismiss={view.kind === 'view' ? () => setShowSharePanel(false) : undefined}
    />
  ) : null;

  if (view.kind === 'locked') {
    return (
      <div>
        {notice}
        {shareLinks}
        <UnlockView
          mode={view.note.encryptionMode}
          slug={slug}
          kdfParams={view.note.encryptionMode === 'password' ? view.note.kdfParams : undefined}
          errorMessage={actionError}
          busy={busy}
          initialKeyError={hadInvalidFragmentKey}
          onUnlockKey={handleUnlockKey}
          onUnlockPassword={handleUnlockPassword}
          hasManagementToken={Boolean(managementToken)}
          onApplyManagementToken={(tok) => setManagementToken(tok)}
        />
        {managementToken ? (
          <NoteManagePanel
            canEditContent={false}
            busy={busy}
            expiresAt={view.note.expiresAt}
            onStartEdit={() => {}}
            onUpdateExpiration={handleUpdateExpiration}
            onRotateToken={handleRotateToken}
            onDelete={handleDeleteNote}
          />
        ) : null}
      </div>
    );
  }

  // kind === 'view'
  const { note, payload } = view;
  const contentBytes = utf8ByteLength(payload.content);

  return (
    <article data-testid="note-viewer">
      {notice}

      {actionError ? (
        <div className="alert alert-danger small" role="alert">
          {actionError}
        </div>
      ) : null}

      {shareLinks}

      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-3">
        <div>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
            <SecurityBadge mode={note.encryptionMode} />
            <span className="badge text-bg-secondary">
              {payload.format === 'code' && payload.language
                ? LANGUAGE_METADATA[payload.language].label
                : payload.format === 'markdown'
                  ? 'Markdown'
                  : 'Plain Text'}
            </span>
            <span className="small text-body-secondary font-monospace">/{slug}</span>
          </div>
          <h1 className="h3 mb-1" data-testid="note-viewer-title">
            {payload.title || 'Untitled Note'}
          </h1>
          <div className="small text-body-secondary">
            Rev {note.revision} · {(contentBytes / 1024).toFixed(1)} KiB · Expires{' '}
            {new Date(note.expiresAt).toLocaleString()}
          </div>
        </div>

        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-outline-primary btn-sm"
            onClick={() => setShowSharePanel((v) => !v)}
            data-testid="viewer-share-btn"
          >
            {showSharePanel ? 'Hide Links' : 'Share Links'}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(payload.content);
                setCopiedContent(true);
                window.setTimeout(() => setCopiedContent(false), 1800);
              } catch {
                // Ignore clipboard errors
              }
            }}
            data-testid="viewer-copy-btn"
          >
            {copiedContent ? 'Copied!' : 'Copy'}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={() => downloadText(payload, slug)}
            data-testid="viewer-download-btn"
          >
            Download
          </button>
          {!managementToken ? (
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => setShowManageTokenForm((v) => !v)}
              data-testid="viewer-unlock-manage-btn"
            >
              Manage
            </button>
          ) : null}
          <a
            href={`/report?slug=${encodeURIComponent(slug)}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/report?slug=${encodeURIComponent(slug)}`);
            }}
            className="btn btn-outline-danger btn-sm"
          >
            Report
          </a>
        </div>
      </div>

      {showManageTokenForm && !managementToken ? (
        <form onSubmit={handleManualManageSubmit} className="scripta-card p-3 mb-3">
          <label htmlFor="viewer-manage-token" className="form-label small fw-semibold">
            Enter Management Token to Edit, Rotate, or Delete
          </label>
          <div className="input-group input-group-sm">
            <input
              id="viewer-manage-token"
              type="password"
              className="form-control font-monospace"
              value={manualManageToken}
              onChange={(e) => setManualManageToken(e.target.value)}
              autoComplete="off"
              data-testid="viewer-manage-token-input"
            />
            <button type="submit" className="btn btn-primary">
              Unlock Controls
            </button>
          </div>
          {manualManageError ? (
            <div className="text-danger small mt-1">{manualManageError}</div>
          ) : null}
        </form>
      ) : null}

      <section className="scripta-card p-3">
        {payload.format === 'plain' ? (
          <PlainTextViewer content={payload.content} />
        ) : payload.format === 'markdown' ? (
          <Suspense fallback={<div className="small text-body-secondary">Rendering Markdown…</div>}>
            <LazyMarkdownPreview content={payload.content} />
          </Suspense>
        ) : (
          <Suspense
            fallback={<div className="small text-body-secondary">Loading syntax viewer…</div>}
          >
            <LazyCodeEditor
              value={payload.content}
              language={payload.language ?? 'python'}
              readOnly
              theme={theme}
              showLineNumbers
              wordWrap={false}
              ariaLabel="Source code viewer"
            />
          </Suspense>
        )}
      </section>

      {managementToken ? (
        <NoteManagePanel
          canEditContent
          busy={busy}
          expiresAt={note.expiresAt}
          onStartEdit={() => {
            setActionError(null);
            setView({ kind: 'edit', note, payload });
          }}
          onUpdateExpiration={handleUpdateExpiration}
          onRotateToken={handleRotateToken}
          onDelete={handleDeleteNote}
        />
      ) : null}
    </article>
  );
}
