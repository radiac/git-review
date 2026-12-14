# /// script
# requires-python = ">=3.11"
# dependencies = [
#     "nanodjango",
#     "pygments",
# ]
# ///
"""
git-review web UI: review git diffs from a browser (phone friendly) and hand the review
to an interactive Claude Code session running in a pty.

    cd <the repo to review>
    uv run /path/to/web/git_review.py                    # serves on 0.0.0.0:2997
    GIT_REVIEW_ARGS="--staged" uv run /path/to/...       # review something other than `git diff`
    uv run /path/to/web/git_review.py manage shell       # any other nanodjango command

It reviews the repo it was started in, and nothing else: the repo can't be chosen from the web.

The git, diff-parsing and prompt logic is forked from ../git-review.py (the Textual TUI).
Git stays the source of truth: the database only holds annotations and Claude run history.
"""

from __future__ import annotations

import base64
import fcntl
import html
import json
import os
import pty
import re
import secrets
import shlex
import signal
import struct
import subprocess
import sys
import termios
import threading
from dataclasses import dataclass
from pathlib import Path

from django.contrib import admin
from django.db import connections, models
from django.http import Http404, HttpResponse, HttpResponseRedirect, JsonResponse, StreamingHttpResponse
from django.views.decorators.csrf import ensure_csrf_cookie
from nanodjango import Django
from pygments.formatters import HtmlFormatter
from pygments.lexers import get_lexer_for_filename
from pygments.token import STANDARD_TYPES
from pygments.util import ClassNotFound

HERE = Path(__file__).resolve().parent
HOST = "0.0.0.0:2997"




# ---------------------------------------------------------------------------
# Login: Django's own auth (users, sessions, CSRF), set up by nanodjango.
#
# Nothing is served without a logged-in user, because the server can run claude and edit
# files. On first run nanodjango creates a superuser (your system username; the password is
# generated and printed once, or set DJANGO_SUPERUSER_PASSWORD). Add or change users with
#   nanodjango manage git_review.py createsuperuser | changepassword
# ---------------------------------------------------------------------------


