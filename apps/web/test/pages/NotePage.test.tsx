import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptKeyModeNote,
  encryptKeyModeNote,
  encryptPasswordModeNote,
  encodeBase64Url,
  hashManagementToken,
  parseNoteFragment,
} from '@scripta/crypto';
import {
  CURRENT_CRYPTO_VERSION,
  createNoteRequestSchema,
  type NotePayload,
} from '@scripta/protocol';
import { en } from '../../src/i18n/en.ts';
import { NotePage } from '../../src/pages/NotePage.tsx';

const meta = {
  id: 'e6fb6170-11ad-45a0-bbc1-dfda55ba8832',
  slug: 'example',
  cryptoVersion: CURRENT_CRYPTO_VERSION,
  revision: 3,
  createdAt: '2026-02-01T00:00:00Z',
  updatedAt: '2026-02-02T00:00:00Z',
  expiresAt: '2026-03-01T00:00:00Z',
};
const payload: NotePayload = {
  version: 1,
  format: 'plain',
  title: 'Example',
  content: 'Original text',
};
const publicNote = { ...meta, encryptionMode: 'public', payload };
const token = 'A'.repeat(43);
const fetchMock = vi.fn<typeof fetch>();

async function keyNote() {
  const { key, ...encrypted } = await encryptKeyModeNote({
    noteId: meta.id,
    slug: meta.slug,
    payload,
  });
  return { key, note: { ...meta, encryptionMode: 'key', ...encrypted } };
}

