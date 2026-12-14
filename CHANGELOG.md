# Changelog

## 0.2.0

- **`Alt+V` opens the file in VS Code** — at the selected line in review mode (like `V` for vim), in the window for the repo. git-review keeps running, so press `R` to pick up edits.
- **Switching between full file and diff keeps your place** — the selected line (or, with nothing selected, the line in the middle of the screen) stays selected and is scrolled to the middle of the screen, as far as the ends of the file allow. If it isn't in the other view, the closest visible line is selected instead.
- **Returning to a selected line centres it** — after Claude or vim, the reload used to keep the line wherever it was, which could leave it at the very bottom of the screen. It's now centred (the closest visible line is used if the selected one has gone from the diff).
- **Single click selects a line** — clicking a line enters review mode with that line selected (either side, in split view); double-click still starts a comment on it. Dragging to select text is unaffected.
- **Claude's prompts no longer mention the git-review skill** — it's gone, so there's nothing for it to clash with.
- **Reviews go straight to Claude, and git-review keeps running** — `C` (and option 1 in the `C` dialog) runs `claude --continue --fork-session` with the review and the instructions for acting on it as its prompt, then returns to git-review, which reloads the diff and clears the sent review. From the summary page you start again from the first file; from anywhere else you stay where you were. **`W` and `.git-review` are gone**, and with them the `/git-review` Claude command (`claude/git-review.md`; `install.sh` no longer installs it, so delete your installed copy). The review is sent automatically once it passes 75 KB, checked each time you save a comment or the summary, with a note asking Claude to say that the review window size limit was reached.
- **`Ctrl+↑` / `Ctrl+↓` in review mode centre the change** — in full file view they select the first line of the previous / next change and scroll it to the middle of the view (or as far as the ends of the file allow). Outside review mode they still jump to 5 lines before the change.
- **Split view reviews the new side** — on a changed line the review cursor now lands on the right-hand (new) version instead of stopping on the old one first, so `↓` no longer takes an extra press. Lines that were only deleted still get the cursor. Double-clicking the left side still selects the old line.
- **Comment box keys** — `Esc` now discards the comment (it used to save it), and `Ctrl+C` prompts Claude (it used to discard; prompting was `Ctrl+P`). `Enter` and `Ctrl+S` save. The summary editor matches: `Esc` discards your edits (it used to save them), `Ctrl+S` saves, and `Ctrl+C` no longer discards.
- **Claude continues your last conversation** — `C` and "chat about this file" run `claude --continue --fork-session`, so they pick up the most recent conversation in the directory as a fork, leaving the original session untouched (or start a new one if there isn't one).
- **Set Claude's environment per project** — a `claude_env` setting in `git-review.json` maps directories to environment variables, e.g. `{"claude_env": {"~/work/client": {"CLAUDE_CONFIG_DIR": "~/.claude-client"}}}`, for running a second Claude account. Every directory containing the project applies, the deepest winning; `~` in a value is expanded. Saving a toggle no longer discards settings that aren't toggles.
- **`↑` / `↓` scroll, `Shift+↑` / `Shift+↓` enter review mode** — outside review mode plain arrows scroll one line, and `Shift+↑` / `Shift+↓` enter review mode (`Shift+↑` on the line at the bottom of the screen, `Shift+↓`, like `Enter`, on the line at the top). Once in review mode both pairs move the cursor; `Ctrl+↑` / `Ctrl+↓` scroll without moving it. In the file sidebar, and on the summary page, plain `↑` / `↓` work as before.
- **Big files open much faster** — the diff view now turns only the rows on screen into styled text instead of every row up front. Opening a 36,000-line `package-lock.json` in full + split + line numbers view went from about 5s to about 1.5s. Scrolling, review mode, double-click to comment and mouse selection/copy work as before.
- **`V` opens the file in vim** — at the selected line in review mode (a removed line opens at the next line that still exists), otherwise at the top. The diff reloads when you quit vim.
- **Footer shows toggle state** — the first letter of Lines, Nav, Blame, Split, Highlight and Full is green when on and cyan when off.
- **Big files skip highlighting** — files over 5,000 lines aren't highlighted (it can take many seconds), and `H` turns red. Press `H` to highlight that file anyway; press it again to turn highlighting off everywhere. Moving to another file restores highlighting there, since the setting was never turned off. With highlighting off, file size makes no difference.
- **`C` asks what you want** — outside the summary page it offers (1) send the review to Claude, (2) chat to Claude about this file, and (3) chat about the selected line, which only appears in review mode with a line selected. Pick with `↑` / `↓` and `Enter`, or `1`-`3`; `Esc` cancels. The diff's own keys don't act behind the dialog.
- **Title bar shows the action** — the filename is prefixed with `[   add]`, `[change]`, `[delete]` or `[rename]`, taken from the diff header and coloured green for add, red for delete and yellow for anything else.
- **Toggles are remembered** — full file, line numbers, split, highlight, blame and sidebar are saved as soon as you change them to `git-review.json` in your config directory (`$XDG_CONFIG_HOME/git-review/`, default `~/.config/git-review/`) and restored on startup. Each toggle is saved on its own, so with several instances running the most recent change to each one wins.
- **Blame gutter** — press `B` to show the commit and author of each line on the left, in unified and split views. Context and added lines are blamed on the new side of the diff and removed lines on the old side (the revision your diff args compare from, e.g. `HEAD` by default, or `A` in `A..B`). Uncommitted lines and untracked files are blank. In split view, a row shows one label: the new side's, else the removed line's.
- **File sidebar** — a list of files on the left (hidden by default), toggled with `N` (Nav). With it open, `←` or a click moves into it, `↑`/`↓` change file, and `Enter`/`Tab`/`→`/`Esc` return to the diff; the current file is selected on entry. With it closed, `←`/`→` still go to the previous/next file. Files with comments show a `●`, and a "Review Summary" entry appears once there are comments.
- **Files are sorted alphabetically** — untracked files are now interleaved with the diffed files instead of being appended at the end.
- **Double-click a line to comment on it** — enters review mode if needed, moves the cursor to that line (either side, in split view) and opens the comment box. Single clicks do nothing. Dragging to select and copy text is unaffected. Unified view now wraps long lines itself (as split view already did), so row-to-line mapping is exact: clicking and scrolling to a line now work correctly on files with wrapped lines. Wrapped continuation rows are indented under the line-number gutter.
- **Prompt Claude about a line** — in the comment box, `Ctrl+C` sends the text to an interactive `claude` session (with the file, line numbers, surrounding diff and diff command as context) instead of saving it as a comment. Quitting Claude reloads git-review at the same file and line. With the filename in the title bar selected, the prompt is about the whole file. Textual's command palette is disabled.
- **Diff header hidden** — the `diff --git` / `index` / `---` / `+++` block is no longer shown, and neither is the lone `@@` line in full-file view (normal view keeps `@@` as the hunk separator). Files with no hunks (pure renames, binary changes) still show their header, since it is all there is.
- **Whole-file comments now attach to the filename in the title bar** — in review mode press `↑` from the first line to select it, then `Enter`. It shows a `●` when the file has a whole-file comment. (This replaces commenting on the header lines.)
- **`R` now reloads** — re-runs the diff command and returns to the same file and line (found by line number, so it still lands in the right place if lines were added above). View settings (split, highlight, full, line numbers) are kept. Comments follow their file by name; if the code moved under a comment, its saved context in the summary is what Claude works from. If no diff remains, the previous view is kept.
- **Review mode is now entered with `Enter` / `Tab`** and left with `Esc` (`R` used to do both). On the summary page `Enter` / `Tab` edits the summary, replacing `R`.
- **Full-file view is now sticky** — `F` stays on as you move between files instead of resetting to the normal diff on each one. Press `F` again to turn it off.
- **Ctrl+Up / Ctrl+Down jump between changes in full-file view** — scrolls to 5 lines before the previous / next changed block. Outside full view they still scroll one line.
- **Line numbers are coloured** — green for added lines and red for removed ones, matching the `+` / `-` markers, so changes stand out when highlighting is on.
- **Highlighting is correct in hunk view too** — the whole file is lexed (via the full-context diff, fetched once per file) and each hunk line takes its colours by line number, so a hunk that starts inside a string or docstring still highlights properly.
- **The review summary is always reachable** — `→` from the last file and the sidebar's "Review Summary" entry work even with no comments, in which case it reads "No comments". `W` on it writes that to `.git-review` (clearing any earlier review); `C` still needs at least one comment.
- **`C` launches Claude** — writes the review, quits and runs `claude /git-review`, from the summary page or any time you have comments (it replaces `F` on the summary page and the Copy shortcut, since selecting text now copies it). The summary page's buttons are now Write and Claude.
- **The review is saved per project** — `.git-review` now lives in the repository root instead of `~/.git-review`, so reviews no longer leak between projects. git-review never lists it as an untracked file. The `/git-review` command (`claude/git-review.md`, installed by `install.sh`) reads it from the repo root; reinstall to update your copy.
- **Syntax highlighting** — press `H` to highlight code with pygments, using Monokai colours. It is independent of full-file view. The `+`/`-` markers keep their red/green; the rest of the line is highlighted. Each hunk is lexed as separate old and new streams so multi-line strings and docstrings highlight correctly. Falls back to git's colours for file types without a lexer. Works in unified, split and full-file views.
- **Split view** — press `S` to toggle between unified and side-by-side diffs, in both the normal and full-file views. The old side (context + removed) is on the left, the new side (context + added) on the right. Long lines wrap within their column and the shorter side is padded with blank, unnumbered rows so the columns stay aligned. With line numbers on, each side shows its own numbering.

## 0.1.5

- **Untracked files are now included in the review** — new (non-ignored) files are appended after the regular diff, synthesized against `/dev/null` so they show up as all-added content with correct line numbers, full-file view, and commenting. Respects any `-- pathspec` passed to `git review`.
- **File-level header detection is now computed per file** instead of assuming a fixed 4-line preamble, so commenting near the top of a new-file diff (which has an extra `new file mode` line) correctly counts as a whole-file comment.

## 0.1.4

- **Shift+Enter now actually works** — most terminals send `ctrl+j` for Shift+Enter; the binding now targets that directly so inserting a newline in the comment box works as expected.
- **File-level comments** — commenting while on one of the top 4 header lines (the `diff --git` / `---` / `+++` block) creates a whole-file comment. These render as `--- file.py (full file)` in the review output with no line-context snippet, and the comment label shows "(whole file)" while editing.
- **Forward to Claude** — pressing `F` on the summary page (or the new button) writes the review to `~/.git-review` and immediately launches `claude /git-review`.
- **Ctrl+Up / Ctrl+Down scroll the viewport** independently of the review cursor — the cursor clamps to the visible area rather than scrolling with the viewport.
- **Scroll fixes** — page-up/down and `ensure_line_visible` now use `scroll_to(animate=False)` instead of direct `scroll_y` assignment, fixing jerky/incorrect scroll positions.

## 0.1.3

- **Shift+Enter now reliably inserts a newline** in the comment box — switched from `_on_key` interception to Textual's `BINDINGS` system so `enter` is bound to submit and `shift+enter` falls through to TextArea's natural newline handling.
- **W saves mid-review** — pressing `w` while browsing files (before the summary page) writes current comments to `~/.git-review` with a `# (reviewed to <file>)` marker and shows "Saved" feedback without quitting.
- **Tab opens comment field** — `tab` now opens the comment box in review mode (same as `enter`), with `priority=True` so it beats Textual's focus-cycle handling.
- **W shown in footer** — the key hint bar now includes `W`rite.

## 0.1.2

- **Comment indicators stay in the right place** when switching between diff and full-file view. The indicator position is calculated from the actual file line numbers and cached, so toggling full view no longer shifts markers or corrupts the review output.
- **Review report context is frozen at save time** — switching views after writing a comment no longer changes the code snippet captured in the report.

## 0.1.1

- **Review summary is now editable** — press `R` on the summary page to revise the text before writing or copying. Ctrl+S saves, Esc discards.
- **Write now quits** — pressing `W` on the summary page writes to `~/.git-review` and exits immediately.
- **Comment input now works like Claude Code** — `Enter` submits a comment, `Shift+Enter` inserts a newline.
- **`Enter` and `Tab` enter review mode** when browsing, and open the comment box when already in review mode.
- **Text selection and copy now work** — mouse reporting is disabled so terminal-native selection and Ctrl+Shift+C work as normal.
- **Arrow keys fixed in comment/revise mode** — left/right no longer change file while typing; cursor movement works correctly.

## 0.1.0

- Initial release.