def _secret_key() -> str:
    """$GIT_REVIEW_SECRET, else a random key generated on first run and kept (mode 600) in
    ~/.config/git-review/secret-key."""
    if os.environ.get("GIT_REVIEW_SECRET"):
        return os.environ["GIT_REVIEW_SECRET"]
    base = os.environ.get("XDG_CONFIG_HOME")
    path = (Path(base) if base else Path.home() / ".config") / "git-review" / "secret-key"
    try:
        value = path.read_text().strip()
        if value:
            return value
    except OSError:
        pass
    value = secrets.token_urlsafe(50)
    path.parent.mkdir(parents=True, exist_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(value + "\n")
    return value


class AuthMiddleware:
    """Requires a logged-in user for everything except the login page and static files.

    Sits after Django's session/auth/CSRF middleware. API calls are CSRF-checked here,
    because django-ninja exempts its views from CsrfViewMiddleware.
    """

    OPEN_PREFIXES = ("/login/", "/static/", "/pygments.css")

    def __init__(self, get_response):
        from django.middleware.csrf import CsrfViewMiddleware
        self.get_response = get_response
        self.csrf = CsrfViewMiddleware(lambda request: None)

    def __call__(self, request):
        path = request.path
        if not path.startswith(self.OPEN_PREFIXES):
            if not request.user.is_authenticated:
                if path.startswith(("/api/", "/stream/")):
                    return JsonResponse({"error": "Not logged in"}, status=401)
                from urllib.parse import quote
                return HttpResponseRedirect("/login/?next=" + quote(request.get_full_path()))
            if path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
                denied = self.csrf.process_view(request, lambda request: None, (), {})
                if denied:
                    return denied
        return self.get_response(request)


class SecureCookiesMiddleware:
    """Marks the session and CSRF cookies Secure when the browser is on https (ngrok, a
    proxy), but not on plain http, where a Secure cookie would never come back. Outermost,
    so it sees the cookies Django's own middleware sets on the way out."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.is_secure():
            for name in ("sessionid", "csrftoken"):
                if name in response.cookies:
                    response.cookies[name]["secure"] = True
        return response


app = Django(
    SECRET_KEY=_secret_key(),
    DEBUG=False,
    ALLOWED_HOSTS=["*"],
    SQLITE_DATABASE=str(HERE / "db.sqlite3"),
    MIGRATIONS_DIR="migrations",
    MIDDLEWARE=lambda m: ["git_review.SecureCookiesMiddleware", *m, "git_review.AuthMiddleware"],
    LOGIN_URL="/login/",
    LOGIN_REDIRECT_URL="/",
    SESSION_COOKIE_AGE=30 * 24 * 3600,
    CSRF_COOKIE_SAMESITE="Lax",
    # Behind ngrok/a proxy: know when the browser is really on https
    SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
    # Plain storage: no collectstatic step, web/static/ is served by the view below
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    },
)


# ---------------------------------------------------------------------------
# Config (shared with the TUI: ~/.config/git-review/git-review.json)
# ---------------------------------------------------------------------------

# Files longer than this skip syntax highlighting (it is slow)
HIGHLIGHT_MAX_LINES = 5000

# The review travels on claude's command line (Linux caps one argument at 128 KiB)
REVIEW_LIMIT_BYTES = 75_000

# Largest file the in-browser editor will open
EDIT_MAX_BYTES = 2_000_000


def config_path() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME")
    root = Path(base) if base else Path.home() / ".config"
    return root / "git-review" / "git-review.json"


def load_config() -> dict:
    try:
        data = json.loads(config_path().read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def claude_env(root: Path) -> dict[str, str]:
    """Environment variables to set when running claude for the project at `root`.

    The "claude_env" setting maps a directory to variables, e.g.
    {"claude_env": {"~/work/client": {"CLAUDE_CONFIG_DIR": "~/.claude-client"}}}.
    Every directory containing the project applies, the deepest last so it wins.
    """
    mapping = load_config().get("claude_env")
    if not isinstance(mapping, dict):
        return {}
    here = os.path.realpath(root)
    matches: list[tuple[int, dict]] = []
    for path, variables in mapping.items():
        if not (isinstance(path, str) and isinstance(variables, dict)):
            continue
        base = os.path.realpath(os.path.expanduser(path))
        if here == base or here.startswith(base.rstrip(os.sep) + os.sep):
            matches.append((len(base), variables))
    env: dict[str, str] = {}
    for _, variables in sorted(matches, key=lambda m: m[0]):
        for name, value in variables.items():
            if isinstance(name, str) and isinstance(value, str):
                env[name] = os.path.expanduser(value) if value.startswith("~") else value
    return env


def claude_command() -> str:
    return os.environ.get("CLAUDE", "claude")


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------


class Review(models.Model):
    """One diff of one repo: `git diff <diff_args>` run in `repo`."""

    repo = models.CharField(max_length=1000)
    diff_args = models.JSONField(default=list)
    summary = models.TextField(blank=True, help_text="Edited review text; empty = generated")
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated"]

    def __str__(self) -> str:
        return f"{Path(self.repo).name} {shlex.join(self.diff_args)}".strip()

    @property
    def name(self) -> str:
        return Path(self.repo).name

    @property
    def title(self) -> str:
        return str(self)

    @property
    def command(self) -> str:
        return shlex.join(["git", "diff", *self.diff_args])


class Comment(models.Model):
    class Status(models.TextChoices):
        OPEN = "open"
        SENT = "sent"
        DISMISSED = "dismissed"

    review = models.ForeignKey(Review, on_delete=models.CASCADE, related_name="comments")
    path = models.CharField(max_length=1000)
    side = models.CharField(max_length=3, default="new")  # "new" | "old"
    line = models.IntegerField(null=True, blank=True)  # null = whole file
    anchor = models.TextField(blank=True)  # text of the line, to re-find it after edits
    context = models.JSONField(default=list)  # lines up to and including the target
    text = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["path", "line", "id"]


class ClaudeRun(models.Model):
    class Status(models.TextChoices):
        RUNNING = "running"
        FINISHED = "finished"
        FAILED = "failed"

    review = models.ForeignKey(Review, on_delete=models.CASCADE, related_name="runs")
    kind = models.CharField(max_length=20)  # review | ask
    prompt = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.RUNNING)
    exit_code = models.IntegerField(null=True, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    ended = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created"]




class ReviewAdmin(admin.ModelAdmin):
    """The repo and diff arguments come from where the server was started, never from a form."""

    readonly_fields = ["repo", "diff_args", "created", "updated"]

    def has_add_permission(self, request):
        return False


admin.site.register(Review, ReviewAdmin)
app.admin(Comment)
app.admin(ClaudeRun)


# ---------------------------------------------------------------------------
# Git
# ---------------------------------------------------------------------------


def git(repo: str | Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, errors="replace")


def repo_root(path: str | Path | None = None) -> Path | None:
    """The repo root containing `path` (default: the server's directory), or None."""
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=path or os.getcwd(), capture_output=True, text=True, check=True,
        )
    except (subprocess.CalledProcessError, FileNotFoundError, NotADirectoryError):
        return None
    return Path(result.stdout.strip())


# The one repo this server reviews: the git root of the directory it was started in. It cannot
# be changed from the web. Optional `git diff` arguments come from $GIT_REVIEW_ARGS, e.g.
# GIT_REVIEW_ARGS="--staged" (default: uncommitted changes).
REPO = repo_root()
DIFF_ARGS = shlex.split(os.environ.get("GIT_REVIEW_ARGS", ""))


def get_branch(repo: str) -> str:
    out = git(repo, "branch", "--show-current").stdout.strip()
    return out or "HEAD"


def get_untracked_files(repo: str, diff_args: list[str]) -> list[str]:
    """Untracked, non-ignored files, honouring any `-- pathspec` in diff_args."""
    pathspec = diff_args[diff_args.index("--") + 1:] if "--" in diff_args else []
    cmd = ["ls-files", "--others", "--exclude-standard"]
    if pathspec:
        cmd += ["--", *pathspec]
    return [line for line in git(repo, *cmd).stdout.splitlines() if line]


def get_untracked_diff(repo: str, path: str) -> str:
    """Synthesize a diff for an untracked file by diffing it against /dev/null."""
    return git(repo, "diff", "--no-index", "--color=never", "--", "/dev/null", path).stdout


def parse_diff(diff_output: str) -> list[tuple[str, str]]:
    """Split diff output into per-file (filename, content) tuples."""
    lines = diff_output.splitlines(keepends=True)
    starts = [i for i, line in enumerate(lines) if line.startswith("diff --git ")]
    files = []
    for j, start in enumerate(starts):
        end = starts[j + 1] if j + 1 < len(starts) else len(lines)
        match = re.match(r"diff --git a/(.*?) b/(.*)", lines[start].rstrip("\n"))
        filename = (match.group(2) if match else None) or "unknown"
        files.append((filename, "".join(lines[start:end])))
    return files


@dataclass
class DiffLine:
    plain: str  # raw line, including the +/-/space marker
    kind: str  # 'diff_header'|'file_header'|'hunk'|'context'|'added'|'removed'|'other'
    src_num: int | None
    dst_num: int | None


def parse_lines(content: str) -> list[DiffLine]:
    """Parse one file's diff into DiffLines with line numbers on both sides."""
    result: list[DiffLine] = []
    src: int | None = None
    dst: int | None = None
    for plain in content.splitlines():
        if plain.startswith("diff --git "):
            result.append(DiffLine(plain, "diff_header", None, None))
            src = dst = None
        elif plain.startswith(("--- ", "+++ ")) and src is None:
            result.append(DiffLine(plain, "file_header", None, None))
        elif plain.startswith("@@"):
            m = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@", plain)
            if m:
                src, dst = int(m.group(1)), int(m.group(2))
            result.append(DiffLine(plain, "hunk", None, None))
        elif plain.startswith("-") and src is not None:
            result.append(DiffLine(plain, "removed", src, None))
            src += 1
        elif plain.startswith("+") and dst is not None:
            result.append(DiffLine(plain, "added", None, dst))
            dst += 1
        elif plain.startswith(" ") and src is not None:
            result.append(DiffLine(plain, "context", src, dst))
            src += 1
            if dst is not None:
                dst += 1
        elif src is None and not plain.startswith(("Binary files", "GIT binary patch")):
            # index / mode / rename lines between "diff --git" and the first hunk
            result.append(DiffLine(plain, "file_header", None, None))
        else:
            result.append(DiffLine(plain, "other", None, None))
    return result


def diff_args_base(diff_args: list[str]) -> list[str]:
    return diff_args[:diff_args.index("--")] if "--" in diff_args else list(diff_args)


def load_diff(review: Review) -> tuple[list[tuple[str, str]], set[str]]:
    """Run the diff plus untracked files -> (per-file sections, untracked paths)."""
    repo, args = review.repo, review.diff_args
    out = git(repo, "diff", "--color=never", *args).stdout
    untracked = get_untracked_files(repo, args)
    out += "".join(get_untracked_diff(repo, p) for p in untracked)
    # Untracked files are appended, so sort to interleave them alphabetically
    files = sorted(parse_diff(out), key=lambda f: (f[0].lower(), f[0]))
    return files, set(untracked)


def full_file_diff(review: Review, content: str, path: str) -> str:
    """One file's diff with the whole file as context ("" if there is none to fetch)."""
    first = content.splitlines()[0] if content else ""
    match = re.match(r"diff --git a/(.*?) b/(.*)", first)
    if match and match.group(1) != match.group(2):
        # Renamed: pass both paths so git's pathspec pruning still sees a rename
        pathspecs = [match.group(1), match.group(2)]
    else:
        pathspecs = [path]
    return git(
        review.repo, "diff", "--color=never", *diff_args_base(review.diff_args),
        "-U99999", "--", *pathspecs,
    ).stdout


def file_status(content: str) -> str:
    head = content.split("\n@@", 1)[0]
    if "\nnew file mode" in head:
        return "added"
    if "\ndeleted file mode" in head:
        return "deleted"
    if "\nrename from" in head:
        return "renamed"
    return "modified"


# ---------------------------------------------------------------------------
# Syntax highlighting
# ---------------------------------------------------------------------------

PYGMENTS_STYLE = "monokai"


def _token_class(ttype) -> str:
    while ttype not in STANDARD_TYPES:
        ttype = ttype.parent
    return STANDARD_TYPES[ttype]


def _highlight_text(lexer, text: str) -> list[str]:
    """Highlight `text` -> one HTML string per line (spans never cross lines)."""
    rows: list[list[str]] = [[]]
    for ttype, value in lexer.get_tokens(text):
        cls = _token_class(ttype)
        for n, part in enumerate(value.split("\n")):
            if n:
                rows.append([])
            if part:
                esc = html.escape(part, quote=False)
                rows[-1].append(f'<span class="{cls}">{esc}</span>' if cls else esc)
    return ["".join(r) for r in rows]


def blob_text(repo: str, sha: str, path: str) -> str | None:
    """Content of the blob `sha` (from a diff's `index` line), or None if there isn't one.

    A working-tree diff names a blob git hasn't stored; for that, use the file on disk if it
    hashes to the same thing.
    """
    if not sha or set(sha) == {"0"}:
        return None
    result = git(repo, "cat-file", "blob", sha)
    if result.returncode == 0:
        return result.stdout
    disk = Path(repo) / path
    if disk.is_file() and git(repo, "hash-object", "--", str(disk)).stdout.strip().startswith(sha):
        return disk.read_text(errors="replace")
    return None


def diff_sides(repo: str, path: str, lines: list[DiffLine]) -> tuple[str | None, str | None]:
    """The whole old and new file for a diff, found from its `index old..new` line."""
    for d in lines:
        if d.kind == "hunk":
            break
        m = re.match(r"index ([0-9a-f]+)\.\.([0-9a-f]+)", d.plain)
        if m:
            return blob_text(repo, m.group(1), path), blob_text(repo, m.group(2), path)
    return None, None


def highlight_file(path: str, lines: list[DiffLine], old_text: str | None = None,
                   new_text: str | None = None) -> list[str | None]:
    """Per-line highlighted HTML, or None where a line isn't highlighted.

    Given the whole old and new files, each is lexed once from the top, so a multi-line string
    or comment that starts above the diff is right. Otherwise each hunk is lexed on its own,
    twice: as the new file (context + added) and the old (context + removed).
    """
    out: list[str | None] = [None] * len(lines)
    if len(lines) > HIGHLIGHT_MAX_LINES:
        return out
    try:
        lexer = get_lexer_for_filename(path, stripnl=False, ensurenl=False)
    except ClassNotFound:
        return out
    i = 0
    while i < len(lines):
        if lines[i].kind != "hunk":
            i += 1
            continue
        j = i + 1
        while j < len(lines) and lines[j].kind in ("context", "added", "removed", "other"):
            j += 1
        for keep in (("context", "added"), ("removed",)):
            want = ("context", "added") if keep[0] == "context" else ("context", "removed")
            idxs = [k for k in range(i + 1, j) if lines[k].kind in want]
            texts = [lines[k].plain[1:] for k in idxs]
            for k, rendered in zip(idxs, _highlight_text(lexer, "\n".join(texts))):
                if lines[k].kind in keep:
                    out[k] = rendered
        i = j
    # Whole-file lexing is better where we have it: it knows what came before the hunk
    for text, keep, number in ((new_text, ("context", "added"), "dst_num"),
                               (old_text, ("removed",), "src_num")):
        if text is None or text.count("\n") > HIGHLIGHT_MAX_LINES:
            continue
        rows = _highlight_text(lexer, text)
        for k, d in enumerate(lines):
            n = getattr(d, number)
            if d.kind in keep and n is not None and 0 < n <= len(rows):
                out[k] = rows[n - 1]
    return out


def pygments_css() -> str:
    """Token colours only: the diff supplies the backgrounds."""
    css = HtmlFormatter(style=PYGMENTS_STYLE).get_style_defs(".code")
    return "\n".join(
        line for line in css.splitlines()
        if line.startswith(".code ") and not line.startswith((".code {", ".code .hll"))
    )


# ---------------------------------------------------------------------------
# Comments, summary and prompts
# ---------------------------------------------------------------------------

# Sent to Claude ahead of the review.
REVIEW_PROMPT = """\
Below is a code review of the current git repository, produced by git-review. Implement it.

It is a list of annotated code snippets. File paths are relative to the repository root. Each entry has one of two formats.

Line-level entry: the instruction applies to one specific line:

--- path/to/file.ext (line ~N)
    a line or two of preceding context
    THIS is the target line, the one the instruction is about
---

The instruction for this location.

The last context line before the `---` is the actual target (approximately line N): it's the line the comment was left on. The line(s) above it are just preceding context to help you find it, not additional targets. Don't apply the instruction to the first line of the block.

File-level entry: the instruction applies to the whole file, not a specific line:

--- path/to/file.ext (full file)
---

The instruction for this file.

For each entry:
1. Use the filename (and, for line-level entries, the target line plus its context) to locate the exact code. Search if needed, the line number is approximate
2. Understand what the instruction is asking for
3. Implement the change

Work through the entries in order. If two entries touch the same file, batch them into one edit. After all changes are made, give a short summary of what was changed and why.

The review:"""


def build_summary_text(review: Review) -> str:
    comments = list(review.comments.filter(status=Comment.Status.OPEN))
    parts = ["Review Summary\n==============\n"]
    if not comments:
        parts.append("\nNo comments\n")
    for c in comments:
        if c.line is None:
            parts.append(f"\n--- {c.path} (full file)\n---\n\n")
        else:
            parts.append(f"\n--- {c.path} (line ~{c.line})\n")
            for ctx in c.context:
                parts.append(f"    {ctx}\n")
            parts.append("---\n\n")
        parts.append(c.text)
        parts.append("\n\n")
    return "".join(parts)


def review_text(review: Review) -> str:
    return review.summary or build_summary_text(review)


def build_ask_prompt(review: Review, question: str, path: str,
                     side: str | None, line: int | None) -> str:
    """A prompt for Claude: the request, plus the file and line it's about."""
    files, untracked = load_diff(review)
    content = dict(files).get(path, "")
    parts = [
        "I'm reviewing a diff in git-review and have a request about a specific spot in it.",
        "Everything you need is in this message.",
        "",
        f"Diff being reviewed: `{review.command}` (\"old\" is the side it compares from, \"new\" "
        "the side it compares to; untracked files are included as entirely new).",
        f"File: {path}" + (" (untracked, so entirely new)" if path in untracked else ""),
    ]
    parsed = parse_lines(content)
    idx = -1
    if line is not None:
        for i, dl in enumerate(parsed):
            if (dl.dst_num if side == "new" else dl.src_num) == line and dl.kind != "hunk":
                idx = i
                break
    if idx < 0:
        parts.append("Scope: the whole file." if line is None else f"Location: line {line} ({side} version)")
    else:
        dl = parsed[idx]
        if dl.src_num is not None and dl.dst_num is not None:
            where = f"line {dl.dst_num} in the new version (line {dl.src_num} in the old version)"
        elif dl.dst_num is not None:
            where = f"line {dl.dst_num} in the new version (an added line)"
        else:
            where = f"line {dl.src_num} in the old version (a removed line)"
        parts += ["Location: " + where, "", "Diff around it (the line marked > is the one I mean):", "```diff"]
        for j in range(max(0, idx - 3), min(len(parsed), idx + 4)):
            if parsed[j].kind not in ("diff_header", "file_header"):
                parts.append(f"{'>' if j == idx else ' '} {parsed[j].plain}")
        parts.append("```")
    parts += ["", "My request:", question]
    return "\n".join(parts)


def resolve_comments(comments: list[Comment], lines: list[DiffLine]) -> list[dict]:
    """Attach comments to line indexes in the current diff.

    A comment keeps its line number if the line's text still matches; otherwise we look
    for the same text elsewhere in the file ("moved"), and failing that it is "detached".
    """
    out = []
    for c in comments:
        item = {
            "id": c.id, "side": c.side, "line": c.line, "text": c.text, "status": c.status,
            "state": "ok", "idx": None,
        }
        if c.line is not None:
            numof = (lambda d: d.dst_num) if c.side == "new" else (lambda d: d.src_num)
            hit = next((i for i, d in enumerate(lines) if numof(d) == c.line and d.kind != "hunk"), None)
            if hit is not None and (not c.anchor or lines[hit].plain[1:] == c.anchor):
                item["idx"] = hit
            else:
                cands = [i for i, d in enumerate(lines)
                         if d.kind in ("context", "added", "removed") and d.plain[1:] == c.anchor]
                if c.anchor and cands:
                    item["idx"] = min(cands, key=lambda i: abs((numof(lines[i]) or 0) - c.line))
                    item["state"] = "moved"
                else:
                    item["state"] = "detached"
        out.append(item)
    return out


# ---------------------------------------------------------------------------
# Interactive Claude sessions: a pty per run, streamed to the browser over SSE
# ---------------------------------------------------------------------------

SCROLLBACK_BYTES = 2_000_000


class PtySession:
    """A process on a pty, with a scrollback buffer any number of browsers can replay."""

    def __init__(self, run_id: int, argv: list[str], cwd: str, env: dict[str, str],
                 cols: int = 80, rows: int = 24) -> None:
        self.run_id = run_id
        self.buf = bytearray()
        self.base = 0  # stream offset of buf[0]
        self.cond = threading.Condition()
        self.exit_code: int | None = None
        self.done = False

        master, slave = pty.openpty()
        self._resize_fd(master, cols, rows)
        try:
            self.proc = subprocess.Popen(
                argv, cwd=cwd, env=env, stdin=slave, stdout=slave, stderr=slave,
                preexec_fn=self._become_session_leader, close_fds=True,
            )
        except Exception:
            os.close(master)
            raise
        finally:
            os.close(slave)
        self.master = master
        threading.Thread(target=self._pump, daemon=True).start()

    @staticmethod
    def _become_session_leader() -> None:
        """Child side of the fork: new session with the pty as its controlling terminal, so
        resizing it sends SIGWINCH to the process (without this it never redraws at the new size)."""
        os.setsid()
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)

    @staticmethod
    def _resize_fd(fd: int, cols: int, rows: int) -> None:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def resize(self, cols: int, rows: int) -> None:
        if not self.done:
            self._resize_fd(self.master, max(cols, 2), max(rows, 2))

    def write(self, data: bytes) -> None:
        if not self.done:
            try:
                os.write(self.master, data)
            except OSError:
                pass

    def stop(self) -> None:
        if not self.done:
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass

    def _pump(self) -> None:
        while True:
            try:
                data = os.read(self.master, 65536)
            except OSError:
                break
            if not data:
                break
            with self.cond:
                self.buf += data
                if len(self.buf) > SCROLLBACK_BYTES:
                    drop = len(self.buf) - SCROLLBACK_BYTES
                    del self.buf[:drop]
                    self.base += drop
                self.cond.notify_all()
        code = self.proc.wait()
        try:
            os.close(self.master)
        except OSError:
            pass
        with self.cond:
            self.exit_code = code
            self.done = True
            self.cond.notify_all()
        from django.utils import timezone
        ClaudeRun.objects.filter(pk=self.run_id).update(
            status=ClaudeRun.Status.FINISHED if code == 0 else ClaudeRun.Status.FAILED,
            exit_code=code, ended=timezone.now(),
        )
        connections.close_all()

    def read(self, pos: int, timeout: float) -> tuple[bytes, int, bool]:
        """Bytes after stream offset `pos` -> (chunk, new offset, finished)."""
        with self.cond:
            if not (pos < self.base + len(self.buf)) and not self.done:
                self.cond.wait(timeout)
            pos = max(pos, self.base)
            end = self.base + len(self.buf)
            if pos < end:
                chunk = bytes(self.buf[pos - self.base:pos - self.base + 65536])
                return chunk, pos + len(chunk), False
            return b"", pos, self.done


