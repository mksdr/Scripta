export function AboutPage() {
  return (
    <div className="row justify-content-center">
      <div className="col-lg-8">
        <article className="scripta-card p-4">
          <h1 className="h3 mb-3">About Scripta</h1>
          <p className="lead">Your words, your keys.</p>
          <p>
            Scripta is an open-source, privacy-focused text sharing and note service designed around
            simplicity, verifiable client-side encryption, and minimal server metadata.
          </p>
          <h2 className="h5 mt-4">Core Philosophy</h2>
          <ul>
            <li>
              <strong>No accounts:</strong> Ownership is controlled by a cryptographic 256-bit
              management token.
            </li>
            <li>
              <strong>Your URL:</strong> Choose a custom path or generate a 134-bit random slug.
              Visiting a URL never creates a note until you explicitly save.
            </li>
            <li>
              <strong>Encrypted by default:</strong> Key Mode encrypts notes locally in your browser
              with AES-256-GCM before anything touches the network.
            </li>
            <li>
              <strong>No tracking:</strong> Zero analytics, ads, tracking cookies, third-party
              fonts, or search-engine indexing of user notes.
            </li>
            <li>
              <strong>Just text:</strong> Plain Text, GitHub Flavored Markdown (with raw HTML and
              external images disabled), and Source Code highlighting for 19 languages.
            </li>
          </ul>
          <h2 className="h5 mt-4">License</h2>
          <p className="mb-0">Scripta is open-source software released under the MIT License.</p>
        </article>
      </div>
    </div>
  );
}
