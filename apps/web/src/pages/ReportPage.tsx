import { useState } from 'react';
import {
  ABUSE_REPORT_REASONS,
  MAX_REPORT_DETAILS_LENGTH,
  validateSlug,
  type AbuseReportReason,
} from '@scripta/protocol';
import { submitAbuseReportApi } from '../services/api-client.ts';

const REASON_LABELS: Record<AbuseReportReason, string> = {
  malware: 'Malware or malicious payload',
  phishing: 'Phishing or credential harvesting',
  illegal: 'Illegal content',
  harassment: 'Harassment or doxxing',
  spam: 'Spam or automated abuse',
  other: 'Other violation',
};

export function ReportPage({ initialSlug = '' }: { readonly initialSlug?: string }) {
  const [slug, setSlug] = useState(initialSlug);
  const [reason, setReason] = useState<AbuseReportReason>('phishing');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = slug.trim().replace(/^\/+/, '');
    const slugCheck = validateSlug(cleaned);
    if (!slugCheck.ok) {
      setError(slugCheck.message);
      return;
    }

    setBusy(true);
    try {
      const res = await submitAbuseReportApi({
        slug: slugCheck.slug,
        reason,
        details: details.trim() || undefined,
      });
      setSubmittedId(res.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row justify-content-center">
      <div className="col-lg-7">
        <div className="scripta-card p-4">
          <h1 className="h3 mb-2">Report Abuse</h1>
          <p className="text-body-secondary small mb-3">
            Report a URL path that violates the Terms of Service. Do not include secrets or private
            keys. Scripta does not store your IP address with abuse reports and does not confirm
            whether a reported path exists.
          </p>

          {submittedId ? (
            <div className="alert alert-success" role="status" data-testid="report-success">
              <strong>Report received.</strong> Reference ID: <code>{submittedId}</code>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} noValidate>
              {error ? (
                <div className="alert alert-danger small" role="alert">
                  {error}
                </div>
              ) : null}

              <div className="mb-3">
                <label htmlFor="report-slug" className="form-label fw-semibold">
                  Note URL Path (Slug)
                </label>
                <div className="input-group">
                  <span className="input-group-text font-monospace">/</span>
                  <input
                    id="report-slug"
                    type="text"
                    className="form-control font-monospace"
                    placeholder="example-note"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    disabled={busy}
                    data-testid="report-slug-input"
                  />
                </div>
              </div>

              <div className="mb-3">
                <label htmlFor="report-reason" className="form-label fw-semibold">
                  Reason
                </label>
                <select
                  id="report-reason"
                  className="form-select"
                  value={reason}
                  onChange={(e) => setReason(e.target.value as AbuseReportReason)}
                  disabled={busy}
                  data-testid="report-reason-select"
                >
                  {ABUSE_REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {REASON_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mb-3">
                <label htmlFor="report-details" className="form-label fw-semibold">
                  Additional Details (optional)
                </label>
                <textarea
                  id="report-details"
                  className="form-control"
                  rows={4}
                  maxLength={MAX_REPORT_DETAILS_LENGTH}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  disabled={busy}
                  data-testid="report-details-input"
                />
              </div>

              <button
                type="submit"
                className="btn btn-danger"
                disabled={busy}
                data-testid="report-submit-btn"
              >
                {busy ? 'Submitting…' : 'Submit Report'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