SESSIONS: dict[int, PtySession] = {}


def start_run(review: Review, kind: str, prompt: str, cols: int, rows: int) -> ClaudeRun:
    run = ClaudeRun.objects.create(review=review, kind=kind, prompt=prompt)
    env = {**os.environ, **claude_env(Path(review.repo)),
           "TERM": "xterm-256color", "COLORTERM": "truecolor"}
    argv = [claude_command(), "--continue", "--fork-session", prompt]
    try:
        SESSIONS[run.id] = PtySession(run.id, argv, review.repo, env, cols, rows)
    except OSError as exc:
        run.status, run.ended = ClaudeRun.Status.FAILED, run.created
        run.save()
        raise ApiError(f"Could not run {argv[0]!r}: {exc} (set $CLAUDE to its path)") from exc
    return run


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.message, self.status = message, status


@app.api.exception_handler(ApiError)
def api_error(request, exc: ApiError):
    return app.api.create_response(request, {"error": exc.message}, status=exc.status)


class CommentIn(app.ninja.Schema):
    path: str
    side: str = "new"
    line: int | None = None
    anchor: str = ""
    context: list[str] = []
    text: str


class CommentPatch(app.ninja.Schema):
    text: str | None = None
    status: str | None = None


class SummaryIn(app.ninja.Schema):
    text: str = ""


