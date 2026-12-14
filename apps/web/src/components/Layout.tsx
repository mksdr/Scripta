import type { ReactNode } from 'react';
import { en } from '../i18n/en.ts';
import type { ThemePreference } from '../hooks/useTheme.ts';

export interface LayoutProps {
  readonly children: ReactNode;
  readonly currentPath: string;
  readonly navigate: (to: string) => void;
  readonly onCreateRandom: () => void;
  readonly themePreference: ThemePreference;
  readonly onThemeChange: (next: ThemePreference) => void;
}

export function Layout({
  children,
  currentPath,
  navigate,
  onCreateRandom,
  themePreference,
  onThemeChange,
}: LayoutProps) {
  const handleLinkClick = (to: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  return (
    <div className="d-flex flex-column min-vh-100">
      <a className="skip-link" href="#main-content">
        {en.nav.skipToContent}
      </a>

      <header className="scripta-navbar py-2">
        <nav
          className="container d-flex flex-wrap align-items-center justify-content-between gap-2"
          aria-label="Primary"
        >
          <div className="d-flex align-items-center gap-3">
            <a
              href="/"
              onClick={handleLinkClick('/')}
              className="text-decoration-none fw-bold fs-5 text-body d-flex align-items-center gap-2"
            >
              <img src="/favicon.svg" alt="" width={24} height={24} />
              <span>{en.brandName}</span>
            </a>
            <span className="text-body-secondary small d-none d-md-inline">{en.slogan}</span>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onCreateRandom}
              data-testid="nav-new-note-btn"
            >
              {en.nav.newNote}
            </button>

            <div className="d-flex align-items-center gap-1">
              <label htmlFor="theme-select" className="visually-hidden">
                {en.theme.label}
              </label>
              <select
                id="theme-select"
                className="form-select form-select-sm"
                aria-label={en.theme.label}
                value={themePreference}
                onChange={(e) => onThemeChange(e.target.value as ThemePreference)}
              >
                <option value="system">{en.theme.system}</option>
                <option value="light">{en.theme.light}</option>
                <option value="dark">{en.theme.dark}</option>
              </select>
            </div>
          </div>
        </nav>
      </header>

      <main id="main-content" className="container flex-grow-1 py-4" tabIndex={-1}>
        {children}
      </main>

      <footer className="scripta-footer py-3 mt-auto">
        <div className="container d-flex flex-wrap justify-content-between align-items-center gap-2 small text-body-secondary">
          <div>
            <strong>{en.brandName}</strong> — {en.slogan} · No accounts · No tracking · Open source
          </div>
          <nav aria-label="Footer" className="d-flex flex-wrap gap-3">
            {[
              { path: '/about', label: en.nav.about },
              { path: '/security', label: en.nav.security },
              { path: '/privacy', label: en.nav.privacy },
              { path: '/terms', label: en.nav.terms },
              { path: '/report', label: en.nav.report },
            ].map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={handleLinkClick(item.path)}
                className={
                  currentPath === item.path
                    ? 'link-body-emphasis fw-semibold text-decoration-underline'
                    : 'link-secondary text-decoration-none'
                }
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
