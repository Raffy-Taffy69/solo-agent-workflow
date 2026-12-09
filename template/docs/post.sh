#!/usr/bin/env bash
# Mailbox between two machines — a separate git branch (default `post`) on the shared remote.
# Typical: the lead on the main PC and a session on a second machine (e.g. a Mac for app builds).
# Rules and setup: docs/mailbox.md.
#
# Each side writes only into the other side's folder: side A into to-B/, side B into to-A/.
# So merging never produces a conflict. One message = one file, never changed.
#
# Usage (from any folder, the path to the script is enough):
#   post.sh send [--kind brief|question|answer|notice] [--reply-to ID] "Subject" [file]
#           (text from the file or from standard input)
#   post.sh ack ID ["text"]            short reply "accepted" to a message
#   post.sh new                        fetch, list unread messages to me
#   post.sh read ID                    show a message and mark it as read
#   post.sh open                       my briefs/questions that have had no reply yet
#   post.sh watch [interval-sec]       for the monitor: one line per event, runs forever
#
# Side: POST_ME=<side>, otherwise from uname (Darwin = SIDE_B, else SIDE_A). Runs with bash 3.2 (macOS).
# No deleting, no force-push; only the post branch is pushed.

# --- ADJUST: configuration ---
SIDE_A=${POST_SIDE_A:-pc}       # ADJUST: name of the main machine (lead)
SIDE_B=${POST_SIDE_B:-mac}      # ADJUST: name of the second machine
BRANCH=${POST_BRANCH:-post}     # ADJUST: name of the post branch on the remote
REMOTE=${POST_REMOTE:-origin}
WAIT_MIN=${POST_WAIT_MIN:-20}   # after how many minutes "no receipt" is reported
# -----------------------------

set -u
export LC_ALL=C

DIR=$(cd "$(dirname "$0")" && pwd)

if [ -n "${POST_ME:-}" ]; then ME=$POST_ME
elif [ "$(uname)" = Darwin ]; then ME=$SIDE_B
else ME=$SIDE_A; fi
if [ "$ME" = "$SIDE_A" ]; then YOU=$SIDE_B
elif [ "$ME" = "$SIDE_B" ]; then YOU=$SIDE_A
else echo "POST_ME must be $SIDE_A or $SIDE_B" >&2; exit 2; fi