class SourceIn(app.ninja.Schema):
    content: str


class AskIn(app.ninja.Schema):
    question: str
    path: str
    side: str | None = None
    line: int | None = None
    cols: int = 80
    rows: int = 24


class SendIn(app.ninja.Schema):
    cols: int = 80
    rows: int = 24


class InputIn(app.ninja.Schema):
    data: str


class ResizeIn(app.ninja.Schema):
    cols: int
    rows: int


def get_review(rid: int) -> Review:
    try:
        return Review.objects.get(pk=rid, repo=str(REPO))
    except Review.DoesNotExist:
        raise ApiError("No such review", 404)


def repo_path(review: Review, path: str) -> Path:
    """`path` inside the review's repo, refusing anything that escapes it."""
    root = Path(review.repo).resolve()
    full = (root / path).resolve()
    if full != root and root not in full.parents:
        raise ApiError("Path is outside the repository", 403)
    return full


def comment_json(c: Comment) -> dict:
    return {"id": c.id, "path": c.path, "line": c.line, "side": c.side,
            "text": c.text, "status": c.status}


@app.api.get("/reviews/{rid}/files")
def list_files(request, rid: int):
    review = get_review(rid)
    files, untracked = load_diff(review)
    open_counts: dict[str, int] = {}
    for c in review.comments.filter(status=Comment.Status.OPEN):
        open_counts[c.path] = open_counts.get(c.path, 0) + 1
    out = []
    for path, content in files:
        lines = parse_lines(content)
        out.append({
            "path": path,
            "status": "untracked" if path in untracked else file_status(content),
            "adds": sum(1 for d in lines if d.kind == "added"),
            "dels": sum(1 for d in lines if d.kind == "removed"),
            "comments": open_counts.get(path, 0),
        })
    return {
        "title": review.title, "command": review.command, "branch": get_branch(review.repo),
        "files": out, "open_comments": sum(open_counts.values()),
    }


