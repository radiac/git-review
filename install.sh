#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

git config --global alias.review "!uv run $REPO_DIR/git-review.py"
echo "Registered: git review -> uv run $REPO_DIR/git-review.py"

# Open firefox once the server answers (gives up after ~20s), then run the server in the foreground
WEB_CMD="(for i in \$(seq 60); do curl -s -o /dev/null http://localhost:2997/ && { firefox http://localhost:2997/; break; }; sleep 0.3; done) >/dev/null 2>&1 & uv run $REPO_DIR/web/git_review.py run 0:2997"
git config --global alias.review-web "!$WEB_CMD"
echo "Registered: git review-web -> opens firefox, then uv run $REPO_DIR/web/git_review.py run 0:2997"
