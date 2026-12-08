import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { EditorState, Compartment } from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  drawSelection,
  highlightActiveLine,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  HighlightStyle,
  syntaxHighlighting,
  bracketMatching,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";

export interface MarkdownEditorHandle {
  wrapSelection: (before: string, after?: string, placeholderText?: string) => void;
  insertLinePrefix: (prefix: string) => void;
  insertSnippet: (snippet: string) => void;
  focus: () => void;
}

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSaveShortcut?: () => void;
  theme: "light" | "dark";
}

function buildHighlightStyle(isDark: boolean) {
  return HighlightStyle.define([
    { tag: t.heading1, fontSize: "1.45em", fontWeight: "700", color: isDark ? "#f4f1ea" : "#1c1917" },
    { tag: t.heading2, fontSize: "1.28em", fontWeight: "700", color: isDark ? "#f4f1ea" : "#1c1917" },
    { tag: t.heading3, fontSize: "1.14em", fontWeight: "600", color: isDark ? "#e7e5e4" : "#292524" },
    { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "600", color: isDark ? "#d6d3d1" : "#44403c" },
    { tag: t.strong, fontWeight: "700", color: isDark ? "#fafaf9" : "#1c1917" },
    { tag: t.emphasis, fontStyle: "italic", color: isDark ? "#e7e5e4" : "#292524" },
    { tag: t.strikethrough, textDecoration: "line-through", opacity: "0.7" },
    { tag: t.link, color: isDark ? "#f59e0b" : "#b45309", textDecoration: "underline" },
    { tag: t.url, color: isDark ? "#fbbf24" : "#92400e" },
    { tag: t.monospace, fontFamily: "var(--font-mono)", color: isDark ? "#fca5a5" : "#9f1239" },
    { tag: t.quote, color: isDark ? "#a8a29e" : "#57534e", fontStyle: "italic" },
    { tag: t.meta, color: isDark ? "#78716c" : "#a8a29e" },
    { tag: t.processingInstruction, color: isDark ? "#d97706" : "#b45309" },
    { tag: t.keyword, color: isDark ? "#c084fc" : "#7e22ce" },
    { tag: t.string, color: isDark ? "#86efac" : "#15803d" },
    { tag: t.comment, color: isDark ? "#78716c" : "#78716c", fontStyle: "italic" },
    { tag: t.number, color: isDark ? "#93c5fd" : "#1d4ed8" },
  ]);
}

function buildEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      "&": {
        height: "100%",
        fontSize: "15px",
        backgroundColor: "transparent",
        color: isDark ? "#e7e5e4" : "#1c1917",
      },
      ".cm-scroller": {
        overflow: "auto",
        fontFamily: "var(--font-mono)",
        lineHeight: "1.75",
        padding: "20px 24px 80px 12px",
      },
      ".cm-content": {
        caretColor: isDark ? "#f59e0b" : "#b45309",
        maxWidth: "820px",
      },
      ".cm-gutters": {
        backgroundColor: "transparent",
        borderRight: "none",
        color: isDark ? "#57534e" : "#a8a29e",
        paddingRight: "8px",
        userSelect: "none",
      },
      ".cm-activeLine": {
        backgroundColor: isDark ? "rgba(255,255,255,0.035)" : "rgba(180,83,9,0.04)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "transparent",
        color: isDark ? "#d6d3d1" : "#57534e",
      },
      "&.cm-focused .cm-cursor": {
        borderLeftColor: isDark ? "#f59e0b" : "#b45309",
        borderLeftWidth: "2px",
      },
      "&.cm-focused .cm-selectionBackground, ::selection": {
        backgroundColor: isDark ? "rgba(245,158,11,0.25)" : "rgba(180,83,9,0.16)",
      },
      ".cm-line": {
        paddingLeft: "6px",
      },
      ".cm-placeholder": {
        color: isDark ? "#78716c" : "#a8a29e",
        fontStyle: "italic",
      },
    },
    { dark: isDark }
  );
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  ({ value, onChange, onSaveShortcut, theme }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const themeCompartment = useRef(new Compartment());
    const highlightCompartment = useRef(new Compartment());
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSaveShortcut);
    const isExternalUpdate = useRef(false);

    onChangeRef.current = onChange;
    onSaveRef.current = onSaveShortcut;

    const wrapSelection = (before: string, after = before, placeholderText = "文字") => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to);
      const inner = selected || placeholderText;
      const insert = `${before}${inner}${after}`;
      view.dispatch({
        changes: { from, to, insert },
        selection: {
          anchor: from + before.length,
          head: from + before.length + inner.length,
        },
      });
      view.focus();
    };

    const insertLinePrefix = (prefix: string) => {
      const view = viewRef.current;
      if (!view) return;
      const { from } = view.state.selection.main;
      const line = view.state.doc.lineAt(from);
      view.dispatch({
        changes: { from: line.from, to: line.from, insert: prefix },
        selection: { anchor: from + prefix.length },
      });
      view.focus();
    };

    const insertSnippet = (snippet: string) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: snippet },
        selection: { anchor: from + snippet.length },
      });
      view.focus();
    };

    useImperativeHandle(ref, () => ({
      wrapSelection,
      insertLinePrefix,
      insertSnippet,
      focus: () => viewRef.current?.focus(),
    }));

    useEffect(() => {
      if (!containerRef.current) return;
      const isDark = theme === "dark";

      const state = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          bracketMatching(),
          highlightSelectionMatches(),
          EditorView.lineWrapping,
          cmPlaceholder("開始撰寫 Markdown（支援 HTML 與 LaTeX $...$ / $$...$$）..."),
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          themeCompartment.current.of(buildEditorTheme(isDark)),
          highlightCompartment.current.of(syntaxHighlighting(buildHighlightStyle(isDark))),
          keymap.of([
            {
              key: "Mod-s",
              run: () => {
                onSaveRef.current?.();
                return true;
              },
            },
            {
              key: "Mod-b",
              run: () => {
                wrapSelection("**", "**", "粗體文字");
                return true;
              },
            },
            {
              key: "Mod-i",
              run: () => {
                wrapSelection("*", "*", "斜體文字");
                return true;
              },
            },
            {
              key: "Mod-k",
              run: () => {
                wrapSelection("[", "](https://)", "連結文字");
                return true;
              },
            },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !isExternalUpdate.current) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync external value changes (e.g. switching posts)
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (value !== current) {
        isExternalUpdate.current = true;
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
        });
        isExternalUpdate.current = false;
      }
    }, [value]);

    // Sync theme changes dynamically
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const isDark = theme === "dark";
      view.dispatch({
        effects: [
          themeCompartment.current.reconfigure(buildEditorTheme(isDark)),
          highlightCompartment.current.reconfigure(
            syntaxHighlighting(buildHighlightStyle(isDark))
          ),
        ],
      });
    }, [theme]);

    return <div ref={containerRef} className="cm-editor-wrapper" />;
  }
);

MarkdownEditor.displayName = "MarkdownEditor";
