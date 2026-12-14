import { Suspense, lazy, useLayoutEffect, useMemo, useState } from 'react';
import {
  DEFAULT_EXPIRATION_PRESET,
  EXPIRATION_PRESETS,
  LANGUAGE_METADATA,
  MAX_PLAINTEXT_BYTES,
  MAX_TITLE_LENGTH,
  SUPPORTED_LANGUAGES,
  utf8ByteLength,
  type CodeLanguage,
  type DocumentFormat,
  type EncryptionMode,
  type ExpirationPreset,
  type NotePayload,
} from '@scripta/protocol';
import { en } from '../i18n/en.ts';
import type { ResolvedTheme } from '../hooks/useTheme.ts';
import { useBeforeUnload } from '../hooks/useBeforeUnload.ts';

const LazyCodeEditor = lazy(() => import('../editor/CodeEditor.tsx'));
const LazyMarkdownPreview = lazy(() => import('../editor/MarkdownPreview.tsx'));

export interface NoteEditorSaveInput {
  readonly payload: NotePayload;
  readonly encryptionMode: EncryptionMode;
  readonly expiresIn: ExpirationPreset;
  readonly password?: string;
}

export interface NoteEditorViewProps {
  readonly mode: 'create' | 'edit';
  readonly slug: string;
  readonly initialPayload?: NotePayload;
  readonly initialEncryptionMode?: EncryptionMode;
  readonly theme: ResolvedTheme;
  readonly busy: boolean;
  readonly errorMessage: string | null;
  readonly onSave: (input: NoteEditorSaveInput) => Promise<void>;
  readonly onDirtyChange?: (dirty: boolean) => void;
  readonly onCancel?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function getDownloadFilename(
  title: string,
  slug: string,
  format: DocumentFormat,
  language?: CodeLanguage | null,
): string {
  const baseRaw = (title.trim() || slug || 'note').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60);
  const base = baseRaw || 'note';
  if (format === 'markdown') return `${base}.md`;
  if (format === 'code' && language) return `${base}.${LANGUAGE_METADATA[language].extension}`;
  return `${base}.txt`;
}