# Run only in the post branch's own worktree — otherwise fetch_post() would rebase the branch that is
# checked out right now (e.g. the main branch) onto the post branch, and send() would push it there.
CURRENT=$(git -C "$DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "not a git repo")
if [ "$CURRENT" != "$BRANCH" ]; then
  echo "post.sh only runs in the worktree of branch $BRANCH — here: $CURRENT" >&2; exit 2
fi

INBOX=$DIR/to-$ME
OUTBOX=$DIR/to-$YOU
READ_LIST=$DIR/.read-$ME
REPORTED=$DIR/.reported-$ME
REMINDED=$DIR/.reminded-$ME
mkdir -p "$INBOX" "$OUTBOX"
touch "$READ_LIST" "$REPORTED" "$REMINDED"

g() { git -C "$DIR" "$@"; }
field() { sed -n "s/^$1: //p" "$2" | head -1; }
id_of() { basename "$1" .md; }
listed_in() { grep -qxF "$1" "$2"; }

# Fetch and put own commits on top. Returns 1 if the remote was not reachable.
fetch_post() {
  g fetch --quiet "$REMOTE" "$BRANCH" 2>/dev/null || return 1
  g rebase --quiet "$REMOTE/$BRANCH" >/dev/null 2>&1 || { g rebase --abort >/dev/null 2>&1; return 1; }
  return 0
}

push_post() {
  local n=0
  while [ $n -lt 5 ]; do
    g push --quiet "$REMOTE" "HEAD:$BRANCH" 2>/dev/null && return 0
    fetch_post || true
    n=$((n + 1)); sleep 3
  done
  echo "ERROR push to $BRANCH rejected five times — commit exists only locally" >&2
  return 1
}

send() {
  local kind=notice reply=- subject text file
  while [ $# -gt 0 ]; do
    case $1 in
      --kind) kind=$2; shift 2 ;;
      --reply-to) reply=$2; shift 2 ;;
      *) break ;;
    esac
  done
  case $kind in brief|question|answer|receipt|notice) ;; *) echo "unknown kind: $kind" >&2; return 2 ;; esac
  subject=${1:?subject missing}
  if [ $# -ge 2 ]; then text=$(cat "$2") || return 2; else text=$(cat); fi
  [ -n "$text" ] || { echo "empty message — nothing sent" >&2; return 2; }

  fetch_post || true
  local epoch stamp short id
  epoch=$(date +%s)
  stamp=$(date +%Y%m%d-%H%M%S)
  short=$(printf '%s' "$subject" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9' '-' | tr -s '-' | sed 's/^-//; s/-$//' | cut -c1-40)
  id=$stamp-$ME-${short:-message}
  file=$OUTBOX/$id.md
  {
    echo "ID: $id"
    echo "From: $ME"
    echo "To: $YOU"
    echo "Time: $(date '+%Y-%m-%d %H:%M:%S %Z')"
    echo "Epoch: $epoch"
    echo "Kind: $kind"
    echo "Reply-to: $reply"
    echo "Subject: $subject"
    echo "---"
    printf '%s\n' "$text"
  } > "$file"
  g add "to-$YOU/$id.md"
  g commit --quiet -m "Post $ME→$YOU: $subject" -m "Kind: $kind · ID: $id" || return 1
  push_post || return 1
  echo "sent $id"
}

ack() {
  local target=${1:?ID missing} file
  file=$INBOX/$target.md
  [ -f "$file" ] || { echo "no message $target in to-$ME/" >&2; return 2; }
  printf '%s\n' "${2:-accepted}" | send --kind receipt --reply-to "$target" "accepted: $(field Subject "$file")"
}

line() {  # one event line for a message
  local f=$1
  echo "NEW $(id_of "$f") · $(field Kind "$f") · $(field Subject "$f") · Reply-to $(field Reply-to "$f")"
}

unread() {
  local f
  for f in "$INBOX"/*.md; do
    [ -f "$f" ] || continue
    listed_in "$(id_of "$f")" "$READ_LIST" || echo "$f"
  done
}

new() {
  fetch_post || echo "WARNING remote not reachable — showing the local state"
  local f n=0
  for f in $(unread); do line "$f"; n=$((n + 1)); done
  [ $n -gt 0 ] || echo "nothing new for $ME"
}

read_msg() {
  local target=${1:?ID missing} file
  target=$(basename "$target" .md)
  file=$INBOX/$target.md
  [ -f "$file" ] || file=$OUTBOX/$target.md
  [ -f "$file" ] || { echo "no message $target" >&2; return 2; }
  cat "$file"
  case $file in "$INBOX"/*) listed_in "$target" "$READ_LIST" || echo "$target" >> "$READ_LIST" ;; esac
}

answered() { grep -lqx "Reply-to: $1" "$INBOX"/*.md 2>/dev/null; }

open_items() {  # own briefs/questions without an answer; prints "ID minutes"
  local f kind id now ep
  now=$(date +%s)
  for f in "$OUTBOX"/*.md; do
    [ -f "$f" ] || continue
    kind=$(field Kind "$f")
    [ "$kind" = brief ] || [ "$kind" = question ] || continue
    id=$(id_of "$f")
    answered "$id" && continue
    ep=$(field Epoch "$f")
    echo "$id $(( (now - ${ep:-$now}) / 60 ))"
  done
}

watch() {
  local interval=${1:-60} fails=0 f id min
  fetch_post || true
  echo "READY $ME watching to-$ME/ every ${interval}s"
  for f in $(unread); do   # after restart/clear: show everything unread once
    line "$f"; id=$(id_of "$f"); listed_in "$id" "$REPORTED" || echo "$id" >> "$REPORTED"
  done
  while :; do
    if fetch_post; then
      if [ $fails -ge 3 ]; then echo "REACHABLE again"; fi
      fails=0
    else
      fails=$((fails + 1))
      [ $fails -eq 3 ] && echo "ERROR remote unreachable three times or rebase failed"
    fi
    for f in "$INBOX"/*.md; do
      [ -f "$f" ] || continue
      id=$(id_of "$f")
      listed_in "$id" "$REPORTED" && continue
      listed_in "$id" "$READ_LIST" && { echo "$id" >> "$REPORTED"; continue; }
      line "$f"; echo "$id" >> "$REPORTED"
    done
    open_items | while read -r id min; do
      [ "$min" -ge "$WAIT_MIN" ] || continue
      listed_in "$id" "$REMINDED" && continue
      echo "NO RECEIPT $id for $min min — $YOU side asleep, session dead or monitor expired?"
      echo "$id" >> "$REMINDED"
    done
    sleep "$interval"
  done
}

cmd=${1:-new}; [ $# -gt 0 ] && shift
case $cmd in
  send) send ${@+"$@"} ;;
  ack) ack ${@+"$@"} ;;
  new) new ;;
  read) read_msg ${@+"$@"} ;;
  open) open_items ;;
  watch) watch ${@+"$@"} ;;
  *) sed -n '2,19p' "$0"; exit 2 ;;
esac
