import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import MarkdownPreview from '../../apps/web/src/editor/MarkdownPreview.tsx';
import { safeMarkdownUrlTransform } from '../../apps/web/src/editor/markdown-security.ts';
import {
  ARGON2ID_V1_DEFAULT,
  CURRENT_CRYPTO_VERSION,
  validateSlug,
  type NotePayload,
} from '@scripta/protocol';
import {
  decryptKeyModeNote,
  decryptPasswordModeNote,
  encryptKeyModeNote,
  encryptPasswordModeNote,
  generateManagementToken,
  generateUuidV4,
} from '@scripta/crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST_DIR = path.resolve(__dirname, '../../apps/web/dist');

afterEach(() => {
  cleanup();
});

describe('Security — Malicious Markdown & XSS neutralization', () => {
  it('blocks script tags, inline event handlers, iframes, SVGs, and dangerous URL protocols', () => {
    const maliciousMarkdown = [
      '# Safe Heading',
      '',
      '<script>window.__xssExecuted = true; alert("xss")</script>',
      '<img src="https://evil.example/x.png" onerror="alert(1)" />',
      '<svg onload="alert(1)"><circle r="10"/></svg>',
      '<iframe src="https://evil.example/frame"></iframe>',
      '',
      '[JS Link](javascript:alert(1))',
      '[Data Link](data:text/html,<script>alert(1)</script>)',
      '[VB Link](vbscript:msgbox(1))',
      '[Safe Link](https://example.org/docs)',
      '',
      '![Tracking Pixel](https://tracker.evil.example/pixel.gif)',
      '',
      '| Col A | Col B |',
      '| ----- | ----- |',
      '| 1     | 2     |',
      '',
      '- [x] Checklist item',
      '',
      '```python',
      'print("safe code")',
      '```',
    ].join('\n');

    const { container } = render(<MarkdownPreview content={maliciousMarkdown} />);

    // Zero dangerous tags or attributes
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('object')).toBeNull();
    expect(container.querySelector('embed')).toBeNull();

    // External tracking images must NEVER render an <img> element
    expect(container.querySelector('img')).toBeNull();
    const blockedPlaceholder = container.querySelector('[data-testid="blocked-external-image"]');
    expect(blockedPlaceholder).not.toBeNull();
    expect(blockedPlaceholder?.textContent).toContain('External image blocked for privacy');

    // Dangerous links must have no javascript:, data:, or vbscript: hrefs
    const anchors = Array.from(container.querySelectorAll('a'));
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      expect(href.toLowerCase()).not.toMatch(/^(javascript|data|vbscript):/);
    }

    // Safe external link gets hardened rel and target
    const safeAnchor = anchors.find((a) => a.getAttribute('href') === 'https://example.org/docs');
    expect(safeAnchor).toBeDefined();
    expect(safeAnchor?.getAttribute('rel')).toContain('noopener');
    expect(safeAnchor?.getAttribute('rel')).toContain('noreferrer');
    expect(safeAnchor?.getAttribute('target')).toBe('_blank');

    // GFM tables & checklists render properly
    expect(container.querySelector('table')).not.toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(container.querySelector('pre code')).not.toBeNull();
  });

  it('safeMarkdownUrlTransform allows only https, http, mailto, and fragment anchors', () => {
    expect(safeMarkdownUrlTransform('https://example.com/a')).toBe('https://example.com/a');
    expect(safeMarkdownUrlTransform('http://example.com/a')).toBe('http://example.com/a');
    expect(safeMarkdownUrlTransform('mailto:security@example.com')).toBe(
      'mailto:security@example.com',
    );
    expect(safeMarkdownUrlTransform('#section-1')).toBe('#section-1');

    expect(safeMarkdownUrlTransform('javascript:alert(1)')).toBe('');
    expect(safeMarkdownUrlTransform('  JaVaScRiPt:alert(1)')).toBe('');
    expect(safeMarkdownUrlTransform('data:text/html,<b>hi</b>')).toBe('');
    expect(safeMarkdownUrlTransform('vbscript:msgbox(1)')).toBe('');
    expect(safeMarkdownUrlTransform('file:///etc/passwd')).toBe('');
  });
});

