/**
 * CodeMirror setup for the "Edit" button.
 *
 * Entry point for the esbuild bundle, not a vendored third-party file.
 * After changing it, rebuild with `make frontend` (needs Docker).
 *
 *   const ed = await createEditor(parentElement, {doc, filename, line});
 *   ed.getValue(); ed.focus(); ed.destroy();
 */
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { oneDark } from "@codemirror/theme-one-dark";
import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";

const BY_EXTENSION = {
  py: () => python(), pyi: () => python(),
  js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(), jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ typescript: true, jsx: true }),
  html: () => html(), htm: () => html(), css: () => css(), json: () => json(),
  md: () => markdown(), markdown: () => markdown(),
  yml: () => yaml(), yaml: () => yaml(), sql: () => sql(), xml: () => xml(), svg: () => xml(),
  rs: () => rust(), go: () => go(), java: () => java(),
  c: () => cpp(), h: () => cpp(), cc: () => cpp(), cpp: () => cpp(), hpp: () => cpp(),
  sh: () => StreamLanguage.define(shell), bash: () => StreamLanguage.define(shell),
  zsh: () => StreamLanguage.define(shell), toml: () => StreamLanguage.define(toml),
};

function languageFor(filename) {
  const name = filename.split("/").pop();
  if (name === "Dockerfile" || name === "Makefile") return StreamLanguage.define(shell);
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  return BY_EXTENSION[ext] ? BY_EXTENSION[ext]() : null;
}

export async function createEditor(parent, { doc, filename, line = 1 }) {
  const extensions = [basicSetup, oneDark, EditorView.lineWrapping];
  const lang = languageFor(filename);
  if (lang) extensions.push(lang);
  const view = new EditorView({ state: EditorState.create({ doc, extensions }), parent });
  const target = Math.min(Math.max(line, 1), view.state.doc.lines);
  const pos = view.state.doc.line(target).from;
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  return {
    getValue: () => view.state.doc.toString(),
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