@app.api.get("/reviews/{rid}/file")
def get_file(request, rid: int, path: str, full: bool = False):
    review = get_review(rid)
    files, untracked = load_diff(review)
    content = dict(files).get(path)
    if content is None:
        raise ApiError("File is not in the diff (reload the file list)", 404)
    if full and path not in untracked:
        content = full_file_diff(review, content, path) or content
    lines = parse_lines(content)
    # A diff shows only part of a file, so give the highlighter the whole of each side
    # (a string that opens above a hunk must still colour the lines inside it)
    old_text, new_text = (None, None) if full or path in untracked else diff_sides(review.repo, path, lines)
    hl = highlight_file(path, lines, old_text, new_text)
    visible = [i for i, d in enumerate(lines) if d.kind not in ("diff_header", "file_header")]
    index_of = {old: new for new, old in enumerate(visible)}
    comments = [c for c in review.comments.filter(path=path).exclude(status=Comment.Status.DISMISSED)]
    resolved = resolve_comments(comments, lines)
    for item in resolved:
        item["idx"] = index_of.get(item["idx"]) if item["idx"] is not None else None
    return {
        "path": path, "status": "untracked" if path in untracked else file_status(content),
        # [kind, old number, new number, plain text (no marker), highlighted html]
        "lines": [
            [lines[i].kind, lines[i].src_num, lines[i].dst_num,
             lines[i].plain if lines[i].kind in ("hunk", "other") else lines[i].plain[1:], hl[i]]
            for i in visible
        ],
        "comments": resolved,
    }