export function NoteEditorView({
  mode,
  slug,
  initialPayload,
  initialEncryptionMode = 'key',
  theme,
  busy,
  errorMessage,
  onSave,
  onCancel,
  onDirtyChange,
}: NoteEditorViewProps) {
  const [title, setTitle] = useState(initialPayload?.title ?? '');
  const [format, setFormat] = useState<DocumentFormat>(initialPayload?.format ?? 'plain');
  const [language, setLanguage] = useState<CodeLanguage>(initialPayload?.language ?? 'python');
  const [content, setContent] = useState(initialPayload?.content ?? '');
  const [encryptionMode, setEncryptionMode] = useState<EncryptionMode>(initialEncryptionMode);
  const [expiresIn, setExpiresIn] = useState<ExpirationPreset>(DEFAULT_EXPIRATION_PRESET);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [markdownTab, setMarkdownTab] = useState<'edit' | 'preview' | 'split'>('edit');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const isDirty = useMemo(() => {
    if (mode === 'create') {
      return (
        title.length > 0 ||
        content.length > 0 ||
        format !== 'plain' ||
        encryptionMode !== initialEncryptionMode ||
        expiresIn !== DEFAULT_EXPIRATION_PRESET
      );
    }
    return (
      title !== (initialPayload?.title ?? '') ||
      content !== (initialPayload?.content ?? '') ||
      format !== (initialPayload?.format ?? 'plain') ||
      (format === 'code' && language !== (initialPayload?.language ?? 'python')) ||
      encryptionMode !== initialEncryptionMode
    );
  }, [
    content,
    encryptionMode,
    expiresIn,
    format,
    initialEncryptionMode,
    initialPayload,
    language,
    mode,
    title,
  ]);

  useBeforeUnload(isDirty);
  useLayoutEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const contentBytes = useMemo(() => utf8ByteLength(content), [content]);
  const exceedsSizeLimit = contentBytes > MAX_PLAINTEXT_BYTES;

  const handleCopyContent = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    const filename = getDownloadFilename(title, slug, format, format === 'code' ? language : null);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    if (exceedsSizeLimit) {
      setValidationError(
        `Note exceeds the 256 KiB (${MAX_PLAINTEXT_BYTES.toLocaleString()} bytes) UTF-8 limit.`,
      );
      return;
    }

    if (encryptionMode === 'password') {
      if (password.length < 8) {
        setValidationError('Please choose a password of at least 8 characters.');
        return;
      }
      if (password !== passwordConfirm) {
        setValidationError('Passwords do not match.');
        return;
      }
    }

    const payload: NotePayload = {
      version: 1,
      title: title.slice(0, MAX_TITLE_LENGTH),
      format,
      ...(format === 'code' ? { language } : {}),
      content,
    };

    await onSave({
      payload,
      encryptionMode,
      expiresIn,
      ...(encryptionMode === 'password' ? { password } : {}),
    });
  };

  const displayError = validationError ?? errorMessage;

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate data-testid="note-editor-form">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div>
          <h1 className="h4 mb-0">
            {mode === 'create' ? en.editor.createHeading : en.editor.editHeading}{' '}
            <span className="text-body-secondary font-monospace fs-6">/{slug}</span>
          </h1>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={() => void handleCopyContent()}
            disabled={content.length === 0}
          >
            {copiedNotice ? en.share.copied : en.editor.copyBtn}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={handleDownload}
            disabled={content.length === 0}
          >
            {en.editor.downloadBtn}
          </button>
        </div>
      </div>

      {displayError ? (
        <div className="alert alert-danger small" role="alert" data-testid="editor-error">
          {displayError}
        </div>
      ) : null}

      <div className="scripta-card p-3 mb-3">
        <div className="row g-3">
          <div className="col-md-6">
            <label htmlFor="note-title" className="form-label small fw-semibold">
              {en.editor.titleLabel}
            </label>
            <input
              id="note-title"
              type="text"
              maxLength={MAX_TITLE_LENGTH}
              className="form-control form-control-sm"
              placeholder={en.editor.titlePlaceholder}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
              data-testid="note-title-input"
            />
          </div>

          <div className="col-6 col-md-3">
            <label htmlFor="note-format" className="form-label small fw-semibold">
              {en.editor.formatLabel}
            </label>
            <select
              id="note-format"
              className="form-select form-select-sm"
              value={format}
              onChange={(e) => setFormat(e.target.value as DocumentFormat)}
              disabled={busy}
              data-testid="note-format-select"
            >
              <option value="plain">{en.formats.plain}</option>
              <option value="markdown">{en.formats.markdown}</option>
              <option value="code">{en.formats.code}</option>
            </select>
          </div>

          {format === 'code' ? (
            <div className="col-6 col-md-3">
              <label htmlFor="note-language" className="form-label small fw-semibold">
                {en.editor.languageLabel}
              </label>
              <select
                id="note-language"
                className="form-select form-select-sm"
                value={language}
                onChange={(e) => setLanguage(e.target.value as CodeLanguage)}
                disabled={busy}
                data-testid="note-language-select"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {LANGUAGE_METADATA[lang].label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="col-6 col-md-3">
              <label htmlFor="note-expiration" className="form-label small fw-semibold">
                {en.editor.expirationLabel}
              </label>
              <select
                id="note-expiration"
                className="form-select form-select-sm"
                value={expiresIn}
                onChange={(e) => setExpiresIn(e.target.value as ExpirationPreset)}
                disabled={busy}
                data-testid="note-expiration-select"
              >
                {EXPIRATION_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {en.expiration[preset]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {format === 'code' ? (
            <div className="col-md-4">
              <label htmlFor="note-expiration-code" className="form-label small fw-semibold">
                {en.editor.expirationLabel}
              </label>
              <select
                id="note-expiration-code"
                className="form-select form-select-sm"
                value={expiresIn}
                onChange={(e) => setExpiresIn(e.target.value as ExpirationPreset)}
                disabled={busy}
                data-testid="note-expiration-select"
              >
                {EXPIRATION_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {en.expiration[preset]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className={format === 'code' ? 'col-md-8' : 'col-12'}>
            <label htmlFor="note-encryption-mode" className="form-label small fw-semibold">
              {en.editor.encryptionLabel}
            </label>
            <select
              id="note-encryption-mode"
              className="form-select form-select-sm"
              value={encryptionMode}
              onChange={(e) => setEncryptionMode(e.target.value as EncryptionMode)}
              disabled={busy}
              data-testid="note-encryption-select"
            >
              <option value="key">Key Mode (Default · End-to-End Encrypted)</option>
              <option value="password">Password Mode (Argon2id · End-to-End Encrypted)</option>
              <option value="public">Public Mode (Server Encrypted at Rest · Not E2EE)</option>
            </select>

            {encryptionMode === 'key' ? (
              <div className="form-text text-success-emphasis">{en.editor.keyInfo}</div>
            ) : null}
            {encryptionMode === 'public' ? (
              <div className="form-text text-warning-emphasis">{en.editor.publicWarning}</div>
            ) : null}
            {encryptionMode === 'password' ? (
              <div className="mt-2 row g-2">
                <div className="col-sm-6">
                  <label htmlFor="note-password" className="form-label small mb-1">
                    {en.editor.passwordLabel}
                  </label>
                  <input
                    id="note-password"
                    type="password"
                    autoComplete="new-password"
                    className="form-control form-control-sm"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                    data-testid="note-password-input"
                  />
                </div>
                <div className="col-sm-6">
                  <label htmlFor="note-password-confirm" className="form-label small mb-1">
                    {en.editor.passwordConfirmLabel}
                  </label>
                  <input
                    id="note-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    className="form-control form-control-sm"
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    disabled={busy}
                    data-testid="note-password-confirm-input"
                  />
                </div>
                <div className="col-12">
                  <div className="form-text text-warning-emphasis">{en.editor.passwordWarning}</div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Document content editor */}
      <div className="mb-2">
        {format === 'markdown' ? (
          <div className="d-flex align-items-center justify-content-between mb-2">
            <div className="btn-group btn-group-sm" role="group" aria-label="Markdown editor view">
              {(['edit', 'preview', 'split'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`btn ${markdownTab === tab ? 'btn-secondary' : 'btn-outline-secondary'}`}
                  onClick={() => setMarkdownTab(tab)}
                  data-testid={`md-tab-${tab}`}
                >
                  {tab === 'edit' ? 'Edit' : tab === 'preview' ? 'Preview' : 'Split'}
                </button>
              ))}
            </div>
            <span className="small text-body-secondary">
              Raw HTML disabled · External images blocked
            </span>
          </div>
        ) : null}

        {format === 'code' ? (
          <Suspense
            fallback={
              <div className="p-4 border rounded text-center text-body-secondary small">
                Loading code editor…
              </div>
            }
          >
            <LazyCodeEditor
              value={content}
              onChange={setContent}
              language={language}
              theme={theme}
              readOnly={busy}
              showLineNumbers
              wordWrap={false}
              ariaLabel="Source code content"
            />
          </Suspense>
        ) : format === 'markdown' && markdownTab === 'preview' ? (
          <div className="scripta-card p-3" style={{ minHeight: '24rem' }}>
            <Suspense
              fallback={<div className="small text-body-secondary">Rendering preview…</div>}
            >
              <LazyMarkdownPreview content={content} />
            </Suspense>
          </div>
        ) : format === 'markdown' && markdownTab === 'split' ? (
          <div className="scripta-split-grid">
            <div>
              <label htmlFor="note-content-textarea" className="visually-hidden">
                Markdown content
              </label>
              <textarea
                id="note-content-textarea"
                className="form-control scripta-editor-textarea"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write GitHub Flavored Markdown…"
                disabled={busy}
                data-testid="note-content-input"
              />
            </div>
            <div className="scripta-card p-3 overflow-auto" style={{ minHeight: '24rem' }}>
              <Suspense
                fallback={<div className="small text-body-secondary">Rendering preview…</div>}
              >
                <LazyMarkdownPreview content={content} />
              </Suspense>
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="note-content-textarea" className="visually-hidden">
              Note content
            </label>
            <textarea
              id="note-content-textarea"
              className="form-control scripta-editor-textarea"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                format === 'markdown'
                  ? 'Write GitHub Flavored Markdown…'
                  : 'Write your plain text note here…'
              }
              disabled={busy}
              data-testid="note-content-input"
            />
          </div>
        )}
      </div>

      {/* Status bar & submit actions */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3">
        <div
          className={`small ${exceedsSizeLimit ? 'text-danger fw-semibold' : 'text-body-secondary'}`}
          data-testid="byte-counter"
        >
          {content.length.toLocaleString()} chars · {formatBytes(contentBytes)} / 256.0 KiB UTF-8
        </div>

        <div className="d-flex gap-2">
          {onCancel ? (
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={onCancel}
              disabled={busy}
            >
              {en.editor.cancelBtn}
            </button>
          ) : null}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || exceedsSizeLimit}
            data-testid="save-note-btn"
          >
            {busy ? (
              <>
                <span
                  className="spinner-border spinner-border-sm me-2"
                  role="status"
                  aria-hidden="true"
                />
                {en.editor.savingBtn}
              </>
            ) : (
              en.editor.saveBtn
            )}
          </button>
        </div>
      </div>
    </form>
  );
}
