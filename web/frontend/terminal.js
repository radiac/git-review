// xterm.js terminal for interactive Claude sessions. Built to static/vendor/terminal.js.
//
//   const t = createTerminal(parentElement);
//   t.write(Uint8Array|string); t.onData(cb); t.onResize(cb({cols, rows}));
//   t.fit() -> {cols, rows}; t.size(); t.focus(); t.keyboard(on); t.dispose();
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";

export function createTerminal(parent) {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const term = new Terminal({
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: coarse ? 12 : 14,
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: true,
    theme: { background: "#000000" },
  });
  const fitter = new FitAddon();
  term.loadAddon(fitter);
  term.open(parent);
  const size = () => ({ cols: term.cols, rows: term.rows });
  const fit = () => { try { fitter.fit(); } catch (e) { /* not visible yet */ } return size(); };

  // Keep the terminal (and so the pty) the size of its box, however that changes (window, sidebar)
  let raf = 0;
  const observer = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); });
  observer.observe(parent);

  // On touch screens the on-screen keyboard stays away until asked for: tapping the terminal
  // doesn't raise it (the key row covers the common keys), keyboard(true) does.
  const input = parent.querySelector("textarea");
  if (input && coarse) input.setAttribute("inputmode", "none");
  const keyboard = (on) => {
    if (!input) return;
    input.setAttribute("inputmode", on ? "text" : "none");
    if (on) { input.blur(); input.focus(); } else input.blur();
  };

  fit();
  return {
    write: (data) => term.write(data),
    onData: (cb) => term.onData(cb),
    onResize: (cb) => term.onResize(cb),
    fit, size, keyboard,
    focus: () => term.focus(),
    dispose: () => { observer.disconnect(); cancelAnimationFrame(raf); term.dispose(); },
  };
}