@app.api.post("/reviews/{rid}/comments")
def add_comment(request, rid: int, data: CommentIn):
    review = get_review(rid)
    if not data.text.strip():
        raise ApiError("Empty comment")
    c = Comment.objects.create(
        review=review, path=data.path, side=data.side, line=data.line,
        anchor=data.anchor, context=data.context[-3:], text=data.text.strip(),
    )
    review.summary = ""
    review.save()
    return comment_json(c)


@app.api.patch("/comments/{cid}")
def patch_comment(request, cid: int, data: CommentPatch):
    try:
        c = Comment.objects.get(pk=cid)
    except Comment.DoesNotExist:
        raise ApiError("No such comment", 404)
    if data.text is not None:
        c.text = data.text.strip()
    if data.status in Comment.Status.values:
        c.status = data.status
    c.save()
    c.review.summary = ""
    c.review.save()
    return comment_json(c)


@app.api.delete("/comments/{cid}")
def delete_comment(request, cid: int):
    c = Comment.objects.filter(pk=cid).first()
    if c:
        review = c.review
        c.delete()
        review.summary = ""
        review.save()
    return {"ok": True}


@app.api.get("/reviews/{rid}/summary")
def get_summary(request, rid: int):
    review = get_review(rid)
    comments = [{**comment_json(c)} for c in review.comments.exclude(status=Comment.Status.DISMISSED)]
    text = review_text(review)
    return {"text": text, "edited": bool(review.summary), "comments": comments,
            "bytes": len(text.encode()), "limit": REVIEW_LIMIT_BYTES}


