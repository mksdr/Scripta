export function SecurityPage() {
  return (
    <div className="row justify-content-center">
      <div className="col-lg-8">
        <article className="scripta-card p-4">
          <h1 className="h3 mb-3">Security Architecture &amp; Honest Limitations</h1>
          <h2 className="h5 mt-3">Cryptography</h2>
          <ul>
            <li>
              <strong>Cipher:</strong> AES-256-GCM with fresh 96-bit CSPRNG nonces and 128-bit
              authentication tags on every write.
            </li>
            <li>
              <strong>Context Binding (AAD):</strong> Immutable metadata (protocol version,
              encryption mode, note UUID, slug, and KDF or server key version context) is
              authenticated in binary AAD to block ciphertext transplanting and parameter tampering.
            </li>
            <li>
              <strong>Password Mode KDF:</strong> Argon2id (64 MiB memory, 3 iterations, parallelism
              1, 128-bit random salt) executed locally in a Web Worker using WebAssembly. Safe upper
              bounds are strictly enforced before executing KDF parameters.
            </li>
            <li>
              <strong>Ownership Separation:</strong> 256-bit management tokens are stored only as
              SHA-256 hashes and verified in constant time. A management token authorizes editing or
              deletion but cannot decrypt client-encrypted notes.
            </li>
          </ul>
          <h2 className="h5 mt-4">Known Limitations (No False Claims)</h2>
          <div className="alert alert-warning small">
            <strong>Important:</strong> Browser-based client-side encryption cannot defend against a
            malicious or compromised server delivering modified JavaScript, a compromised browser or
            malicious extension, or an infected user device. Scripta has not undergone an
            independent third-party cryptographic audit and does not claim absolute
            &ldquo;zero-knowledge&rdquo; guarantees.
          </div>
          <h2 className="h5 mt-4">Lost Keys &amp; Passwords</h2>
          <p className="mb-0">
            For Key Mode and Password Mode notes, Scripta never receives your key or password and
            cannot recover lost secrets. Weak passwords remain vulnerable to offline brute-force
            attacks if an adversary obtains the stored ciphertext.
          </p>
        </article>
      </div>
    </div>
  );
}
