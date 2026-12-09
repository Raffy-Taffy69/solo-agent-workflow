#!/bin/bash
# Stop hook: reminds you to bring the project plan up to date — at most once per session.
# Plus a guard for the status page (one page, exactly one item 0), also once per session.
#
# The hook blocks nothing. It interrupts no work and enforces nothing; it speaks up once and
# stays quiet afterwards. Reason: a guard that fires on every answer gets switched off — and
# then it guards nothing at all.
#
# Reads the hook JSON on stdin (for session_id). Output: JSON with systemMessage if the plan
# is out of date; otherwise nothing.

# --- Configuration --------------------------------------------------------------------------
# Project folder: Claude Code sets CLAUDE_PROJECT_DIR; otherwise two levels above this script
# (.claude/hooks/ -> project).
PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
# Plan check (docs/steering.md, plan/README.md): exit 0 = plan up to date, otherwise
# first line = reason, then "  - <file>" per outdated source.
PLAN_CHECK=./plan/check-plan.sh
STATUS_FILE=docs/status.md
STATUS_MAX_LINES=60
# ADJUST: short name for the lock files if several projects run on the same machine.
SHORT=project
# ---------------------------------------------------------------------------------------------

set -u
cd "$PROJECT_DIR" || exit 0

INPUT=$(cat)
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // "none"' 2>/dev/null || echo "none")
LOCK="${TMPDIR:-/tmp}/$SHORT-plan-reminded-${SID}"

# Status page guard: at most STATUS_MAX_LINES lines, one item 0. Separate lock.
STATUS_LOCK="${TMPDIR:-/tmp}/$SHORT-status-reminded-${SID}"
if [ ! -f "$STATUS_LOCK" ] && [ -f "$STATUS_FILE" ]; then
  LINES=$(wc -l < "$STATUS_FILE")
  ITEMS=$(grep -c 'ITEM 0' "$STATUS_FILE")
  if [ "$LINES" -gt "$STATUS_MAX_LINES" ] || [ "$ITEMS" -gt 1 ]; then
    : > "$STATUS_LOCK"
    jq -n --arg m "$STATUS_FILE has $LINES lines and $ITEMS item-0 blocks (rule: at most $STATUS_MAX_LINES, exactly one) — replace the old item 0 instead of stacking a new one. This message appears once per session." '{systemMessage:$m}'
    exit 0
  fi
fi

# Already reported in this session? Then stay quiet.
[ -f "$LOCK" ] && exit 0
[ -x "$PLAN_CHECK" ] || exit 0

FINDINGS=$("$PLAN_CHECK" 2>/dev/null)
if [ $? -eq 0 ]; then exit 0; fi

: > "$LOCK"

# The reason is the first findings line (PLAN OUT OF DATE / FORM ERROR / JOURNEY FIELD ERROR); with an
# out-of-date plan it is preceded by the line "Form all right", which is not a reason. The file list follows.
HEAD=$(printf '%s\n' "$FINDINGS" | grep -m1 -E '^(PLAN OUT OF DATE|FORM ERROR|JOURNEY FIELD ERROR)')
[ -n "$HEAD" ] || HEAD=$(printf '%s' "$FINDINGS" | head -1)
LIST=$(printf '%s' "$FINDINGS" | sed -n 's/^  - /, /p' | tr -d '\n' | sed 's/^, //')
MESSAGE="$HEAD${LIST:+ ($LIST)} — bring it up to date and publish with /session-end. This message appears once per session."

jq -n --arg m "$MESSAGE" '{systemMessage:$m}'
exit 0