@app.api.put("/reviews/{rid}/summary")
def put_summary(request, rid: int, data: SummaryIn):
    review = get_review(rid)
    # Storing the generated text back would freeze it, so only keep real edits
    review.summary = "" if data.text == build_summary_text(review) else data.text
    review.save()
    return {"ok": True}


@app.api.get("/reviews/{rid}/source")
def get_source(request, rid: int, path: str):
    review = get_review(rid)
    full = repo_path(review, path)
    if not full.is_file():
        raise ApiError("No such file in the working tree", 404)
    if full.stat().st_size > EDIT_MAX_BYTES:
        raise ApiError("File is too large to edit here")
    try:
        return {"content": full.read_text(encoding="utf-8")}
    except UnicodeDecodeError:
        raise ApiError("Not a UTF-8 text file")


@app.api.put("/reviews/{rid}/source")
def put_source(request, rid: int, path: str, data: SourceIn):
    review = get_review(rid)
    full = repo_path(review, path)
    if not full.is_file():
        raise ApiError("No such file in the working tree", 404)
    with open(full, "w", encoding="utf-8", newline="") as f:
        f.write(data.content)
    return {"ok": True}


@app.api.post("/reviews/{rid}/send")
def send_review(request, rid: int, data: SendIn):
    review = get_review(rid)
    text = review_text(review)
    open_comments = review.comments.filter(status=Comment.Status.OPEN)
    if not open_comments.exists() and not review.summary:
        raise ApiError("No comments to send")
    prompt = REVIEW_PROMPT + "\n\n" + text
    if len(prompt.encode()) > REVIEW_LIMIT_BYTES:
        raise ApiError("The review is too large to send in one go; send part of it first "
                       "(dismiss or delete some comments)")
    run = start_run(review, "review", prompt, data.cols, data.rows)
    open_comments.update(status=Comment.Status.SENT)
    review.summary = ""
    review.save()
    return {"run": run.id}


