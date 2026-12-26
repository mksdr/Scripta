import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CodeEditor from '../../src/editor/CodeEditor.tsx';
import { loadCodeMirrorLanguage } from '../../src/editor/languages.ts';

describe('CodeEditor', () => {
  it('distinguishes YAML core literals from quoted strings when highlighting', async () => {
    const doc = 'values: [42, 3.5, true, false, null, "42", "true", "null"]';
    const state = EditorState.create({ doc, extensions: [await loadCodeMirrorLanguage('yaml')] });
    // Check semantic tags independently of the theme and generated CSS class names.
    const highlighter = tagHighlighter([
      { tag: tags.number, class: 'number' },
      { tag: tags.bool, class: 'boolean' },
      { tag: tags.null, class: 'null' },
      { tag: tags.string, class: 'string' },
    ]);
    const tokens: [string, string][] = [];
    highlightTree(syntaxTree(state), highlighter, (from, to, style) => {
      tokens.push([doc.slice(from, to), style]);
    });
    expect(tokens).toEqual([
      ['42', 'number'],
      ['3.5', 'number'],
      ['true', 'boolean'],
      ['false', 'boolean'],
      ['null', 'null'],
      ['"42"', 'string'],
      ['"true"', 'string'],
      ['"null"', 'string'],
    ]);
  });

  it('preserves long lines and selection while toggling wrapping and read-only mode', () => {
    const value = 'first\n' + '긴 줄 '.repeat(2000) + '\n\nlast\n';
    const onChange = vi.fn();
    const props = { value, onChange, theme: 'light' } as const;
    const { rerender } = render(<CodeEditor {...props} />);
    const content = screen.getByLabelText('Code editor');
    const view = EditorView.findFromDOM(content);
    if (!view) throw new Error('Expected a mounted CodeMirror view');
    view.dispatch({ selection: { anchor: 6, head: 9 } });
    const selection = view.state.selection;

    for (const { wordWrap, readOnly } of [
      { wordWrap: true, readOnly: false },
      { wordWrap: true, readOnly: true },
      { wordWrap: false, readOnly: true },
      { wordWrap: false, readOnly: false },
    ]) {
      rerender(<CodeEditor {...props} wordWrap={wordWrap} readOnly={readOnly} />);
      expect(content.classList.contains('cm-lineWrapping')).toBe(wordWrap);
      expect(content).toHaveAttribute('contenteditable', String(!readOnly));
      expect(view.state.readOnly).toBe(readOnly);
      expect(view.state.doc.toString()).toBe(value);
      expect(view.state.selection.eq(selection)).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
    }
  });
});
