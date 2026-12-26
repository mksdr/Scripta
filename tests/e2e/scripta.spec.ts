import { expect, test } from './fixtures.ts';

function uniqueSlug(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

test.describe('Scripta End-to-End Flows', () => {
  test('Public Note — create, view, edit, and delete lifecycle', async ({ page }) => {
    const slug = uniqueSlug('e2e-pub');

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your words, your keys.' })).toBeVisible();

    // Open custom slug from homepage
    await page.getByTestId('home-custom-slug-input').fill(slug);
    await page.getByTestId('home-custom-slug-submit').click();

    await expect(page).toHaveURL(new RegExp(`/${slug}$`));
    await expect(page.getByTestId('note-editor-form')).toBeVisible();

    // Fill Public Note
    await page.getByTestId('note-title-input').fill('Public E2E Note');
    await page.getByTestId('note-encryption-select').selectOption('public');
    await page.getByTestId('note-content-input').fill('Hello from public plain text note.');
    await page.getByTestId('save-note-btn').click();

    // Verify viewer, non-E2EE badge, and Share Links panel
    await expect(page.getByTestId('note-viewer')).toBeVisible();
    const publicBadge = page.getByTestId('security-badge-public');
    await expect(publicBadge).toContainText('Server Encrypted at Rest');
    await expect(publicBadge).not.toContainText('E2EE');
    await expect(page.getByTestId('note-viewer-title')).toHaveText('Public E2E Note');
    await expect(page.getByTestId('plaintext-viewer')).toContainText(
      'Hello from public plain text note.',
    );

    // Grab Read URL & Management URL
    const readUrl = await page.getByTestId('read-url-input').inputValue();
    expect(readUrl).toContain(`/${slug}`);
    expect(readUrl).not.toContain('#manage=');

    await page.getByTestId('toggle-manage-url-btn').click();
    const manageUrl = await page.getByTestId('manage-url-input').inputValue();
    expect(manageUrl).toContain('#manage=');

    // Open Read URL cleanly in same browser -> readable without fragment
    await page.goto(readUrl);
    await expect(page.getByTestId('plaintext-viewer')).toContainText(
      'Hello from public plain text note.',
    );
    await expect(page.getByTestId('manage-panel')).toHaveCount(0);

    // Open Management URL -> fragment scrubbed, edit & delete work
    await page.goto(manageUrl);
    await expect(page.getByTestId('manage-panel')).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');

    await page.getByTestId('manage-edit-btn').click();
    await page.getByTestId('note-content-input').fill('Updated public text revision 2.');
    await page.getByTestId('save-note-btn').click();
    await expect(page.getByTestId('plaintext-viewer')).toContainText(
      'Updated public text revision 2.',
    );

    // Delete permanently
    await page.getByTestId('manage-delete-btn').click();
    await page.getByTestId('manage-delete-confirm-btn').click();
    await expect(page.getByTestId('note-deleted-state')).toBeVisible();
  });

  test('Cancelling navigation preserves the draft and browser history', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('home-create-random-btn').click();
    const draftUrl = page.url();
    const content = page.getByTestId('note-content-input');
    await content.fill('Unpublished draft');

    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(content).toHaveValue('Unpublished draft');

    page.once('dialog', (dialog) => dialog.dismiss());
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(draftUrl);
    await expect(content).toHaveValue('Unpublished draft');

    page.once('dialog', (dialog) => dialog.accept());
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL('/');
    await page.evaluate(() => history.forward());
    await expect(page).toHaveURL(draftUrl);
    await expect(content).toHaveValue('');
  });

  test('Key-Protected Note — default E2EE, wire confidentiality, fragment scrubbing, unlock, token rotate, and delete', async ({
    page,
    createContext,
  }) => {
    const secretBody = 'E2EE_KEY_MODE_SUPER_SECRET_CONTENT_42';
    const capturedBodies: string[] = [];

    page.on('request', (req) => {
      if (req.url().includes('/api/v1/notes') && req.method() === 'POST') {
        capturedBodies.push(req.postData() ?? '');
      }
    });

    await page.goto('/');
    await page.getByTestId('home-create-random-btn').click();
    await expect(page.getByTestId('note-editor-form')).toBeVisible();

    // Key Mode must be selected by default
    await expect(page.getByTestId('note-encryption-select')).toHaveValue('key');
    await page.getByTestId('note-title-input').fill('Private Key Note');
    await page.getByTestId('note-content-input').fill(secretBody);
    await page.getByTestId('save-note-btn').click();

    await expect(page.getByTestId('note-viewer')).toBeVisible();
    await expect(page.getByTestId('security-badge-key')).toBeVisible();

    // Verify plaintext was NEVER transmitted over the network
    expect(capturedBodies.length).toBeGreaterThan(0);
    expect(capturedBodies[0]).not.toContain(secretBody);
    expect(capturedBodies[0]).not.toContain('Private Key Note');

    // Verify address bar has no sensitive fragment and localStorage has no keys
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    const lsKeys = await page.evaluate(() => JSON.stringify(window.localStorage));
    expect(lsKeys).not.toContain('#key=');
    expect(lsKeys).not.toContain('#manage=');

    const readUrl = await page.getByTestId('read-url-input').inputValue();
    expect(readUrl).toContain('#key=');
    expect(readUrl).not.toContain('manage=');

    await page.getByTestId('toggle-manage-url-btn').click();
    const manageUrl = await page.getByTestId('manage-url-input').inputValue();
    expect(manageUrl).toContain('#key=');
    expect(manageUrl).toContain('&manage=');

    // Open in fresh browser context WITHOUT #key -> Key Unlock screen appears
    const cleanUrl = readUrl.split('#')[0]!;
    const rawKey = new URL(readUrl).hash.replace('#key=', '');

    const readerContext = await createContext();
    const readerPage = await readerContext.newPage();
    await readerPage.goto(cleanUrl);
    await expect(readerPage.getByTestId('unlock-key-input')).toBeVisible();

    // Manual key unlock works
    await readerPage.getByTestId('unlock-key-input').fill(rawKey);
    await readerPage.getByTestId('unlock-submit-btn').click();
    await expect(readerPage.getByTestId('plaintext-viewer')).toContainText(secretBody);

    // Direct Read URL auto-decrypts and scrubs fragment
    await readerPage.goto(readUrl);
    await expect(readerPage.getByTestId('plaintext-viewer')).toContainText(secretBody);
    expect(await readerPage.evaluate(() => window.location.hash)).toBe('');
    await readerContext.close();

    // Rotate management token and delete
    await page.getByTestId('manage-rotate-token-btn').click();
    await expect(page.getByText('Management token rotated')).toBeVisible();
    await page.getByTestId('manage-delete-btn').click();
    await page.getByTestId('manage-delete-confirm-btn').click();
    await expect(page.getByTestId('note-deleted-state')).toBeVisible();
  });

  test('Password-Protected Note — Argon2id encrypt, wrong password rejection, unlock, and delete', async ({
    page,
    createContext,
  }) => {
    const slug = uniqueSlug('e2e-pw');
    const secretText = 'ARGON2ID_PASSWORD_PROTECTED_TEXT';

    await page.goto(`/${slug}`);
    await page.getByTestId('note-title-input').fill('Password Vault');
    await page.getByTestId('note-encryption-select').selectOption('password');
    await page.getByTestId('note-password-input').fill('correct-horse-battery');
    await page.getByTestId('note-password-confirm-input').fill('correct-horse-battery');
    await page.getByTestId('note-content-input').fill(secretText);
    await page.getByTestId('save-note-btn').click();

    await expect(page.getByTestId('note-viewer')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('security-badge-password')).toBeVisible();

    // Visit in a clean context -> password unlock required
    const ctx = await createContext();
    const visitor = await ctx.newPage();
    await visitor.goto(`/${slug}`);
    await expect(visitor.getByTestId('unlock-password-input')).toBeVisible();

    // Wrong password rejected cleanly
    await visitor.getByTestId('unlock-password-input').fill('wrong-password-123');
    await visitor.getByTestId('unlock-submit-btn').click();
    await expect(visitor.getByTestId('unlock-error')).toBeVisible({ timeout: 20_000 });

    // Correct password decrypts locally
    await visitor.getByTestId('unlock-password-input').fill('correct-horse-battery');
    await visitor.getByTestId('unlock-submit-btn').click();
    await expect(visitor.getByTestId('plaintext-viewer')).toContainText(secretText, {
      timeout: 20_000,
    });
    const manageUrl = await page.getByTestId('manage-url-input').inputValue();
    const lockedOwner = await ctx.newPage();
    await lockedOwner.goto(manageUrl);
    await expect(lockedOwner.getByTestId('unlock-password-input')).toBeVisible();
    await lockedOwner.getByTestId('manage-rotate-token-btn').click();
    await expect(lockedOwner.getByText('Management token rotated')).toBeVisible();
    await expect(lockedOwner.getByTestId('read-url-input')).toHaveCount(0);
    const replacementUrl = await lockedOwner.getByTestId('manage-url-input').inputValue();
    expect(replacementUrl).not.toBe(manageUrl);

    const returningOwner = await ctx.newPage();
    await returningOwner.goto(replacementUrl);
    await returningOwner.getByTestId('manage-delete-btn').click();
    await returningOwner.getByTestId('manage-delete-confirm-btn').click();
    await expect(returningOwner.getByTestId('note-deleted-state')).toBeVisible();
    await ctx.close();
  });

  test('Markdown Preview (GFM + XSS/image blocking) and Source Code Highlighting (CodeMirror 6)', async ({
    page,
  }) => {
    const mdSlug = uniqueSlug('e2e-md');
    await page.goto(`/${mdSlug}`);
    await page.getByTestId('note-title-input').fill('Markdown Demo');
    await page.getByTestId('note-format-select').selectOption('markdown');
    await page.getByTestId('note-encryption-select').selectOption('public');

    const mdContent = [
      '# Markdown Title',
      '',
      '- [x] Task done',
      '',
      '<script>window.__pwned = true;</script>',
      '![Pixel](https://evil.example/tracker.png)',
    ].join('\n');

    await page.getByTestId('note-content-input').fill(mdContent);
    await page.getByTestId('md-tab-preview').click();
    await expect(page.getByTestId('markdown-preview')).toContainText('Markdown Title');
    await expect(page.getByTestId('blocked-external-image')).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned),
    ).toBeUndefined();

    await page.getByTestId('save-note-btn').click();
    await expect(page.getByTestId('markdown-preview')).toContainText('Markdown Title');
    await expect(page.getByTestId('markdown-preview').locator('img')).toHaveCount(0);

    // Source Code note with CodeMirror 6 dynamic language loading
    const codeSlug = uniqueSlug('e2e-code');
    await page.goto(`/${codeSlug}`);
    await page.getByTestId('note-title-input').fill('Python Snippet');
    await page.getByTestId('note-format-select').selectOption('code');
    await page.getByTestId('note-language-select').selectOption('python');
    await page.getByTestId('note-encryption-select').selectOption('public');

    const cmContent = page.locator('[data-testid="codemirror-editor"] .cm-content');
    await expect(cmContent).toBeVisible();
    await cmContent.click();
    await page.keyboard.insertText('def greet():\n    return "hello"');
    const allowSave = Promise.withResolvers<void>();
    await page.route('**/api/v1/notes', async (route) => {
      await allowSave.promise;
      await route.continue();
    });
    try {
      await page.getByTestId('save-note-btn').click();
      await expect(cmContent).toHaveAttribute('contenteditable', 'false');
    } finally {
      allowSave.resolve();
    }

    await expect(page.getByTestId('note-viewer')).toBeVisible();
    await expect(page.locator('[data-testid="codemirror-editor"]')).toContainText('def greet():');
  });

  test('CodeMirror scrolls between the first and last lines of a long note', async ({ page }) => {
    await page.goto(`/${uniqueSlug('e2e-scroll')}`);
    await page.getByTestId('note-format-select').selectOption('code');
    const editor = page.getByLabel('Source code content');
    await editor.click();
    const lines = Array.from({ length: 500 }, (_, i) => `line_${i} = ${i}`);
    await page.keyboard.insertText(lines.join('\n'));

    // CodeMirror only renders part of the document. Check the visible lines after each jump.
    await editor.press('Control+Home');
    await expect(editor.getByText('line_0 = 0', { exact: true })).toBeInViewport();
    await editor.press('Control+End');
    await expect(editor.getByText('line_499 = 499', { exact: true })).toBeInViewport();
    await page.keyboard.insertText(' # end');
    await expect(editor.locator('.cm-line').last()).toHaveText('line_499 = 499 # end');
  });

  test('CodeMirror commits Korean IME input and saves the edited selection', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'IME composition uses the Chromium DevTools Protocol');
    await page.goto(`/${uniqueSlug('e2e-ime')}`);
    await page.getByTestId('note-format-select').selectOption('code');
    await page.getByTestId('note-language-select').selectOption('yaml');
    await page.getByTestId('note-encryption-select').selectOption('public');
    const editor = page.getByLabel('Source code content');
    await editor.click();
    await page.keyboard.insertText('name: ');

    const session = await page.context().newCDPSession(page);
    for (const text of ['ㅎ', '하', '한']) {
      await session.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
      await expect(editor).toHaveText(`name: ${text}`);
    }
    await session.send('Input.insertText', { text: '한' });
    await session.detach();
    await page.keyboard.insertText('글');
    await expect(editor).toHaveText('name: 한글');
    await editor.press('Shift+ArrowLeft');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('글');
    await page.keyboard.insertText('국');
    await expect(editor).toHaveText('name: 한국');

    await page.getByTestId('save-note-btn').click();
    const viewer = page.getByLabel('Source code viewer');
    await expect(viewer).toHaveAttribute('contenteditable', 'false');
    await expect(viewer).toHaveText('name: 한국');
  });

  test('Abuse report, theme switching, keyboard accessibility, and static policy pages', async ({
    page,
  }) => {
    await page.goto('/');

    // Keyboard accessibility: first Tab focuses skip-to-content link
    const skipLink = page.locator('.skip-link');
    await expect(skipLink).toBeAttached();
    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();

    // Theme switching Light -> Dark updates data-bs-theme
    await page.getByLabel('Theme').selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');

    // No horizontal overflow on current viewport (covers Desktop + Pixel 7 mobile project)
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(hasOverflow).toBe(false);

    // Static pages render
    for (const [path, heading] of [
      ['/about', 'About Scripta'],
      ['/privacy', 'Privacy Policy'],
      ['/security', 'Security Architecture'],
      ['/terms', 'Terms of Service'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    }

    // Abuse report submission
    await page.goto('/report?slug=sample-report-target');
    await page.getByTestId('report-details-input').fill('Automated E2E abuse report test.');
    await page.getByTestId('report-submit-btn').click();
    await expect(page.getByTestId('report-success')).toBeVisible();
  });
});
