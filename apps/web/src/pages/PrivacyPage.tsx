export function PrivacyPage() {
  return (
    <div className="row justify-content-center">
      <div className="col-lg-8">
        <article className="scripta-card p-4">
          <h1 className="h3 mb-3">Privacy Policy</h1>
          <p>
            Scripta is designed to minimize data collection and store only what is strictly required
            to deliver and protect the service.
          </p>
          <h2 className="h5 mt-4">What We Do Not Collect</h2>
          <ul>
            <li>No user accounts, emails, phone numbers, or OAuth identities.</li>
            <li>
              No Google Analytics, third-party telemetry, ads, tracking pixels, or browser
              fingerprinting.
            </li>
            <li>
              No tracking cookies. Only your non-sensitive Light/Dark/System UI theme preference is
              saved locally.
            </li>
            <li>No public directory, view counters, or search-engine indexing of user notes.</li>
          </ul>
          <h2 className="h5 mt-4">Protection Scope by Encryption Mode</h2>
          <ul>
            <li>
              <strong>Key Mode &amp; Password Mode (End-to-End Encrypted):</strong> Encryption and
              decryption happen entirely in your browser. Your encryption key, password, and
              plaintext title/body are never sent to Scripta servers.
            </li>
            <li>
              <strong>Public Mode (Server-Encrypted at Rest, Not E2EE):</strong> Anyone with the URL
              can read the note. The server briefly handles plaintext in memory to encrypt it with
              AES-256-GCM before writing to PostgreSQL, and never logs request or response bodies.
            </li>
          </ul>
          <h2 className="h5 mt-4">Operational Data &amp; Retention</h2>
          <p>
            Client IP addresses may be evaluated ephemerally in memory or by Cloudflare edge rate
            limiting solely to enforce abuse-prevention quotas (such as creation rate limits). Raw
            IP addresses are not stored in the Scripta PostgreSQL database or operational logs.
          </p>
          <p className="mb-0">
            Expired notes become immediately inaccessible and are removed in batches by scheduled
            cleanup jobs. Deleted or expired slugs enter a cooldown tombstone window to prevent link
            hijacking. Please note that deleting a database row does not guarantee immediate removal
            from underlying PostgreSQL point-in-time recovery snapshots until those backups roll
            off.
          </p>
        </article>
      </div>
    </div>
  );
}
