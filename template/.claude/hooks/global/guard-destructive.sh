#!/bin/bash
# PreToolUse hook for Bash (global, ~/.claude/hooks/): forces a confirmation prompt for
# destructive commands and before sending mail.
#
# Does NOT block hard, but sets permissionDecision "ask". A false alarm then costs one
# keystroke instead of blocking the work — a rule that blocks wrongly too often gets
# switched off and then protects nothing at all.
#
# Reason: an unread test run once sent a real e-mail, and a backup was nearly deleted.
# Switch off: remove the entry under hooks.PreToolUse in ~/.claude/settings.json, or /hooks.

# --- Configuration --------------------------------------------------------------------------
# ADJUST: projects in which the delete rules do NOT ask (space-separated, absolute paths).
# Only useful if a project rule of its own applies there ("delete without asking — only
# throwaway things") and rm -rf is forbidden via settings.json. The prompt before sending
# mail still applies there.
EXEMPT_DIRS=""              # e.g. "$HOME/code/project"
# 1 = delete rules off everywhere (only mail sending asks). Default 0 = protect.
DELETE_RULES_OFF=0
# ADJUST: commands and npm scripts that send mail.
MAIL_PATTERN='(sendmail|msmtp|mutt|mail:(test|send))'
# ---------------------------------------------------------------------------------------------

input=$(cat)
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // ""' 2>/dev/null)
[ -z "$cmd" ] && exit 0
cwd=$(printf '%s' "$input" | jq -r '.cwd // ""' 2>/dev/null)

exempt=0
for d in $EXEMPT_DIRS; do
  case "$cwd" in "$d"|"$d/"*) exempt=1 ;; esac
  case "${CLAUDE_PROJECT_DIR:-}" in "$d"*) exempt=1 ;; esac
done
[ "$DELETE_RULES_OFF" = 1 ] && exempt=1

reason=""
if   [ "$exempt" = 1 ] && ! printf '%s' "$cmd" | grep -Eq "$MAIL_PATTERN"; then
  :
elif printf '%s' "$cmd" | grep -Eq '(^|[;&|( ])rm[[:space:]]+-[a-zA-Z]*[rR]'; then
  reason="recursive delete (rm -r)"
elif printf '%s' "$cmd" | grep -Eq '[-]-delete'; then
  reason="sync with --delete (deletes on the other side)"
elif printf '%s' "$cmd" | grep -Eqi '(DROP|TRUNCATE)[[:space:]]+(TABLE|DATABASE|SCHEMA)'; then
  reason="dropping a table or database"
elif printf '%s' "$cmd" | grep -Eqi 'DELETE[[:space:]]+FROM'; then
  reason="deleting records"
elif printf '%s' "$cmd" | grep -Eq '(^|[;&|( /])(sendmail|msmtp|mutt)([[:space:]]|$)'; then
  reason="sending mail"
elif printf '%s' "$cmd" | grep -Eq 'mail:(test|send)'; then
  reason="sending mail via npm script"
fi

if [ -n "$reason" ]; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"Guard rule: %s. Check first what exactly is affected."}}\n' "$reason"
fi
exit 0
