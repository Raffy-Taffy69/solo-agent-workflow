#!/bin/zsh
# Night run: several agent briefs one after another, unattended, via `claude -p`, all under
# ONE check lock. Nothing is merged or pushed; in the morning the lead reads the logs.
#
# Billing: `claude -p` with an API key from the Console counts against the API credit, not
# against the subscription. Every run therefore has a fixed maximum amount (--max-budget-usd); the total
# is above the run list. Present every expense to the owner beforehand.
# Never put the key in a file, only take it from the keychain.
#
# Usage: cd <code-dir>/<project> && nohup ./docs/scripts/night-run.sh </dev/null &
#
# Brief files are in $BRIEFS (one per run), plus a shared rules file $RULES
# that is appended to every brief (e.g. "merge nothing, push nothing, report to work/<agent>/").

# --- Configuration --------------------------------------------------------------------------
# ADJUST: project folder, lock, folder of the night briefs, name of the keychain entry.
PROJECT=$HOME/code/project
LOCK=$HOME/code/.check-lock        # the same legacy lock that test-slot.sh respects
BRIEFS=$PROJECT/work/lead/night
RULES=$BRIEFS/rules.md
KEY_SERVICE=project-night          # entry in the keychain (service), account "anthropic"
APP=app                            # code subfolder <source-dir>/ (like APP in the hooks)
# ---------------------------------------------------------------------------------------------

set -u
# Never read input from the terminal: `docker exec -i` in throwaway-db.sh reads stdin, and a
# background job that reads from the terminal is stopped. macOS nohup does not redirect stdin.
# Reason: a night run stopped after an hour and held the lock all night.
exec </dev/null
LOG=$BRIEFS/$(date +%F)
mkdir -p $LOG
note() { print -r -- "$(date '+%H:%M:%S') $*" | tee -a $LOG/progress.txt }

# ADJUST: `security` is the macOS keychain. On Linux e.g. `secret-tool lookup …`.
KEY=$(security find-generic-password -s $KEY_SERVICE -a anthropic -w 2>/dev/null)
if [[ -z $KEY ]]; then note "ABORT: no key in the keychain"; exit 1; fi

note "waiting for the check lock"
until mkdir $LOCK 2>/dev/null; do sleep 60; done
print night-run > $LOCK/who
note "lock taken"
release() {
  if [[ "$(cat $LOCK/who 2>/dev/null)" == night-run ]]; then
    rm $LOCK/who && rmdir $LOCK && note "lock free"
  fi
}
trap release EXIT

# run <name> <dir> <agent> <maximum $> <brief file> [further claude arguments]
run() {
  local name=$1 dir=$2 agent=$3 budget=$4 file=$5; shift 5
  note "$name: $agent starts (at most $budget \$)"
  ( cd $dir && ANTHROPIC_API_KEY=$KEY claude -p "$(cat $BRIEFS/$file; print; cat $RULES)" \
      --agent $agent --permission-mode acceptEdits --max-budget-usd $budget --output-format text "$@" ) > $LOG/$name.txt 2>&1
  note "$name: ended with status $?"
}

# --- Run list (example) ---------------------------------------------------------------------
# ADJUST: write anew every night. Total of the maximum amounts here: 15 + 15 + 15 = 45 $.
run scope-a2-01 $PROJECT product 15 brief-scope-a2-01.md

# Run in a worktree: first merge main in, then have it built and checked.
WT=$PROJECT-wt-a2-02
if [[ -d $WT ]]; then
  # ADJUST: preparation in the tree (here: generate the Prisma client) to fit your own stack.
  ( cd $WT && git merge --no-edit main && cd $APP && npx prisma generate ) > $LOG/a2-02-setup.log 2>&1 \
    && { run a2-02-counter-checks $WT builder  15 brief-a2-02-counter-checks.md
         run a2-02-reviewer       $WT reviewer 15 brief-a2-02-reviewer.md; } \
    || note "A2.02: merging in failed, not started"
else
  note "A2.02: tree missing, not started"
fi
note "night run done"
