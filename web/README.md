# git-review web

A browser UI for git-review, designed to work well on a phone. Same idea as the terminal
UI: browse a diff, comment on lines, then hand the review to Claude Code. Claude runs as
a real interactive `claude` session in a terminal in the page, so it uses your Claude
Code login (no API key) and you can answer its prompts.

## Run

```
cd web
uv run git_review.py
```

It listens on `0.0.0.0:2997` and reviews the git repository it was started in: the repo is
the git root of the current directory, taken once at startup. It can't be changed from the web
or the admin site (the repo is read-only there); to review another repo, start another server
from inside it. If a review of that repo exists it is opened, otherwise one is created.
Reviews, comments and Claude run history are kept in `web/db.sqlite3`; the diff itself always
comes from git.

By default it reviews uncommitted changes (`git diff`). To review something else, set
`GIT_REVIEW_ARGS` when starting the server, e.g. `GIT_REVIEW_ARGS="--staged" uv run git_review.py`
or `GIT_REVIEW_ARGS="main..feature"`. Each distinct set of arguments is its own review.

## Login

This is Django's own auth: real users, database sessions and CSRF protection, set up by
nanodjango. Nothing is served without logging in, because the server can run `claude` and
edit files.

On first run nanodjango creates a superuser, named after your system user, with a generated
password that it prints once. To choose the password, set `DJANGO_SUPERUSER_PASSWORD` before
the first run. To add users or change a password later:

```
uv run git_review.py manage createsuperuser
uv run git_review.py manage changepassword <username>
```

Sessions last 30 days and logging out ends the session on the server. Behind ngrok (or any
proxy that sets `X-Forwarded-Proto: https`) the session and CSRF cookies are marked Secure.
The secret key is generated on first run and kept in `~/.config/git-review/secret-key`
(mode 600), or set `$GIT_REVIEW_SECRET`. Users can also be managed at `/admin/`.

## Using it

On a phone the command bar is at the bottom; on desktop it is at the top right of the header, and the file list is a sidebar beside the diff (toggle with `n`). The bar changes with what you're doing:

| State | Bar |
|-------|-----|
| Browsing | Files, previous, next, Summary, More |
| Line tapped | Edit, Comment, Claude, ✕ |
| Writing | Save, Cancel |
| Summary | Back, Reset, Send to Claude |
| Terminal | Back, Keyboard (phones only: the on-screen keyboard stays hidden until asked for), Stop |

- **Edit** opens the file in CodeMirror at that line; Save writes it to your working tree.
- **Comment** saves a comment. While writing one, **Send to Claude** (or `Ctrl+Shift+Enter`; `Ctrl+Enter` saves) sends the text straight to an interactive Claude session about that line or file, without saving it. Comments are re-found by line text if the code moves, and shown as detached if the line is gone.
- **Claude** asks a question about the line; **Send to Claude** on the summary sends all open comments. Both open an interactive session (`claude --continue --fork-session`, like the terminal UI). The terminal has a key row for Esc, Tab, arrows, Ctrl and so on.
- More: full file, wrap, syntax highlighting, side by side (wide screens only), and reopening earlier Claude sessions.

Desktop keys (shown as the bold letter on each button): `n` nav sidebar, `←`/`→` files, `↑`/`↓` or `j`/`k` lines, `c` comment, `e` edit, `a` ask Claude, `m` summary, `f` full file, `s` split, `r` reload, `Esc` deselect. With no line selected, `c` and `a` apply to the whole file; on desktop those, and reload, are buttons in the bar rather than under More. `Ctrl+S` saves in the editor.

`$CLAUDE` and the `claude_env` config setting work as in the terminal UI.

## Frontend assets

CodeMirror and xterm.js are bundled from `frontend/` into `static/vendor/`, which is
committed. To rebuild after changing `frontend/` (needs Docker; npm only ever runs in the
container, never on the host):

```
make frontend
```
