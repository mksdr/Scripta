import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NoteEditorView } from '../../apps/web/src/components/NoteEditorView.tsx';

afterEach(cleanup);

function renderEditor(mode: 'create' | 'edit') {
  const onSave = vi.fn(async () => {});
  const onDirtyChange = vi.fn();
  const view = render(
    <NoteEditorView
      mode={mode}
      slug="example"
      theme="light"
      busy={false}
      errorMessage={null}
      onSave={onSave}
      onDirtyChange={onDirtyChange}
    />,
  );
  return {
    onSave,
    onDirtyChange,
    select: view.getByTestId('note-expiration-select') as HTMLSelectElement,
    save: () => fireEvent.submit(view.getByTestId('note-editor-form')),
  };
}

it('keeps the creation default', () => {
  const { save, onSave, select } = renderEditor('create');
  expect(select.value).toBe('30d');
  save();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ expiresIn: '30d' }));
});

it('only resets an existing expiration when a preset is explicitly selected', () => {
  const { save, onSave, select, onDirtyChange } = renderEditor('edit');
  expect(select.value).toBe('');
  save();
  expect(onSave).toHaveBeenLastCalledWith(
    expect.not.objectContaining({ expiresIn: expect.anything() }),
  );
  fireEvent.change(select, { target: { value: '30d' } });
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  save();
  expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ expiresIn: '30d' }));
  fireEvent.change(select, { target: { value: '' } });
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
});
