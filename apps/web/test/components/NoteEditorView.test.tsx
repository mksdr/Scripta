import { fireEvent, render, screen } from '@testing-library/react';
import { MAX_PLAINTEXT_BYTES } from '@scripta/protocol';
import { describe, expect, it, vi } from 'vitest';
import { NoteEditorView, type NoteEditorViewProps } from '../../src/components/NoteEditorView.tsx';
import { en } from '../../src/i18n/en.ts';

function renderEditor(options: Partial<NoteEditorViewProps> = {}) {
  const onSave = vi.fn<NoteEditorViewProps['onSave']>().mockResolvedValue(undefined);
  const onDirtyChange = vi.fn();
  const { unmount } = render(
    <NoteEditorView
      mode="create"
      slug="example"
      theme="light"
      busy={false}
      errorMessage={null}
      {...options}
      onSave={onSave}
      onDirtyChange={onDirtyChange}
    />,
  );
  return {
    onSave,
    onDirtyChange,
    unmount,
    save: screen.getByRole('button', { name: en.editor.saveBtn }),
  };
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('NoteEditorView', () => {
  it('blocks a draft one UTF-8 byte over the limit and accepts the exact limit', () => {
    const { onSave, save } = renderEditor();
    const atLimit = 'a'.repeat(MAX_PLAINTEXT_BYTES - 3) + '한';
    change('Note content', atLimit + '!');
    expect(save).toBeDisabled();
    fireEvent.submit(screen.getByTestId('note-editor-form'));
    expect(screen.getByRole('alert')).toHaveTextContent(/UTF-8 limit/);
    expect(onSave).not.toHaveBeenCalled();

    change('Note content', atLimit);
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSave.mock.calls[0]?.[0].payload.content).toBe(atLimit);
  });

  it('requires matching passwords of at least eight characters before saving', () => {
    const { onSave, save } = renderEditor();
    change(en.editor.encryptionLabel, 'password');
    change(en.editor.passwordLabel, '1234567');
    change(en.editor.passwordConfirmLabel, '1234567');
    fireEvent.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 8/);

    change(en.editor.passwordLabel, '12345678');
    fireEvent.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent(/do not match/);
    expect(onSave).not.toHaveBeenCalled();

    change(en.editor.passwordConfirmLabel, '12345678');
    fireEvent.click(save);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ encryptionMode: 'password', password: '12345678' }),
    );
  });

  it('omits the previous password when switching to public mode', () => {
    const { onSave, save } = renderEditor();
    change(en.editor.encryptionLabel, 'password');
    change(en.editor.passwordLabel, 'private password');
    change(en.editor.encryptionLabel, 'public');
    expect(screen.getByText(en.editor.publicWarning)).toBeVisible();
    expect(screen.queryByLabelText(en.editor.passwordLabel)).not.toBeInTheDocument();

    fireEvent.click(save);
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({ encryptionMode: 'public' });
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty('password');
  });

  it('only guards navigation while the edited note differs from its initial content', () => {
    const { onDirtyChange, unmount } = renderEditor({
      mode: 'edit',
      initialPayload: { version: 1, title: 'Draft', format: 'plain', content: 'Original' },
    });
    function preventsUnload() {
      return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    }

    expect(preventsUnload()).toBe(false);
    change('Note content', 'Changed');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(preventsUnload()).toBe(true);

    change('Note content', 'Original');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(preventsUnload()).toBe(false);

    change(en.editor.titleLabel, 'Changed title');
    expect(preventsUnload()).toBe(true);
    unmount();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(preventsUnload()).toBe(false);
  });

  it('preserves Markdown source when switching between preview, split and edit', async () => {
    const { onSave, save } = renderEditor();
    change(en.editor.formatLabel, 'markdown');
    change('Note content', '# First');
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('heading', { name: 'First' })).toBeVisible();
    expect(screen.queryByLabelText('Note content')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Split' }));
    expect(screen.getByLabelText('Markdown content')).toHaveValue('# First');
    change('Markdown content', '# Revised');
    expect(screen.getByRole('heading', { name: 'Revised' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Note content')).toHaveValue('# Revised');
    fireEvent.click(save);
    expect(onSave.mock.calls[0]?.[0].payload).toEqual({
      version: 1,
      title: '',
      format: 'markdown',
      content: '# Revised',
    });
  });
});
