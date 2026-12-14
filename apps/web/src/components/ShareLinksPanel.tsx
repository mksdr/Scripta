import { useState } from 'react';
import { buildManagementUrl, buildReadUrl } from '@scripta/crypto/core';
import { en } from '../i18n/en.ts';

export interface ShareLinksPanelProps {
  readonly slug: string;
  readonly readKey?: string;
  readonly managementToken?: string;
  readonly managementOnly?: boolean;
  readonly highlighted?: boolean;
  readonly onDismiss?: () => void;
}

export function ShareLinksPanel({
  slug,
  readKey,
  managementToken,
  managementOnly = false,
  highlighted = false,
  onDismiss,
}: ShareLinksPanelProps) {
  const [revealManage, setRevealManage] = useState(false);
  const [copiedField, setCopiedField] = useState<'read' | 'manage' | null>(null);

  const origin = window.location.origin;
  const readUrl = buildReadUrl(origin, slug, readKey);
  const manageUrl = managementToken
    ? buildManagementUrl(origin, slug, managementToken, readKey)
    : null;

  const copyText = async (value: string, field: 'read' | 'manage') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Fallback: leave text selectable in input
    }
  };

  return (
    <section
      className={`card mb-3 ${highlighted ? 'border-primary' : ''}`}
      aria-label="Share and management links"
      data-testid="share-links-panel"
    >
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
          <div>
            <h2 className="h6 mb-1">
              {managementOnly ? en.share.manageLinkLabel : en.share.heading}
            </h2>
            {!managementOnly && (
              <p className="small text-body-secondary mb-0">{en.share.subtitle}</p>
            )}
          </div>
          {onDismiss ? (
            <button
              type="button"
              className="btn-close"
              aria-label="Dismiss links panel"
              onClick={onDismiss}
            />
          ) : null}
        </div>

        {!managementOnly && (
          <div className="mb-3">
            <label htmlFor="read-share-url" className="form-label small fw-semibold mb-1">
              {en.share.readLinkLabel}
            </label>
            <div className="input-group input-group-sm">
              <input
                id="read-share-url"
                type="text"
                readOnly
                className="form-control scripta-url-box"
                value={readUrl}
                data-testid="read-url-input"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="btn btn-outline-primary"
                onClick={() => void copyText(readUrl, 'read')}
                data-testid="copy-read-url-btn"
              >
                {copiedField === 'read' ? en.share.copied : en.share.copyReadBtn}
              </button>
            </div>
            <div className="form-text">{en.share.readLinkHint}</div>
          </div>
        )}

        {manageUrl ? (
          <div className="p-2 rounded border border-danger-subtle bg-danger-subtle bg-opacity-10">
            <div className="d-flex align-items-center justify-content-between flex-wrap gap-1 mb-1">
              <label
                htmlFor="manage-private-url"
                className="form-label small fw-semibold text-danger-emphasis mb-0"
              >
                {en.share.manageLinkLabel}
              </label>
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none"
                onClick={() => setRevealManage((v) => !v)}
                data-testid="toggle-manage-url-btn"
              >
                {revealManage ? en.share.hideManageBtn : en.share.revealManageBtn}
              </button>
            </div>
            <div className="input-group input-group-sm">
              <input
                id="manage-private-url"
                type={revealManage ? 'text' : 'password'}
                readOnly
                className="form-control scripta-url-box"
                value={manageUrl}
                data-testid="manage-url-input"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="btn btn-outline-danger"
                onClick={() => void copyText(manageUrl, 'manage')}
                data-testid="copy-manage-url-btn"
              >
                {copiedField === 'manage' ? en.share.copied : en.share.copyManageBtn}
              </button>
            </div>
            <div className="form-text text-danger-emphasis">{en.share.manageLinkWarning}</div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