function openNote(suffix = '') {
  window.history.replaceState(null, '', '/example' + suffix);
  render(<NotePage slug={meta.slug} theme="light" onNavigate={vi.fn()} />);
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('NotePage loading and unlocking', () => {
  it('scrubs the URL immediately and retains the read key for retry after a network error', async () => {
    const { key, note } = await keyNote();
    fetchMock
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(Response.json(note));
    openNote('?from=inbox#key=' + key);
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?from=inbox');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to reach/);
    expect(screen.queryByTestId('note-editor-form')).not.toBeInTheDocument();

    click('Retry');
    expect(await screen.findByText(payload.content)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Note management' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api/v1/notes/example');
      expect(init).toMatchObject({
        method: 'GET',
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
      });
    }
  });

  it('rejects malformed and short keys before unlocking locally with a trimmed key', async () => {
    const { key, note } = await keyNote();
    fetchMock.mockResolvedValueOnce(Response.json(note));
    openNote();
    await screen.findByLabelText(en.unlock.keyLabel);
    change(en.unlock.keyLabel, 'not valid!');
    click(en.unlock.unlockBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/unpadded Base64URL/);
    change(en.unlock.keyLabel, 'AAAA');
    click(en.unlock.unlockBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/256-bit/);
    expect(screen.queryByText(payload.content)).not.toBeInTheDocument();

    change(en.unlock.keyLabel, '  ' + key + '  ');
    click(en.unlock.unlockBtn);
    expect(await screen.findByText(payload.content)).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('recovers from an invalid URL key when a complete link is pasted on the same page', async () => {
    const { key, note } = await keyNote();
    fetchMock.mockResolvedValueOnce(Response.json(note)).mockResolvedValueOnce(Response.json(note));
    openNote('#key=invalid!');
    expect(await screen.findByRole('alert')).toHaveTextContent(/valid decryption key/);

    window.history.replaceState(null, '', '/example#key=' + key);
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('');
    expect(await screen.findByText(payload.content)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the note locked after an empty or incorrect password and allows a local retry', async () => {
    const password = '  keep spaces  ';
    const encrypted = await encryptPasswordModeNote({
      noteId: meta.id,
      slug: meta.slug,
      payload,
      password,
    });
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...meta, encryptionMode: 'password', ...encrypted }),
    );
    openNote();
    await screen.findByLabelText(en.unlock.passwordLabel);
    click(en.unlock.unlockBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a password/);
    change(en.unlock.passwordLabel, 'wrong password');
    click(en.unlock.unlockBtn);
    expect(screen.getByLabelText(en.unlock.passwordLabel)).toBeDisabled();
    expect(await screen.findByRole('alert')).toHaveTextContent(/decryption failed/i);
    expect(screen.queryByText(payload.content)).not.toBeInTheDocument();

    change(en.unlock.passwordLabel, password);
    click(en.unlock.unlockBtn);
    expect(await screen.findByText(payload.content)).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('NotePage saving and management', () => {
  it('preserves a new draft on save failure and shares the key only after a successful retry', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'NOTE_NOT_FOUND', message: 'Not found' } }, { status: 404 }),
      )
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockImplementationOnce(async (_, init) => {
        const { id } = JSON.parse(String(init?.body));
        return Response.json({ ...meta, id, revision: 1, encryptionMode: 'key' }, { status: 201 });
      });
    openNote();
    await screen.findByLabelText('Note content');
    change('Note content', 'Confidential draft');
    click(en.editor.saveBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to reach/);
    expect(screen.getByLabelText('Note content')).toHaveValue('Confidential draft');
    expect(screen.queryByLabelText(en.share.manageLinkLabel)).not.toBeInTheDocument();

    click(en.editor.saveBtn);
    const read = await screen.findByLabelText<HTMLInputElement>(en.share.readLinkLabel);
    const manage = screen.getByLabelText<HTMLInputElement>(en.share.manageLinkLabel);
    const { key } = parseNoteFragment(new URL(read.value).hash);
    const { manage: managementToken } = parseNoteFragment(new URL(manage.value).hash);
    assert(key && managementToken);
    expect(read.value).toBe(window.location.origin + '/example#key=' + key);
    expect(manage.value).toBe(read.value + '&manage=' + managementToken);
    expect(screen.getByText('Confidential draft')).toBeVisible();

    const [url, init] = fetchMock.mock.calls[2]!;
    expect(url).toBe('/api/v1/notes');
    expect(init?.method).toBe('POST');
    const request = createNoteRequestSchema.parse(JSON.parse(String(init?.body)));
    assert(request.encryptionMode === 'key');
    expect(request.managementTokenHash).toBe(
      encodeBase64Url(await hashManagementToken(managementToken)),
    );
    const saved = await decryptKeyModeNote({
      noteId: request.id,
      slug: request.slug,
      cryptoVersion: request.cryptoVersion,
      nonce: request.nonce,
      ciphertext: request.ciphertext,
      key,
    });
    expect(saved.content).toBe('Confidential draft');
  });

  it('keeps edits available to copy on a revision conflict and restores the original on cancel', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(publicNote))
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'REVISION_CONFLICT', message: 'Conflict' } },
          { status: 409 },
        ),
      );
    openNote('#manage=' + token);
    await screen.findByText(payload.content);
    click(en.manage.editBtn);
    change('Note content', 'Unsaved changes');
    click(en.editor.saveBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /revision conflict.*copy your edits/i,
    );
    expect(screen.getByLabelText('Note content')).toHaveValue('Unsaved changes');
    expect(screen.getByRole('button', { name: en.editor.copyBtn })).toBeEnabled();
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      encryptionMode: 'public',
      expectedRevision: meta.revision,
      payload: { ...payload, content: 'Unsaved changes' },
    });

    click(en.editor.cancelBtn);
    expect(screen.getByText(payload.content)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('removes the old read key from both links when converting a key note to public', async () => {
    const { key, note } = await keyNote();
    fetchMock
      .mockResolvedValueOnce(Response.json(note))
      .mockResolvedValueOnce(Response.json({ ...meta, encryptionMode: 'public', revision: 4 }));
    openNote('#key=' + key + '&manage=' + token);
    await screen.findByText(payload.content);
    click(en.manage.editBtn);
    change(en.editor.encryptionLabel, 'public');
    click(en.editor.saveBtn);

    const base = window.location.origin + '/example';
    expect(await screen.findByLabelText(en.share.readLinkLabel)).toHaveValue(base);
    expect(screen.getByLabelText(en.share.manageLinkLabel)).toHaveValue(base + '#manage=' + token);
    expect(screen.getByText(en.modes.public)).toBeVisible();
    expect(screen.getByText(payload.content)).toBeVisible();
  });

  it('allows token rotation while locked and uses the new token and revision for expiration', async () => {
    const { note } = await keyNote();
    const rotated = {
      id: meta.id,
      slug: meta.slug,
      revision: 4,
      updatedAt: '2026-02-03T00:00:00Z',
    };
    const expiresAt = '2026-02-10T00:00:00Z';
    fetchMock
      .mockResolvedValueOnce(Response.json(note))
      .mockResolvedValueOnce(Response.json(rotated))
      .mockResolvedValueOnce(Response.json({ ...rotated, revision: 5, expiresAt }));
    openNote();
    await screen.findByLabelText(en.unlock.keyLabel);
    click(en.unlock.ownerManageToggle);
    change(en.unlock.manageTokenLabel, 'AAAA');
    click(en.unlock.applyManageBtn);
    expect(screen.getByText(/Management token must be a valid 256-bit/)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Note management' })).not.toBeInTheDocument();

    change(en.unlock.manageTokenLabel, ' ' + token + ' ');
    click(en.unlock.applyManageBtn);
    expect(screen.getByRole('button', { name: en.manage.editBtn })).toBeDisabled();
    click(en.manage.rotateBtn);
    const management = await screen.findByLabelText<HTMLInputElement>(en.share.manageLinkLabel);
    expect(screen.queryByLabelText(en.share.readLinkLabel)).not.toBeInTheDocument();
    const { manage: newToken } = parseNoteFragment(new URL(management.value).hash);
    assert(newToken);
    expect(newToken).not.toBe(token);
    const [rotateUrl, rotate] = fetchMock.mock.calls[1]!;
    expect(rotateUrl).toBe('/api/v1/notes/example/token/rotate');
    expect(rotate).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer ' + token } });
    expect(JSON.parse(String(rotate?.body))).toEqual({
      expectedRevision: meta.revision,
      newManagementTokenHash: encodeBase64Url(await hashManagementToken(newToken)),
    });

    change('New expiration', '7d');
    click(en.manage.updateExpirationBtn);
    expect(await screen.findByText(/Expiration updated to/)).toHaveTextContent(
      new Date(expiresAt).toLocaleString(),
    );
    const [settingsUrl, settings] = fetchMock.mock.calls[2]!;
    expect(settingsUrl).toBe('/api/v1/notes/example/settings');
    expect(settings).toMatchObject({
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + newToken },
    });
    expect(JSON.parse(String(settings?.body))).toEqual({
      expectedRevision: rotated.revision,
      expiresIn: '7d',
    });
    expect(screen.getByLabelText(en.unlock.keyLabel)).toBeVisible();
    expect(screen.queryByText(payload.content)).not.toBeInTheDocument();
  });

  it('keeps the working management link when rotation is rejected', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(publicNote))
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'RATE_LIMITED', message: 'Try later' } }, { status: 429 }),
      );
    openNote('#manage=' + token);
    await screen.findByText(payload.content);
    click('Share Links');
    click(en.manage.rotateBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try later');
    expect(screen.getByLabelText(en.share.manageLinkLabel)).toHaveValue(
      window.location.origin + '/example#manage=' + token,
    );
    expect(screen.getByRole('button', { name: en.manage.rotateBtn })).toBeEnabled();
  });

  it('requires confirmation for deletion and allows retry after a failed request', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(publicNote))
      .mockResolvedValueOnce(new Response('Service unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    openNote();
    await screen.findByText(payload.content);
    click('Manage');
    change('Enter Management Token to Edit, Rotate, or Delete', token);
    click('Unlock Controls');
    click(en.manage.deleteBtn);
    click('Cancel');
    expect(screen.queryByRole('button', { name: 'Confirm Delete' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    click(en.manage.deleteBtn);
    click('Confirm Delete');
    expect(await screen.findByRole('alert')).toHaveTextContent(/503/);
    expect(screen.getByText(payload.content)).toBeVisible();
    click('Confirm Delete');
    expect(await screen.findByRole('heading', { name: 'Note Deleted' })).toBeVisible();
    expect(screen.queryByText(payload.content)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Note management' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/notes/example',
      expect.objectContaining({
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token },
      }),
    );
  });
});
