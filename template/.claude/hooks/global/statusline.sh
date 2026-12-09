#!/bin/bash
# Global: copy to ~/.claude/statusline.sh, entry statusLine in ~/.claude/settings.json.
# ADJUST: date -d is GNU (Linux/WSL); on macOS the time display needs date -r instead of date -d.
# Status line for Claude Code: location, model, context, limits, cost.
# Receives the session JSON on stdin (fields: context_window, rate_limits, cost, ...).
# Special characters are produced via printf escapes, not stored as literals.

IN=$(cat)
J() { printf '%s' "$IN" | jq -r "$1" 2>/dev/null; }

FULL_CHAR=$(printf '\342\226\256')    # filled block
EMPTY_CHAR=$(printf '\342\226\257')   # empty block
SEP=$(printf '\302\267')              # middle dot
ARROW=$(printf '\342\206\273')        # reset arrow
BRANCH_SYM=$(printf '\342\216\207')   # branch symbol

DIM=$(printf '\033[2m'); RESET=$(printf '\033[0m')
YELLOW=$(printf '\033[33m'); RED=$(printf '\033[31m')

# yellow from 80 %, red from 90 %
colour() {
  case "$1" in ''|*[!0-9]*) return;; esac
  if   [ "$1" -ge 90 ]; then printf '%s' "$RED"
  elif [ "$1" -ge 80 ]; then printf '%s' "$YELLOW"
  fi
}

# --- Location and model ---
DIR=$(J '.workspace.current_dir // empty')
DIR=${DIR/#$HOME/\~}
MODEL=$(J '.model.display_name // empty')

# --- Git branch: from the JSON first, otherwise via git in the current directory ---
CWD=$(J '.workspace.current_dir // empty')
BRANCH=$(J '.workspace.git_worktree.branch // .workspace.repo.branch // empty')
if [ -z "$BRANCH" ] && [ -n "$CWD" ]; then
  BRANCH=$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)
  [ "$BRANCH" = "HEAD" ] && BRANCH=$(git -C "$CWD" rev-parse --short HEAD 2>/dev/null)
fi

# Asterisk for uncommitted changes.
# Two stages: the fast checks first, the expensive search for untracked files
# only if everything else is clean (saves ~0.2 s per refresh).
if [ -n "$BRANCH" ] && [ -n "$CWD" ]; then
  if ! git -C "$CWD" diff --quiet 2>/dev/null || ! git -C "$CWD" diff --cached --quiet 2>/dev/null; then
    BRANCH="$BRANCH*"
  elif [ -n "$(git -C "$CWD" ls-files --others --exclude-standard 2>/dev/null | head -1)" ]; then
    BRANCH="$BRANCH*"
  fi
fi

# --- Context window ---
PCT=$(J '(.context_window.used_percentage // empty) | floor')
TOK=$(J '.context_window.total_input_tokens // empty')
MAX=$(J '.context_window.context_window_size // empty')

CONTEXT=""
if [ -n "$PCT" ]; then
  FULL=$(( PCT / 10 )); [ "$FULL" -gt 10 ] && FULL=10
  BAR=""; i=1
  while [ "$i" -le 10 ]; do
    if [ "$i" -le "$FULL" ]; then BAR="$BAR$FULL_CHAR"; else BAR="$BAR$EMPTY_CHAR"; fi
    i=$(( i + 1 ))
  done
  CONTEXT="$(colour "$PCT")$BAR ${PCT}%$RESET"
  if [ -n "$TOK" ] && [ -n "$MAX" ]; then
    CONTEXT="$CONTEXT $DIM($(( TOK / 1000 ))k/$(( MAX / 1000 ))k)$RESET"
  fi
fi

# --- Limits ---
fmt_time() { [ -n "$1" ] && LC_TIME=C date -d "@$1" "+%a %H:%M" 2>/dev/null; }

H5=$(J '(.rate_limits.five_hour.used_percentage // empty) | floor')
H5RESET=$(J '(.rate_limits.five_hour.resets_at // empty) | floor')
W7=$(J '(.rate_limits.seven_day.used_percentage // empty) | floor')
W7RESET=$(J '(.rate_limits.seven_day.resets_at // empty) | floor')

LIMITS=""
if [ -n "$H5" ]; then
  LIMITS="$(colour "$H5")5h ${H5}%$RESET"
  R=$(fmt_time "$H5RESET"); [ -n "$R" ] && LIMITS="$LIMITS $DIM($ARROW $R)$RESET"
fi
if [ -n "$W7" ]; then
  [ -n "$LIMITS" ] && LIMITS="$LIMITS $DIM$SEP$RESET "
  LIMITS="$LIMITS$(colour "$W7")week ${W7}%$RESET"
  R=$(fmt_time "$W7RESET"); [ -n "$R" ] && LIMITS="$LIMITS $DIM($ARROW $R)$RESET"
fi

# --- Cost ---
COST=$(printf '%s' "$IN" | jq -r 'if .cost.total_cost_usd then "$" + ((.cost.total_cost_usd * 100 | round / 100) | tostring) else empty end' 2>/dev/null)

# --- Build the line: only the parts that exist ---
OUT=""
# $1 = raw value (empty -> part is dropped), $2 = formatted
append() {
  [ -z "$1" ] && return
  [ -n "$OUT" ] && OUT="$OUT $DIM$SEP$RESET "
  OUT="$OUT$2"
}
append "$DIR"     "$DIM$DIR$RESET"
append "$BRANCH"  "$DIM$BRANCH_SYM $BRANCH$RESET"
append "$MODEL"   "$DIM$MODEL$RESET"
append "$CONTEXT" "$CONTEXT"
append "$LIMITS"  "$LIMITS"
append "$COST"    "$DIM$COST$RESET"
printf '%s' "$OUT"