@app.api.post("/reviews/{rid}/ask")
def ask_claude(request, rid: int, data: AskIn):
    review = get_review(rid)
    if not data.question.strip():
        raise ApiError("Empty question")
    prompt = build_ask_prompt(review, data.question.strip(), data.path, data.side, data.line)
    run = start_run(review, "ask", prompt, data.cols, data.rows)
    return {"run": run.id}


@app.api.get("/reviews/{rid}/runs")
def list_runs(request, rid: int):
    review = get_review(rid)
    return [
        {"id": r.id, "kind": r.kind, "status": r.status, "created": r.created.isoformat(),
         "live": r.id in SESSIONS and not SESSIONS[r.id].done}
        for r in review.runs.all()[:20]
    ]


def get_session(run_id: int) -> PtySession:
    session = SESSIONS.get(run_id)
    if not session:
        raise ApiError("That session is no longer running here (the server restarted)", 404)
    return session


@app.api.post("/runs/{run_id}/input")
def run_input(request, run_id: int, data: InputIn):
    get_session(run_id).write(data.data.encode())
    return {"ok": True}


@app.api.post("/runs/{run_id}/resize")
def run_resize(request, run_id: int, data: ResizeIn):
    get_session(run_id).resize(data.cols, data.rows)
    return {"ok": True}


@app.api.post("/runs/{run_id}/stop")
def run_stop(request, run_id: int):
    get_session(run_id).stop()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Pages
# ---------------------------------------------------------------------------


@app.path("")
def index(request) -> HttpResponse:
    """Open the review of the repo the server was started in, creating it if need be."""
    review, _ = Review.objects.get_or_create(repo=str(REPO), diff_args=DIFF_ARGS)
    return HttpResponseRedirect(f"/r/{review.id}/")


@app.path("r/<int:rid>/")
@ensure_csrf_cookie
def review_page(request, rid: int) -> HttpResponse:
    try:
        review = Review.objects.get(pk=rid, repo=str(REPO))
    except Review.DoesNotExist:
        raise Http404
    return app.render(request, "review.html", {"review": review})


def _login_view():
    from django.contrib.auth.views import LoginView
    return LoginView.as_view(template_name="login.html", redirect_authenticated_user=True)


def _logout_view():
    from django.contrib.auth.views import LogoutView
    return LogoutView.as_view(next_page="/login/")


app.path("login/")(_login_view())
app.path("logout/")(_logout_view())  # POST only (Django >= 5)


@app.path("static/<path:path>")
def static_files(request, path: str) -> HttpResponse:
    from django.views.static import serve
    return serve(request, path, document_root=HERE / "static")


@app.path("pygments.css")
def pygments_stylesheet(request) -> HttpResponse:
    return HttpResponse(pygments_css(), content_type="text/css")


@app.path("stream/<int:run_id>/")
def run_stream(request, run_id: int) -> HttpResponse:
    """Server-sent events of a session's output (base64 chunks).

    The event id is the stream offset, so a dropped connection resumes where it left off
    (EventSource sends it back as Last-Event-ID) and a fresh page replays the scrollback.
    """
    session = SESSIONS.get(run_id)
    if not session:
        raise Http404
    try:
        pos = int(request.headers.get("Last-Event-ID") or request.GET.get("from") or 0)
    except ValueError:
        pos = 0

    def events():
        nonlocal pos
        yield "retry: 1000\n\n"
        while True:
            chunk, pos, finished = session.read(pos, timeout=15)
            if chunk:
                yield f"id: {pos}\ndata: {base64.b64encode(chunk).decode()}\n\n"
            elif finished:
                yield f"event: end\ndata: {session.exit_code}\n\n"
                return
            else:
                yield ": ping\n\n"

    response = StreamingHttpResponse(events(), content_type="text/event-stream")
    response["Cache-Control"] = "no-cache"
    response["X-Accel-Buffering"] = "no"
    return response


if __name__ == "__main__":
    if sys.argv[1:2] in ([], ["run"], ["serve"]) and REPO is None:
        sys.exit("git-review: start the server inside the git repository you want to review")
    app.invoke(default=f"run {HOST}")