describe('Security — Client-Side Encryption Wire Confidentiality', () => {
  it('never includes plaintext, password, key, or raw management token in API payloads for Key & Password modes', async () => {
    const secretTitle = 'TOP_SECRET_TITLE_9911';
    const secretContent = 'CONFIDENTIAL_PAYLOAD_BODY_7744';
    const secretPassword = 'UltraSecretPassword!2026';

    const payload: NotePayload = {
      version: 1,
      title: secretTitle,
      format: 'plain',
      content: secretContent,
    };

    const noteId = generateUuidV4();
    const slug = 'confidential-wire-test';
    const mgmt = await generateManagementToken();

    // Key mode wire request
    const keyEnc = await encryptKeyModeNote({ noteId, slug, payload });
    const keyWireBody = JSON.stringify({
      id: noteId,
      slug,
      encryptionMode: 'key',
      cryptoVersion: CURRENT_CRYPTO_VERSION,
      expiresIn: '30d',
      managementTokenHash: mgmt.tokenHash,
      ciphertext: keyEnc.ciphertext,
      nonce: keyEnc.nonce,
    });
    expect(keyWireBody).not.toContain(secretTitle);
    expect(keyWireBody).not.toContain(secretContent);
    expect(keyWireBody).not.toContain(keyEnc.key);
    expect(keyWireBody).not.toContain(mgmt.token);

    // Password mode wire request
    const pwEnc = await encryptPasswordModeNote({
      noteId,
      slug,
      payload,
      password: secretPassword,
      kdfParams: { ...ARGON2ID_V1_DEFAULT, memoryKiB: 19_456, iterations: 2 },
    });
    const pwWireBody = JSON.stringify({
      id: noteId,
      slug,
      encryptionMode: 'password',
      cryptoVersion: CURRENT_CRYPTO_VERSION,
      expiresIn: '30d',
      managementTokenHash: mgmt.tokenHash,
      ciphertext: pwEnc.ciphertext,
      nonce: pwEnc.nonce,
      salt: pwEnc.salt,
      kdfParams: pwEnc.kdfParams,
    });
    expect(pwWireBody).not.toContain(secretTitle);
    expect(pwWireBody).not.toContain(secretContent);
    expect(pwWireBody).not.toContain(secretPassword);
    expect(pwWireBody).not.toContain(mgmt.token);

    // Tampered KDF params in AAD must reject decryption
    await expect(
      decryptPasswordModeNote({
        noteId,
        slug,
        cryptoVersion: 1,
        ciphertext: pwEnc.ciphertext,
        nonce: pwEnc.nonce,
        salt: pwEnc.salt,
        kdfParams: { ...pwEnc.kdfParams, iterations: 3 },
        password: secretPassword,
      }),
    ).rejects.toMatchObject({ code: 'DECRYPTION_FAILED' });

    // Unsupported version rejected
    await expect(
      decryptKeyModeNote({
        noteId,
        slug,
        cryptoVersion: 99,
        ciphertext: keyEnc.ciphertext,
        nonce: keyEnc.nonce,
        key: keyEnc.key,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_VERSION' });
  });

  it('rejects reserved path and normalization bypasses', () => {
    const attacks = ['API', 'Admin', 'api/', '/api', '../api', 'robots.txt', '.well-known', 'a/b'];
    for (const candidate of attacks) {
      expect(validateSlug(candidate).ok).toBe(false);
    }
  });
});

describe('Security — Production Frontend Bundle Isolation', () => {
  it('verifies no server-only secrets, DB drivers, or backend identifiers exist in apps/web/dist', async () => {
    const assetsDir = path.join(WEB_DIST_DIR, 'assets');
    let files: string[];
    try {
      files = await readdir(assetsDir);
    } catch {
      throw new Error(
        'apps/web/dist/assets was not found. Run `pnpm --filter @scripta/web build` before security checks.',
      );
    }

    const jsFiles = files.filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);

    const forbiddenStrings = [
      'DATABASE_URL',
      'PUBLIC_ENCRYPTION_KEYS',
      'PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION',
      '@neondatabase/serverless',
      'drizzle-orm',
      'slug_tombstones',
      'abuse_reports',
      'PGlite',
    ];

    for (const file of jsFiles) {
      const source = await readFile(path.join(assetsDir, file), 'utf-8');
      for (const forbidden of forbiddenStrings) {
        expect(source, `Forbidden server identifier "${forbidden}" found in ${file}`).not.toContain(
          forbidden,
        );
      }
    }
  });
});
