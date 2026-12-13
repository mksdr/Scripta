export interface ErrorPageProps {
  readonly title: string;
  readonly message: string;
  readonly onGoHome: () => void;
}

export function ErrorPage({ title, message, onGoHome }: ErrorPageProps) {
  return (
    <div className="row justify-content-center py-4">
      <div className="col-lg-7">
        <div className="scripta-card p-4 text-center" data-testid="error-page">
          <h1 className="h4 mb-2">{title}</h1>
          <p className="text-body-secondary mb-3">{message}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onGoHome}>
            Go to Homepage
          </button>
        </div>
      </div>
    </div>
  );
}
