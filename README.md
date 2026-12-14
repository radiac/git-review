# git-review

A terminal UI for reviewing git diffs and annotating them for Claude.

Browse changed files, leave comments on specific lines, then export the review as structured instructions that Claude can act on directly.


## Installation

Make sure you have [uv](https://docs.astral.sh/uv/) installed, then:

```
git clone https://github.com/radiac/git-review.git
cd git-review
./install.sh    # optional
```

The `install.sh` isn't essential - it registers `git review` as a git alias pointing to the script in the current directory.


## Usage

```
git review [git diff args]
```

For example:

```
git review
git review --staged
git review HEAD~1
git review main..feature-branch
git review -- path/to/file.py
```

Untracked (new, non-ignored) files are appended after the regular diff, shown as
all-added content, so you can review and comment on them too. If you pass a `--
pathspec`, only untracked files matching it are included.

## Navigation

| Key | Action |
|-----|--------|
| `N` | Show / hide the file sidebar (Nav) |
| `B` | Toggle a blame gutter (commit and author of each line, removed lines are blamed on the old side; uncommitted lines and untracked files are blank) |
| `←` / `→` | Previous / next file. While the nav sidebar is open, `←` moves into it instead |
| Click the sidebar | Move into it and select that file |
| `↑` / `↓` (in the sidebar) | Change file |
| `Enter` / `Tab` / `→` / `Esc` (in the sidebar) | Return to the diff |
| `↑` / `↓` | Scroll one line (in review mode they move the selection instead) |
| `PgUp` / `PgDn` / `Space` | Scroll a page |
| `Ctrl+↑` / `Ctrl+↓` | Scroll one line; in full file view, jump to 5 lines before the previous / next change |
| `F` | Toggle full file view (expand all context) |
| `L` | Toggle line numbers |
| `S` | Toggle split (side-by-side) view. The review cursor stays on the new (right-hand) side of changed lines |
| `H` | Toggle syntax highlighting. Files over 5,000 lines skip it (it's slow): `H` turns red, and pressing it highlights that file only; press again to turn highlighting off everywhere |
| `R` | Reload the diff (re-runs the command, keeping your file and line) |
| `Enter` / `Tab` | Enter review mode at the first visible line |
| `Shift+↑` / `Shift+↓` (not in review mode) | Enter review mode: `Shift+↑` on the line at the bottom of the screen, `Shift+↓` on the line at the top (the first line of the diff if you haven't scrolled) |
| Click a line | Enter review mode with that line selected. In split view, click either side. Dragging still selects and copies text. |
| Double-click a line | As a click, and start a comment on it |
| `V` | Open the file in vim, at the selected line if you're in review mode on one. The diff reloads when you quit vim |
| `Alt+V` | Open the file in VS Code (`code <repo> --goto file:line`), at the selected line if you're in review mode on one. git-review keeps running; press `R` to pick up edits |
| `C` | On the summary page: send the review to Claude (below). Elsewhere, a dialog offers (1) that, (2) chatting to Claude about the current file, or (3) about the selected line, when you're in review mode on one. Choose with `↑` / `↓` and `Enter`, or `1`-`3`; `Esc` cancels |
| `Q` / `Esc` | Quit |
| `:` | Jump to file by number |

The footer shows each toggle's state: its letter is green when on and cyan when off.

### Choosing which Claude account runs

git-review runs `claude` (or `$CLAUDE` if set). To run it with different environment variables for some projects, for example a second `CLAUDE_CONFIG_DIR`, add a `claude_env` setting to the config file mapping a directory to variables. A project gets the variables of every directory that contains it, the deepest winning, and a value starting with `~` is expanded to your home directory:

```json
{
  "claude_env": {
    "~/work/client": {"CLAUDE_CONFIG_DIR": "~/.claude-client"}
  }
}
```

The project is the git repository root. This applies to `C` and to chatting about a file.

Toggle states (`B`, `N`, `F`, `L`, `S`, `H`) are saved immediately to `~/.config/git-review/git-review.json` (or `$XDG_CONFIG_HOME/git-review/`) and restored on the next run.

## Leaving comments

Press `Enter` or `Tab` to enter review mode. The selected line is highlighted.

| Key | Action |
|-----|--------|
| `↑` / `↓` / `Shift+↑` / `Shift+↓` / `PgUp` / `PgDn` | Move selection |
| `Ctrl+↑` / `Ctrl+↓` | Scroll viewport without moving the selection. In full file view, select the first line of the previous / next change and scroll it to the middle of the view (as far as the ends of the file allow) |
| `Enter` / `Tab` / `Space` | Open comment box for selected line |
| `Esc` | Exit review mode |

In the comment box:

| Key | Action |
|-----|--------|
| `Enter` / `Ctrl+S` | Save comment |
| `Shift+Enter` | Insert newline |
| `Esc` | Discard comment |
| `Ctrl+C` | Send the text to Claude as a prompt about this line (doesn't save a comment) |

For a whole-file comment, press `Shift+↑` from the first line to select the filename in the title bar, then `Enter`. A `●` next to the filename shows that the file has one. The diff header (`diff --git` / `---` / `+++`) isn't shown, and neither is the `@@` line in full-file view.

Lines with comments are marked with a `●` in the margin.

### Prompting Claude about a line

Instead of saving the text as a comment, `Ctrl+C` sends it straight to an interactive `claude` session that takes over the terminal ("explain this", "rewrite this as ...", anything). The prompt includes the file, the old/new line numbers, the diff lines around it and the `git diff` arguments. Select the filename in the title bar first to ask about the whole file. When you quit Claude, git-review reloads the diff and returns you to the same place. Set `$CLAUDE` to use a different binary.

## Exporting

Navigate past the last file with `→` to reach the summary page (it reads "No comments" if you haven't left any). From there:

| Key | Action |
|-----|--------|
| `Enter` / `Tab` | Edit / revise the summary text (`Ctrl+S` to save, `Esc` to discard your edits) |
| `C` | Send the review to Claude, then start the review again from the first file |

The exported format is structured for an LLM: each comment includes the filename, approximate line number, and surrounding context so Claude can locate and implement each change.

## Claude integration

Press `C` (from the summary page, or choose option 1 in the dialog from any file) to send the review to Claude. git-review hands the terminal to `claude --continue --fork-session`, with the review and the instructions for acting on it as the prompt, so Claude locates each annotated position in the code and implements the instructions. Nothing is written to disk. When you quit Claude, git-review reloads the diff and clears the review, which has been sent. From the summary page you then start again from the first file; from anywhere else you carry on where you were.

The review travels on Claude's command line, so it has a size limit. Once it passes about 75 KB (checked each time you save a comment or the summary) it is sent to Claude straight away, with a note asking Claude to tell you that the review window size limit was reached. When you come back you can carry on reviewing the rest.
