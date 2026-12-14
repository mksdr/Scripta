import { useEffect, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers as lineNumbersExt,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import type { CodeLanguage } from '@scripta/protocol';
import type { ResolvedTheme } from '../hooks/useTheme.ts';
import { loadCodeMirrorLanguage } from './languages.ts';

export interface CodeEditorProps {
  readonly value: string;
  readonly onChange?: (next: string) => void;
  readonly language?: CodeLanguage;
  readonly readOnly?: boolean;
  readonly theme: ResolvedTheme;
  readonly showLineNumbers?: boolean;
  readonly wordWrap?: boolean;
  readonly ariaLabel?: string;
}

export default function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  theme,
  showLineNumbers = true,
  wordWrap = false,
  ariaLabel = 'Code editor',
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const langCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const readOnlyCompartment = useRef(new Compartment());
  const lineNumbersCompartment = useRef(new Compartment());
  const wrapCompartment = useRef(new Compartment());

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        highlightSelectionMatches(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
        langCompartment.current.of([]),
        themeCompartment.current.of(
          theme === 'dark'
            ? oneDark
            : syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        ),
        readOnlyCompartment.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        lineNumbersCompartment.current.of(showLineNumbers ? lineNumbersExt() : []),
        wrapCompartment.current.of(wordWrap ? EditorView.lineWrapping : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally initialize EditorView once per mount; compartments update dynamically below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Synchronize external value updates (e.g., loading a different note)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Dynamically load and swap language grammar
  useEffect(() => {
    let cancelled = false;
    const view = viewRef.current;
    if (!view) return;

    if (!language) {
      view.dispatch({ effects: langCompartment.current.reconfigure([]) });
      return;
    }

    void loadCodeMirrorLanguage(language).then((ext) => {
      if (cancelled || !viewRef.current) return;
      viewRef.current.dispatch({
        effects: langCompartment.current.reconfigure(ext),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [language]);

  // Update theme compartment
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.current.reconfigure(
        theme === 'dark' ? oneDark : syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      ),
    });
  }, [theme]);

  // Update read-only compartment
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Update line numbers & wrapping
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        lineNumbersCompartment.current.reconfigure(showLineNumbers ? lineNumbersExt() : []),
        wrapCompartment.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
      ],
    });
  }, [showLineNumbers, wordWrap]);

  return <div ref={hostRef} className="scripta-cm-host" data-testid="codemirror-editor" />;
}
