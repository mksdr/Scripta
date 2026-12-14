import { useState } from 'react';
import { validateSlug } from '@scripta/protocol';
import { en } from '../i18n/en.ts';

export interface HomePageProps {
  readonly onCreateRandom: () => void;
  readonly onNavigate: (path: string) => void;
}

export function HomePage({ onCreateRandom, onNavigate }: HomePageProps) {
  const [slugInput, setSlugInput] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);

  const trimmed = slugInput.trim();
  const previewValidation = trimmed ? validateSlug(trimmed) : null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const res = validateSlug(slugInput.trim());
    if (!res.ok) {
      setSlugError(res.message);
      return;
    }
    setSlugError(null);
    onNavigate(`/${res.slug}`);
  };

  return (
    <div className="py-2">
      <section className="row justify-content-center text-center mb-5">
        <div className="col-lg-8">
          <h1 className="display-5 fw-bold mb-2">{en.slogan}</h1>
          <p className="lead text-body-secondary mb-4">{en.tagline}</p>

          <div className="d-flex flex-wrap justify-content-center gap-2 mb-4">
            <span className="badge rounded-pill text-bg-secondary">No accounts</span>
            <span className="badge rounded-pill text-bg-secondary">Your URL</span>
            <span className="badge rounded-pill text-bg-success">Encrypted by default</span>
            <span className="badge rounded-pill text-bg-secondary">No tracking</span>
            <span className="badge rounded-pill text-bg-secondary">Just text</span>
            <span className="badge rounded-pill text-bg-secondary">Open source</span>
          </div>

          <div className="mb-4">
            <button
              type="button"
              className="btn btn-primary btn-lg px-4"
              onClick={onCreateRandom}
              data-testid="home-create-random-btn"
            >
              {en.home.newRandomBtn}
            </button>
          </div>

          <form
            onSubmit={handleSubmit}
            className="scripta-card p-3 p-md-4 text-start mx-auto"
            style={{ maxWidth: '38rem' }}
            noValidate
          >
            <label htmlFor="home-custom-slug" className="form-label fw-semibold">
              {en.home.customUrlLabel}
            </label>
            <div className="input-group">
              <span className="input-group-text font-monospace text-body-secondary">/</span>
              <input
                id="home-custom-slug"
                type="text"
                className={`form-control font-monospace ${slugError ? 'is-invalid' : ''}`}
                placeholder={en.home.customUrlPlaceholder}
                value={slugInput}
                onChange={(e) => {
                  setSlugInput(e.target.value);
                  setSlugError(null);
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                data-testid="home-custom-slug-input"
              />
              <button
                type="submit"
                className="btn btn-outline-primary"
                data-testid="home-custom-slug-submit"
              >
                {en.home.openOrCreateBtn}
              </button>
            </div>
            {slugError ? (
              <div className="text-danger small mt-2" role="alert" data-testid="home-slug-error">
                {slugError}
              </div>
            ) : previewValidation && !previewValidation.ok ? (
              <div className="form-text text-warning-emphasis">{previewValidation.message}</div>
            ) : previewValidation && previewValidation.ok ? (
              <div className="form-text text-success-emphasis">
                URL:{' '}
                <code>
                  {window.location.origin}/{previewValidation.slug}
                </code>
              </div>
            ) : (
              <div className="form-text">{en.home.openNoteHint}</div>
            )}
          </form>
        </div>
      </section>

      <section aria-labelledby="modes-heading">
        <h2 id="modes-heading" className="h5 text-center mb-3">
          {en.home.modesTitle}
        </h2>
        <div className="row g-3">
          <div className="col-md-4">
            <div className="scripta-card p-3 h-100">
              <div className="mb-2">
                <span className="badge text-bg-success">Default · E2EE</span>
              </div>
              <h3 className="h6">{en.home.keyModeTitle}</h3>
              <p className="small text-body-secondary mb-0">{en.home.keyModeDesc}</p>
            </div>
          </div>

          <div className="col-md-4">
            <div className="scripta-card p-3 h-100">
              <div className="mb-2">
                <span className="badge text-bg-info">E2EE · Argon2id</span>
              </div>
              <h3 className="h6">{en.home.passwordModeTitle}</h3>
              <p className="small text-body-secondary mb-0">{en.home.passwordModeDesc}</p>
            </div>
          </div>

          <div className="col-md-4">
            <div className="scripta-card p-3 h-100">
              <div className="mb-2">
                <span className="badge text-bg-warning">Not E2EE</span>
              </div>
              <h3 className="h6">{en.home.publicModeTitle}</h3>
              <p className="small text-body-secondary mb-0">{en.home.publicModeDesc}</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
