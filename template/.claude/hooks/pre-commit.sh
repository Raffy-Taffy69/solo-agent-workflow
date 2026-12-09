#!/bin/bash
# PreToolUse hook for Bash: stops a "git commit" if the staged state contains a secret, a
# .env file is about to be included, an invisible character is hidden in it, or the status
# page has grown too long.
#
# Runs on every commit, including pure document commits — unlike a secret check that only
# runs with the full check chain. Deliberately a short script of its own instead of several
# hundred lines of third-party code.
#
# NEVER prints a value it found, only the file and the kind of finding.

# --- Configuration --------------------------------------------------------------------------
# ADJUST: name of the code subfolder (for the optional character guard below).
APP=app
# ADJUST: patterns per kind of secret that can occur in the project ("name|regular expression").
PATTERNS=(
  'API key (sk_/rk_)|(sk|rk)_(live|test)_[A-Za-z0-9]{16,}'
  'Webhook secret (whsec_)|whsec_[A-Za-z0-9]{16,}'
  'Private key|-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'Anthropic key|sk-ant-[A-Za-z0-9_-]{20,}'
  'AWS access|AKIA[0-9A-Z]{16}'
  'GitHub access|gh[pousr]_[A-Za-z0-9]{30,}'
)
# Status page: at most this many lines and exactly one heading "## ITEM 0".
STATUS_FILE=docs/status.md
STATUS_MAX_LINES=60
# ---------------------------------------------------------------------------------------------

set -u
INPUT=$(cat)
COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null)
printf '%s' "$COMMAND" | grep -qE '(^|[;&|[:space:]])git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+commit' || exit 0

# Which tree actually commits? The working folder of the command (cwd from the hook JSON), then
# a leading "cd <dir> &&" and a "git -C <dir> commit". Only without cwd does CLAUDE_PROJECT_DIR
# apply. Reason: the hook used to always check the main tree — a commit in a worktree went
# through unchecked.
resolve_dir() { # base, path -> absolute path
  case "$2" in
    "~"|"~/"*) printf '%s' "$HOME${2#\~}" ;;
    /*) printf '%s' "$2" ;;
    *) printf '%s/%s' "$1" "$2" ;;
  esac
}
TARGET=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
[ -n "$TARGET" ] || TARGET="${CLAUDE_PROJECT_DIR:-.}"
BASE="$TARGET"
CD=$(printf '%s' "$COMMAND" | sed -nE 's/^[[:space:]]*cd[[:space:]]+("([^"]+)"|([^[:space:];&|]+)).*/\2\3/p' | head -1)
[ -n "$CD" ] && TARGET=$(resolve_dir "$TARGET" "$CD")
GC=$(printf '%s' "$COMMAND" | sed -nE 's/.*git[[:space:]]+-C[[:space:]]+("([^"]+)"|([^[:space:];&|]+))[[:space:]]+commit.*/\2\3/p' | head -1)
[ -n "$GC" ] && TARGET=$(resolve_dir "$TARGET" "$GC")
# If the cd target cannot be resolved (e.g. "cd $HOME/..."), fall back to cwd instead of not
# checking at all.
cd "$TARGET" 2>/dev/null || cd "$BASE" 2>/dev/null || exit 0
ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$ROOT" || exit 0
# The hook runs BEFORE the command. With "git add -A && git commit" nothing is staged yet.
# So everything a commit could include is checked: every change against HEAD (staged or not)
# and every new, non-ignored file.
DIFF_ARGS=(HEAD)
NEW=$(git ls-files --others --exclude-standard 2>/dev/null)
MERGE=""
git rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1 && MERGE=1

FINDINGS=""

# .env files (except the template .env.example) must never go into the repo.
ENV=$( { git diff --cached --name-only --diff-filter=AM 2>/dev/null; printf '%s\n' "$NEW"; } \
  | grep -E '(^|/)\.env($|\.)' | grep -vE '\.env\.example$' | sort -u)
[ -n "$ENV" ] && FINDINGS+=$'\n'"  .env file staged: $(printf '%s' "$ENV" | tr '\n' ' ')"

for ENTRY in "${PATTERNS[@]}"; do
  NAME="${ENTRY%%|*}"
  RE="${ENTRY#*|}"
  # Added lines only; the file is in the +++ line before them.
  # During a merge (MERGE_HEAD) a line only counts if it is not identical in the branch being
  # merged in. Reason: otherwise every branch that merges main in stops at a test fake that was
  # committed there long ago.
  HITS=$(git diff "${DIFF_ARGS[@]}" -U0 2>/dev/null | awk -v re="$RE" '
    /^\+\+\+ / { file = substr($0, 7); next }
    /^\+/ && $0 ~ re { print file "\t" substr($0, 2) }' \
    | while IFS=$'\t' read -r f line; do
        if [ -n "$MERGE" ] && git show "MERGE_HEAD:$f" 2>/dev/null | grep -qxF -- "$line"; then
          continue
        fi
        echo "$f"
      done
    [ -n "$NEW" ] && printf '%s\n' "$NEW" | while IFS= read -r f; do
      [ -f "$f" ] && awk -v re="$RE" '$0 ~ re { found = 1; exit } END { exit !found }' "$f" && echo "$f"
    done)
  HITS=$(printf '%s' "$HITS" | sort -u | tr '\n' ' ')
  [ -n "$HITS" ] && FINDINGS+=$'\n'"  $NAME in: $HITS"
done

# Character guard: real bidirectional and invisible characters in text files, only for what the
# commit could include. If the script is missing (older branch, or own project without a guard)
# or node is missing, this part is skipped.
# ADJUST: path of your own character guard (exit code 1 = finding), or delete the block.
CHARS=""
GUARD="$ROOT/$APP/scripts/check-chars.mjs"
if [ -f "$GUARD" ] && command -v node >/dev/null 2>&1; then
  CHARS=$(node "$GUARD" --changed 2>&1 >/dev/null)
  [ $? -eq 1 ] || CHARS=""
fi

# The status page stays one page. Checked only if the commit could include the file (old
# branches with a long version stay untouched).
STATUS=""
if [ -f "$STATUS_FILE" ] && { git diff --quiet HEAD -- "$STATUS_FILE" 2>/dev/null; [ $? -eq 1 ]; }; then
  LINES=$(wc -l < "$STATUS_FILE")
  ITEM0=$(grep -c '^## ITEM 0' "$STATUS_FILE")
  [ "$LINES" -gt "$STATUS_MAX_LINES" ] && STATUS+=$'\n'"  $STATUS_FILE has $LINES lines (at most $STATUS_MAX_LINES)"
  [ "$ITEM0" -gt 1 ] && STATUS+=$'\n'"  $STATUS_FILE has $ITEM0 headings 'ITEM 0' (exactly one)"
fi
if [ -n "$STATUS" ]; then
  printf 'Commit stopped — status page too long:%s\nOlder material belongs in git and the handover, not on the status page.\n' "$STATUS" >&2
fi

if [ -n "$FINDINGS" ]; then
  printf 'Commit stopped — possible secret in the commit:%s\nRemove the value (move it to .env), then commit again. If it is a harmless test value, ask the owner.\n' "$FINDINGS" >&2
fi
if [ -n "$CHARS" ]; then
  printf 'Commit stopped — invisible character in the commit:\n%s\n' "$CHARS" >&2
fi
[ -n "$FINDINGS" ] || [ -n "$CHARS" ] || [ -n "$STATUS" ] && exit 2
exit 0
