#!/usr/bin/env bash
# Claude Code PreToolUse hook (Bash). Before any `git commit`:
#  1) refuses if a real .env file is staged (.env.example is fine)
#  2) runs `npm test` when package.json has a test script, and refuses if it fails
# Exit 2 = block the command and show the reason to Claude. Anything else lets it run.
input=$(cat)
case "$input" in *"git commit"*) ;; *) exit 0 ;; esac

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if git diff --cached --name-only | grep -E '(^|/)\.env($|\.)' | grep -vE '\.example$|\.sample$' >/dev/null; then
  echo "Blocked: a .env file is staged. Unstage it (git restore --staged <file>); secrets never get committed." >&2
  exit 2
fi

if [ -f package.json ] && grep -q '"test"[[:space:]]*:' package.json; then
  if ! out=$(npm test 2>&1); then
    echo "Blocked: npm test failed, so this commit was stopped. Fix the failures and commit again." >&2
    echo "$out" | tail -40 >&2
    exit 2
  fi
fi
exit 0
