import { useMemo, useState } from 'react';

export interface PlainTextViewerProps {
  readonly content: string;
}

function renderHighlightedLine(line: string, query: string): React.ReactNode {
  if (!query) return line || '\u00A0';
  const lowerLine = line.toLowerCase();
  const lowerQuery = query.toLowerCase();

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = lowerLine.indexOf(lowerQuery, cursor);

  while (matchIdx !== -1) {
    if (matchIdx > cursor) {
      parts.push(line.slice(cursor, matchIdx));
    }
    parts.push(
      <mark key={matchIdx} className="scripta-search-mark">
        {line.slice(matchIdx, matchIdx + query.length)}
      </mark>,
    );
    cursor = matchIdx + query.length;
    matchIdx = lowerLine.indexOf(lowerQuery, cursor);
  }

  if (cursor < line.length) {
    parts.push(line.slice(cursor));
  }

  return parts.length > 0 ? parts : '\u00A0';
}

export function PlainTextViewer({ content }: PlainTextViewerProps) {
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wordWrap, setWordWrap] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const lines = useMemo(() => content.split('\n'), [content]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    const lower = content.toLowerCase();
    let count = 0;
    let pos = lower.indexOf(q, 0);
    while (pos !== -1) {
      count += 1;
      pos = lower.indexOf(q, pos + q.length);
    }
    return count;
  }, [content, searchQuery]);

  return (
    <div>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <div className="d-flex flex-wrap align-items-center gap-3">
          <div className="form-check form-check-inline mb-0">
            <input
              id="toggle-line-numbers"
              type="checkbox"
              className="form-check-input"
              checked={showLineNumbers}
              onChange={(e) => setShowLineNumbers(e.target.checked)}
            />
            <label htmlFor="toggle-line-numbers" className="form-check-label small">
              Line numbers
            </label>
          </div>
          <div className="form-check form-check-inline mb-0">
            <input
              id="toggle-word-wrap"
              type="checkbox"
              className="form-check-input"
              checked={wordWrap}
              onChange={(e) => setWordWrap(e.target.checked)}
            />
            <label htmlFor="toggle-word-wrap" className="form-check-label small">
              Word wrap
            </label>
          </div>
        </div>

        <div className="d-flex align-items-center gap-2">
          <label htmlFor="in-doc-search" className="visually-hidden">
            Search in note
          </label>
          <input
            id="in-doc-search"
            type="search"
            className="form-control form-control-sm"
            placeholder="Find in note…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '13rem' }}
          />
          {searchQuery.trim() ? (
            <span className="small text-body-secondary" aria-live="polite">
              {matchCount} {matchCount === 1 ? 'match' : 'matches'}
            </span>
          ) : null}
        </div>
      </div>

      <div
        className="scripta-plaintext-viewer py-2"
        role="region"
        aria-label="Note content"
        data-testid="plaintext-viewer"
      >
        {lines.map((line, index) => (
          <div key={index} className="scripta-plaintext-row">
            {showLineNumbers ? (
              <span className="scripta-line-number" aria-hidden="true">
                {index + 1}
              </span>
            ) : null}
            <span className={`scripta-line-text ${wordWrap ? 'scripta-wrap' : 'scripta-nowrap'}`}>
              {renderHighlightedLine(line, searchQuery.trim())}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
