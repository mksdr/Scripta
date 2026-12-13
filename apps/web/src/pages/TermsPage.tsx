export function TermsPage() {
  return (
    <div className="row justify-content-center">
      <div className="col-lg-8">
        <article className="scripta-card p-4">
          <h1 className="h3 mb-3">Terms of Service</h1>
          <p>By using Scripta, you agree to use the service lawfully and responsibly.</p>
          <h2 className="h5 mt-4">Acceptable Use</h2>
          <ul>
            <li>
              Do not use Scripta to distribute malware, phishing lures, illegal content, or
              credentials obtained without authorization.
            </li>
            <li>
              Do not attempt to exhaust service storage, bypass rate limits, or squat on URL paths.
            </li>
          </ul>
          <h2 className="h5 mt-4">Moderation &amp; Availability</h2>
          <p>
            Operators may remove reported notes or lock abusive slugs without prior notice. Because
            client-encrypted notes cannot be decrypted by operators, moderation acts strictly on
            reported URLs and metadata.
          </p>
          <h2 className="h5 mt-4">No Warranty</h2>
          <p className="mb-0">
            Scripta is provided &ldquo;as is&rdquo; without warranty of any kind. Do not rely on
            ephemeral notes as your sole backup for critical information.
          </p>
        </article>
      </div>
    </div>
  );
}
