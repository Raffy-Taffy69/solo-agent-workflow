#!/bin/bash
# PostToolUse hook (Edit|Write|MultiEdit): checks every changed file in the code subfolder
# immediately — formatting, linter, type check. Errors go back to Claude via exit 2, so they
# are fixed in the same turn and do not only surface at the end in the full check chain.
#
# Claude Code passes the file path as JSON on stdin (tool_input.file_path). There is no
# environment variable for it — third-party templates that read $CLAUDE_TOOL_FILE_PATH
# therefore silently do nothing (reason: such a hook never checked anything).
#
# Uses only the tools from <APP>/node_modules — no npx, which could download things.
# Also works in a git worktree: the project is found starting from the file path.

# --- Configuration --------------------------------------------------------------------------
# ADJUST: name of the code subfolder with package.json (in the template: app).
APP=app
# ADJUST: stack — here prettier, eslint, tsc and prisma from node_modules/.bin. For another
# stack, replace the three check steps below with your own tools.
# ---------------------------------------------------------------------------------------------

set -u
FILE=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
[ -n "$FILE" ] && [ -f "$FILE" ] || exit 0

# Only files in an $APP/ folder with its own package.json.
case "$FILE" in */"$APP"/*) ;; *) exit 0 ;; esac
ROOT="${FILE%%/"$APP"/*}/$APP"
[ -f "$ROOT/package.json" ] || exit 0
case "$FILE" in */node_modules/*|*/.next/*) exit 0 ;; esac

cd "$ROOT" || exit 0
REL="${FILE#"$ROOT"/}"
BIN="$ROOT/node_modules/.bin"
FINDINGS=""

# 1 · Format — silently. The check chain starts with prettier --check; whatever is formatted
#     here no longer fails there.
[ -x "$BIN/prettier" ] && "$BIN/prettier" --write --ignore-unknown --log-level=error "$REL" >/dev/null 2>&1

case "$REL" in
  *.ts|*.tsx|*.mts|*.js|*.mjs|*.cjs)
    # 2 · Linter on this file only
    if [ -x "$BIN/eslint" ]; then
      OUT=$("$BIN/eslint" --no-warn-ignored "$REL" 2>&1)
      [ $? -ne 0 ] && FINDINGS+=$'\n'"== eslint $REL"$'\n'"$(printf '%s' "$OUT" | head -30)"
    fi
    # 3 · Type check for the whole project, only this file is reported. Errors in files that
    #     are in the middle of a rework should not make noise on every change.
    if [ -x "$BIN/tsc" ]; then
      OUT=$("$BIN/tsc" --noEmit --pretty false 2>&1 | grep -F "$REL(" | head -20)
      [ -n "$OUT" ] && FINDINGS+=$'\n'"== tsc $REL"$'\n'"$OUT"
    fi
    ;;
  *.prisma)
    if [ -x "$BIN/prisma" ]; then
      OUT=$("$BIN/prisma" validate 2>&1)
      [ $? -ne 0 ] && FINDINGS+=$'\n'"== prisma validate"$'\n'"$(printf '%s' "$OUT" | tail -20)"
    fi
    ;;
esac

if [ -n "$FINDINGS" ]; then
  printf 'Check after the edit reports errors — please fix them now:%s\n' "$FINDINGS" >&2
  exit 2
fi
exit 0
