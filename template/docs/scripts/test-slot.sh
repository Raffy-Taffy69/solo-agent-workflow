#!/bin/zsh
# Test slot: queues a test run, takes one of at most two slots, runs the command and releases
# the slot itself. Replaces the manual rule
# `mkdir ~/code/.check-lock` (one lock for everyone, taken by hand and forgotten).
#
# Reason: several agents started full test runs at the same time; the machine ran out of memory,
# runs aborted or lied (timeouts exceeded), and a lock set by hand was left behind after a
# crash. The test slot turns this into a queue with fixed slots.
#
# ADJUST: stack. The command is arbitrary; the examples use npm, vitest and a Postgres
# throwaway DB (throwaway-db.sh). The memory measurement comes from measure-memory.zsh
# (macOS or Linux/WSL). Paths and DB prefix are in the "Configuration" block below.
#
# Usage — always in the background, always via the absolute path in the main folder:
#   cd <tree>/<source-dir> && <code-dir>/<project>/docs/scripts/test-slot.sh --db project_builder_a2_01 \
#       builder-a2-01 ../docs/scripts/throwaway-db.sh --create --drop-after npm run check \
#       > <notes-dir>/check.log 2>&1
# `--drop-after` drops the throwaway DB after the run, also on red and on abort.
# Leave it out only if something else is to run against the same DB afterwards — then call
# `--drop` yourself at the end. If it is left behind, the test slot reports it after the run
# (see report_leftovers).
#
# Name of the throwaway DB: `--db <name>` (also `--db=<name>`) as the **first**
# argument, before the run id; the script passes it on to the command as THROWAWAY_DB. The
# environment variable `THROWAWAY_DB=<name>` before the call still works; if both are given, the
# argument wins. Alternatively `--db <name>` follows `throwaway-db.sh` (`… <run> ../docs/scripts/throwaway-db.sh
# --db <name> --create …`) — then test-slot.sh does not need it.
#
# Folder ~/code/.test-slots/ (can be redirected via TEST_SLOT_DIR for acceptance tests):
#   queue/<epoch>-<run>       entry of a waiting run (written only by this script)
#   slot-1/who, slot-2/who    holder of a slot (mkdir is the atomic step)
#   second-slot               switch of the lead: slot 2 exists only if this is there (default: missing)
#   paused                    lead: nobody takes a new slot, running ones finish
#   order                     lead, optional: one run id per line, these go first
#   log                       one line per event (taken, free, brake, orphaned, stuck)
#   fastlane                  switch of the lead: slot-k exists only if this is there
#   queue-k/, slot-k/who      queue and slot of the small runs (same layout as above)
#
# Fast lane: `--small` before the run id (like `--db`, the order of the
# two is free) for counter-checks and targeted runs with few files. A small run takes
# slot-k: exactly one, does not count against slots 1 and 2, does not wait behind their queue;
# among small runs arrival order applies (`order` does not apply there). Same start gate and
# disk as slot 1, same legacy lock and `paused`. The command runs under `timeout`
# (SMALL_MAX_MIN, default 10, from the environment only lower); if it exceeds the limit, only
# it ends, with exit code 124 and "not a small run — queue normally". Rejected (exit code
# 2, not queued) are candidate runs, the full run, batch run, build and browser cases,
# see `small_forbidden`. Second layer: the command gets PROJECT_SMALL_RUN=1;
# then (to be built into the project, ADJUST) the npm hook `prebuild` (e.g.
# <source-dir>/scripts/check-small.ts) and the server starts of the test cases (tests/small-run.ts) refuse — also what is hidden in a script of its own. The command runs
# with `nice -n 10`: the full runs keep priority on the cores. If the switch `fastlane` (or `timeout`) is missing, the run
# queues normally without an error — that is the way back.
#
# Slot 1 is only taken by whoever passes the start gate (start-gate.sh): pressure
# at most 2, at least 25 % free. Slot 2 additionally requires its own, stricter thresholds.
#
# Rules: only the frontmost of the live entries takes a slot, nobody
# overtakes. Orphaned is an entry or slot whose process no longer lives (or whose
# pid was reused with a different process start; process start see `kernel_start`). Orphaned
# entries are removed by every waiting run, orphaned slots only by the frontmost.
# **Nothing is killed, there is no kill and no rm -rf.** A holder that holds longer than
# 120 minutes and is still alive is reported every 10 minutes and stays. The legacy lock
# ~/code/.check-lock blocks **both** slots and is never touched.
#
# Known gap: if only this script is ended with kill -9
# and the command keeps running, the slot becomes free too early.

setopt no_err_exit no_unset pipe_fail
zmodload zsh/datetime

# --- Configuration --------------------------------------------------------------------------
# ADJUST: folder of the test slots, legacy lock, prefix of the throwaway DBs (as in throwaway-db.sh).
# The mods (pipeline-board, agent-alarm, engine-room, guardrail) read this folder
# too — enter the same path there. Never change the format of the who files only here.
SLOT_DIR=$HOME/code/.test-slots
OLD_LOCK_REAL=$HOME/code/.check-lock
DB_PREFIX=project
# ---------------------------------------------------------------------------------------------

# --- Thresholds (calibrate on your own machine) ---------------------------------------------
TICK=20                    # seconds between two looks at queue and slots
SLOT1_DISK_GB=10           # slot 1 only with this much free disk (swap lives there)
# Memory for slot 1 (and as the lower bound for slot 2): the threshold of the start gate,
# asked via `start-gate.sh --assess` — pressure at most 2, at least 25 % free. It lives
# only there. Reason: a full check took slot 1 at memory pressure 2 because only the
# disk was checked here — since then the test slot asks the one threshold of the start gate.
GATE=${0:A:h}/start-gate.sh
SLOT2_PRESSURE_MAX=1       # level as kern.memorystatus_vm_pressure_level (macOS): 1 normal, 2 warn, 4 critical
SLOT2_FREE_PCT=40          # kern.memorystatus_level: share of free memory in percent
SLOT2_DISK_GB=15
STUCK_AFTER_MIN=120        # holder older than this and alive: report, remove nothing
STUCK_REPORT_MIN=10
NO_WHO_ORPHAN_S=120        # slot-n without who, older than this: crash between mkdir and writing

REAL_DIR=$SLOT_DIR
DIR=${TEST_SLOT_DIR:-$REAL_DIR}
OLD_LOCK=$OLD_LOCK_REAL

# Only in acceptance tests can tick, thresholds, measurements and the legacy lock be changed.
# Acceptance test means: the folder differs from the real one — compared after resolving links
# and `..` (`:A`), not by whether the variable is set. A leftover
# TEST_SLOT_DIR pointing to the real path therefore switches off neither the legacy lock nor the
# brake. In the real folder the values above apply.
TEST_MODE=0
[[ "${DIR:A}" != "${REAL_DIR:A}" ]] && TEST_MODE=1
if (( TEST_MODE )); then
  TICK=${PROJECT_TEST_SLOT_TICK:-$TICK}
  SLOT1_DISK_GB=${PROJECT_TEST_SLOT_SLOT1_DISK_GB:-$SLOT1_DISK_GB}
  SLOT2_PRESSURE_MAX=${PROJECT_TEST_SLOT_SLOT2_PRESSURE_MAX:-$SLOT2_PRESSURE_MAX}
  SLOT2_FREE_PCT=${PROJECT_TEST_SLOT_SLOT2_FREE_PCT:-$SLOT2_FREE_PCT}
  SLOT2_DISK_GB=${PROJECT_TEST_SLOT_SLOT2_DISK_GB:-$SLOT2_DISK_GB}
  STUCK_AFTER_MIN=${PROJECT_TEST_SLOT_STUCK_AFTER_MIN:-$STUCK_AFTER_MIN}
  STUCK_REPORT_MIN=${PROJECT_TEST_SLOT_STUCK_REPORT_MIN:-$STUCK_REPORT_MIN}
  OLD_LOCK=${PROJECT_TEST_SLOT_OLD_LOCK:-$DIR/old-lock-fake}
fi

# --- Check the call ------------------------------------------------------------------------
# Optional `--db <name>` / `--db=<name>` before the run id: becomes THROWAWAY_DB for the command.
# The name itself is only checked by throwaway-db.sh (pattern <DB_PREFIX>_…, never the dev DB).
# Optional `--small`, before or after `--db`: fast lane, see header.
SMALL_WANTED=0
while (( $# )); do
  if [[ "$1" == "--small" ]]; then
    SMALL_WANTED=1
    shift
  elif [[ "$1" == "--db" ]]; then
    if (( $# < 2 )) || [[ -z "$2" ]]; then
      print -u2 -- "--db needs a name, e.g. --db project_builder_a2_01 — aborted"
      exit 2
    fi
    export THROWAWAY_DB=$2
    shift 2
  elif [[ "$1" == --db=* ]]; then
    export THROWAWAY_DB=${1#--db=}
    shift
  else
    break
  fi
done
if (( $# < 2 )); then
  print -u2 "Usage: test-slot.sh [--small] [--db <throwaway-db>] <run> <command …>   (run from a–z, 0–9, . _ + -)"
  exit 2
fi
RUN=$1
shift
if [[ ! "$RUN" =~ '^[a-z0-9._+-]+$' ]]; then
  print -u2 "Run id only from a–z, 0–9, . _ + - : $RUN — aborted"
  exit 2
fi

QUEUE=$DIR/queue
mkdir -p "$QUEUE" || { print -u2 "Cannot create folder $QUEUE — aborted"; exit 2; }

ME=$$
# Fixed time zone and language: `ps -o lstart` prints the start time in the reader's time
# zone. A waiting run with TZ=UTC otherwise took a live holder in another zone for dead,
# cleared its slot and ran next to it.
proc_start() { TZ=UTC LC_ALL=C ps -p "$1" -o lstart= 2>/dev/null | sed -E 's/[[:space:]]+$//'; }
# On Linux that is not enough: `ps` computes lstart from the boot time plus the
# ticks since boot, and the boot time (`btime` in /proc/stat) drifts under WSL2 with every
# clock sync of the host — measured 5 s in 90 s, after sleep up to an hour.
# Reason: twice a live holder counted as orphaned this way, and two full runs ran side by side.
# What does not move is the start in ticks (field 22 of /proc/<pid>/stat) together with the boot id
# (against a pid that is reassigned after a reboot). Without /proc (macOS) it stays
# empty, there lstart applies: macOS stores the start as a fixed time in the process.
kernel_start() {
  [[ -r /proc/$1/stat && -r /proc/sys/kernel/random/boot_id ]] || return 0
  local stat boot
  stat=$(</proc/$1/stat) 2>/dev/null || return 0
  boot=$(</proc/sys/kernel/random/boot_id) 2>/dev/null || return 0
  # Field 2 (name in parentheses) may contain spaces and ")": count from the last ") ",
  # where field 3 begins, so field 22 is the 20th word.
  local -a f=(${=stat##*\) })
  [[ "${f[20]:-}" == <-> ]] && print -r -- "$boot:${f[20]}"
}
MY_START=$(proc_start $ME)
MY_KERNEL_START=$(kernel_start $ME)

now() { strftime "%H:%M:%S" $EPOCHSECONDS; }
# If writing fails (dead pipe, see SIGPIPE below), stdout and stderr go nowhere from then
# on: on the Mac every forked subshell died with 141 afterwards. `2>/dev/null` keeps the
# error message of print itself away from the dead pipe; both are needed together.
say() { print -r -- "[test-slot $(now) $RUN] $*" 2>/dev/null || exec >/dev/null 2>&1; }
log_event() { print -r -- "$(strftime '%Y-%m-%d %H:%M:%S' $EPOCHSECONDS) $RUN $*" >> "$DIR/log"; }

# Value of a line key=value from a file (empty if there is none).
value() { [[ -f "$1" ]] && sed -n "s/^$2=//p" "$1" | head -1; }

# Is the process that wrote this file alive? pid alive AND same start.
# If `kernel_start=` is in the file and the pid is in /proc, it alone decides (Linux). Otherwise
# lstart (`proc_start=`): entries of an older version without `kernel_start=`, and macOS.
alive() {
  local pid=$(value "$1" pid) start=$(value "$1" proc_start) kern=$(value "$1" kernel_start)
  [[ -n "$pid" ]] || return 1
  if [[ -n "$kern" ]]; then
    local current=$(kernel_start "$pid")
    if [[ -n "$current" ]]; then
      [[ "$current" == "$kern" ]]
      return
    fi
  fi
  [[ -n "$start" ]] || return 1
  [[ "$(proc_start "$pid")" == "$start" ]]
}

free_disk_gb() { df -k "$HOME" | awk 'NR==2 { printf "%d", $4 / 1048576 }'; }
# The redirections for /proc and the system only work in test mode (like the fakes).
(( TEST_MODE )) || unset PROJECT_PROC_MEMINFO PROJECT_PROC_PRESSURE PROJECT_SYSTEM_FAKE
source "${0:A:h}/measure-memory.zsh"
pressure_level() { print -r -- "${PROJECT_TEST_SLOT_FAKE_PRESSURE:-$(measure_pressure)}"; }
free_percent() { print -r -- "${PROJECT_TEST_SLOT_FAKE_FREE:-$(measure_free)}"; }
memory_snapshot() {
  local swap=$(measure_swap)
  print -r -- "pressure=$(pressure_level) free=$(free_percent)% disk=$(free_disk_gb)GB swapped=$swap"
}
# Measurements can be replaced only in acceptance tests (see above).
(( TEST_MODE )) || unset PROJECT_TEST_SLOT_FAKE_PRESSURE PROJECT_TEST_SLOT_FAKE_FREE
MEASURE_NOTE=$(measure_note); [[ -n "$MEASURE_NOTE" ]] && print -r -u2 -- "[test-slot] $MEASURE_NOTE"

# --- Fast lane for small runs ------------------------------------------------------------
# Reason: a run with a single test file waited a long time behind a batch run and a
# full reviewer run. A third full slot is not possible (the cores are the limit),
# a small, time-limited one is. Rules in the header.
SMALL=0
SMALL_DEFAULT_MIN=10
SMALL_LIMIT_RC=124   # like GNU timeout: "time exceeded"
SMALL_REASON=""
# Shortcut: the command is only roughly split here (words, no shell grammar).
# A word counts as a file path if it ends like a file or contains `.test.`/`.spec.`, but
# not a glob pattern (`*`, `?`, `[`): `tests/*.test.ts` would run as a whole suite.
small_file() {
  [[ "$1" != -* && "$1" != *[\*\?\[]* ]] || return 1
  [[ "$1" == *.(ts|tsx|mts|cts|js|jsx|mjs|cjs) || "$1" == *.(test|spec).* ]]
}
# 0 (and SMALL_REASON) if the run is not a small one: candidate run (id candidate-… or
# k<number>…), batch run or wide run, build, an npm script other than check:seed/format/linter/
# types (so also the full `npm run check` and `check:test`), `npm test`, vitest without a file path
# or with a browser case (`*-browser.test.*`, rule in the mandatory part of the briefs).
# ADJUST: names of the npm scripts (check, check:seed …) and test tool (vitest) of the project.
# Read word by word, also inside an `sh -c '…'` text (zsh splitting `(z)`, `(Q)`).
small_forbidden() {
  if [[ "$RUN" == (candidate|k<->)* ]]; then
    SMALL_REASON="candidate run ($RUN)"
    return 0
  fi
  local -a t
  local a w name
  for a in "$@"; do t+=("${(@Q)${(z)a}}"); done
  local -i i j n=${#t} files
  for (( i = 1; i <= n; i++ )); do
    w=${t[i]}
    case ${w:t} in
      batch-run.sh | check-wide.sh)
        SMALL_REASON="${w:t} (full run)"
        return 0
        ;;
      next)
        if [[ "${t[i+1]:-}" == build ]]; then
          SMALL_REASON="next build"
          return 0
        fi
        ;;
      npm)
        # Skip npm switches with a value together with the value: in `npm --prefix <source-dir> run check`
        # `<source-dir>` is not a command. `--prefix=<source-dir>` is one word anyway.
        j=i+1
        while (( j <= n )) && [[ "${t[j]}" == -* ]]; do
          [[ "${t[j]}" == (--prefix|-C|-w|--workspace|--userconfig|--cache) ]] && j+=1
          j+=1
        done
        case "${t[j]:-}" in
          run | run-script | rum | urn)
            j+=1
            while (( j <= n )) && [[ "${t[j]}" == -* ]]; do
              [[ "${t[j]}" == (--prefix|-C|-w|--workspace|--userconfig|--cache) ]] && j+=1
              j+=1
            done
            name=${t[j]:-}
            ;;
          test | t | tst) name=test ;;
          *) continue ;;
        esac
        [[ "$name" == (check:seed|check:format|check:linter|check:types) ]] && continue
        SMALL_REASON="npm run $name"
        [[ "$name" == test ]] && SMALL_REASON="npm test"
        return 0
        ;;
      vitest)
        files=0
        for (( j = i + 1; j <= n; j++ )); do
          [[ "${t[j]}" == ('&&'|'||'|';'|'|'|'|&'|'&'|')'|'}') ]] && break
          if [[ "${t[j]}" == (-c|--config|-r|--root|--dir|--project|-t|--testNamePattern) ]]; then
            j+=1
            continue
          fi
          if [[ "${t[j]}" == *-browser.(test|spec).* ]]; then
            SMALL_REASON="browser case ${t[j]:t}"
            return 0
          fi
          small_file "${t[j]}" && files+=1
        done
        if (( files == 0 )); then
          SMALL_REASON="vitest without a file path"
          return 0
        fi
        ;;
    esac
  done
  return 1
}
if (( SMALL_WANTED )); then
  TIME_LIMIT=${commands[timeout]:-${commands[gtimeout]:-}}
  if [[ ! -f "$DIR/fastlane" ]]; then
    # Way back: without the switch --small does not count, no error.
    log_event "--small, fast lane off (no switch fastlane): queues normally"
    say "--small: fast lane is off (no switch fastlane) — queues normally."
  elif [[ -z "$TIME_LIMIT" ]]; then
    log_event "--small without timeout/gtimeout: queues normally"
    say "--small: neither timeout nor gtimeout found, no fast lane without a limit — queues normally."
  elif small_forbidden "$@"; then
    log_event "rejected: --small with $SMALL_REASON, not a small run, not queued, exit code 2"
    print -r -u2 -- "[test-slot $(now) $RUN] rejected: $SMALL_REASON is not a small run — queue normally without --small.
  Allowed with --small: npm run check:seed, check:format, check:linter, check:types and vitest run <files> without build and browser.
  Not queued, nothing started. Exit code 2."
    exit 2
  else
    SMALL_MIN=$SMALL_DEFAULT_MIN
    if [[ -n "${SMALL_MAX_MIN:-}" ]]; then
      if [[ ! "$SMALL_MAX_MIN" =~ '^[0-9]+([.][0-9]+)?$' ]] || (( SMALL_MAX_MIN <= 0 )); then
        print -u2 -- "SMALL_MAX_MIN=$SMALL_MAX_MIN is not a number greater than 0 (minutes) — aborted"
        exit 2
      fi
      # From the environment only lower, otherwise the limit would be none. Higher only in acceptance tests.
      if (( TEST_MODE || SMALL_MAX_MIN <= SMALL_DEFAULT_MIN )); then
        SMALL_MIN=$SMALL_MAX_MIN
      else
        say "SMALL_MAX_MIN=$SMALL_MAX_MIN is above $SMALL_DEFAULT_MIN — $SMALL_DEFAULT_MIN applies."
      fi
    fi
    SMALL=1
    QUEUE=$DIR/queue-k
    mkdir -p "$QUEUE" || { print -u2 "Cannot create folder $QUEUE — aborted"; exit 2; }
  fi
fi

# Asks the start gate whether memory is sufficient right now. Sets GATE_RC (0 fits,
# 1 too tight, otherwise not callable) and GATE_STATE. Not callable means closed: better wait
# than start blindly.
GATE_RC=1
GATE_STATE=""
ask_gate() {
  local pressure=$(pressure_level) free=$(free_percent)
  GATE_STATE=$("$GATE" --assess "$pressure" "$free" 2>/dev/null)
  GATE_RC=$?
  if (( GATE_RC > 1 )); then
    GATE_STATE="start gate not callable ($GATE, exit code $GATE_RC) — report to the lead"
  fi
}

# --- Queue up ------------------------------------------------------------------------------
if [[ -z "$MY_START" ]]; then
  print -u2 "Process start of pid $ME not readable (ps) — without it others would take the entry for orphaned. Aborted."
  exit 2
fi
ENTRY=$QUEUE/${epochtime[1]}.$(printf '%09d' ${epochtime[2]})-$RUN
# Atomic: first write a hidden file, then rename it. Otherwise a neighbour would see
# an empty file between creating and writing, take it for orphaned and delete it.
write_entry() {
  print -r -- "pid=$ME
proc_start=$MY_START${MY_KERNEL_START:+
kernel_start=$MY_KERNEL_START}
run=$RUN
tree=$PWD" > "$QUEUE/.new-$ME" && mv "$QUEUE/.new-$ME" "$ENTRY"
}
write_entry

MY_SLOT=""
release() {
  [[ -f "$ENTRY" ]] && rm -f -- "$ENTRY"
  if [[ -n "$MY_SLOT" && "$(value "$DIR/$MY_SLOT/who" pid)" == "$ME" ]]; then
    # First rename atomically, then empty: this way no waiting run can catch a freshly taken
    # slot of the same name.
    local gone=$DIR/.free-$ME-$MY_SLOT
    if mv "$DIR/$MY_SLOT" "$gone" 2>/dev/null; then
      rm -f -- "$gone/who"
      rmdir "$gone" 2>/dev/null
      log_event "free $MY_SLOT after $(( (EPOCHSECONDS - START) / 60 )) min, exit code ${EXIT_CODE:-?}"
      say "$MY_SLOT released."
    fi
  fi
  MY_SLOT=""
}
# **Report a leftover throwaway DB**: after the command the test slot asks
# `throwaway-db.sh --db <name> --list-old` (read only) whether the run's throwaway DB is still there,
# and then writes a line to the log and to the output. **Nothing is deleted.** The
# name comes from `--db` after `throwaway-db.sh` in the command, otherwise from `--db` of this script or
# THROWAWAY_DB. Limits: if the name is only inside a `zsh -c '…'` text, the test slot does not know it;
# without .env in the folder of the call (call from the code subfolder <source-dir>/) the check stays silent. It reports
# only if the command was started — a run that never got its turn created nothing.
THROWAWAY=${0:A:h}/throwaway-db.sh
(( TEST_MODE )) && THROWAWAY=${PROJECT_TEST_SLOT_THROWAWAY:-}
# Set only right before the command: whoever ends earlier does not ask.
LEFTOVER_DB=""
leftover_name() {
  local i
  for (( i = 1; i < $#; i++ )); do
    if [[ "${argv[i]}" == *throwaway-db.sh ]]; then
      case "${argv[i+1]:-}" in
        --db) print -r -- "${argv[i+2]:-}"; return ;;
        --db=*) print -r -- "${argv[i+1]#--db=}"; return ;;
      esac
    fi
  done
  print -r -- "${THROWAWAY_DB:-}"
}
report_leftovers() {
  local list
  [[ -n "$THROWAWAY" && -x "$THROWAWAY" && "$LEFTOVER_DB" =~ "^${DB_PREFIX}_[a-z0-9_]+\$" ]] || return 0
  list=$("$THROWAWAY" --db "$LEFTOVER_DB" --list-old </dev/null 2>/dev/null) || return 0
  if print -r -- "$list" | grep -qw -- "$LEFTOVER_DB"; then
    log_event "leaves throwaway DB $LEFTOVER_DB — drop it: ../docs/scripts/throwaway-db.sh --db $LEFTOVER_DB --drop (in future --create --drop-after)"
    say "Throwaway DB $LEFTOVER_DB is still there after the run. If it is no longer needed: ../docs/scripts/throwaway-db.sh --db $LEFTOVER_DB --drop"
  fi
}
# **SIGPIPE**: if the output goes through a pipe that nobody reads any more
# (`| head -1`, or `| tee` that Ctrl-C ended too), the next `say` ended the script —
# before releasing or before `report_leftovers`. Every trap therefore ignores PIPE first; a message
# that nobody reads then goes nowhere. Only in the traps and after the command, never before: the
# command would otherwise inherit the ignore. **Ignoring alone is not enough on the Mac**: after the first failed write every `$(…)` died there with 141, `report_leftovers`
# quit silently. That is why `say` redirects stdout and stderr to /dev/null on the first failure.
# Consequence: afterwards the message is only in the log.
trap 'trap "" PIPE; release; report_leftovers' EXIT
# A signal to this script alone lets the running command continue (nothing is
# killed); zsh then runs the trap only when it ends — so the slot stays busy exactly as
# long as checking really happens. Ctrl-C and ending the process group hit
# the command too, then the slot is free immediately.
trap 'trap "" PIPE; EXIT_CODE=130; release; exit 130' INT
trap 'trap "" PIPE; EXIT_CODE=143; release; exit 143' TERM
trap 'trap "" PIPE; EXIT_CODE=129; release; exit 129' HUP

# --- Helpers for waiting -------------------------------------------------------------------
# Live entries in order: first those from `order`, then by time.
# Orphaned entries are removed along the way (file of a waiting run, no process).
live_queue() {
  local -a all front rest
  local e
  for e in "$QUEUE"/*(N.on); do
    if alive "$e"; then all+=("$e"); else
      rm -f -- "$e" && log_event "orphaned entry removed: ${e:t}"
    fi
  done
  # Among small runs arrival order applies: `order` only sorts the big queue.
  if (( ! SMALL )) && [[ -f "$DIR/order" ]]; then
    local l
    while IFS= read -r l || [[ -n "$l" ]]; do
      l=${l//[[:space:]]/}
      [[ -z "$l" || "$l" == \#* ]] && continue
      for e in "${all[@]}"; do
        [[ "${${e:t}#*-}" == "$l" && ${front[(Ie)$e]} -eq 0 ]] && front+=("$e")
      done
    done < "$DIR/order"
  fi
  for e in "${all[@]}"; do (( ${front[(Ie)$e]} )) || rest+=("$e"); done
  print -rl -- "${front[@]}" "${rest[@]}"
}

# Clears away an orphaned slot. Only the frontmost calls this, so never two at once.
clean_slot() {
  local p=$DIR/$1
  [[ -d "$p" ]] || return 0
  if [[ -f "$p/who" ]]; then
    alive "$p/who" && return 0
    local gone=$DIR/.orphan-$ME-$1
    mv "$p" "$gone" 2>/dev/null || return 0
    log_event "orphaned $1 removed (holder $(value "$gone/who" run), pid $(value "$gone/who" pid) no longer alive)"
    say "$1 was orphaned (holder $(value "$gone/who" run) no longer alive) — removed."
    rm -f -- "$gone/who"
    rmdir "$gone" 2>/dev/null
  else
    # Linux (GNU stat) knows -c, the Mac (BSD stat) -f; -c first, because -f on Linux returns a different result instead of failing
    local age=$(( EPOCHSECONDS - $(stat -c %Y "$p" 2>/dev/null || stat -f %m "$p" 2>/dev/null || print $EPOCHSECONDS) ))
    (( age > NO_WHO_ORPHAN_S )) || return 0
    local gone=$DIR/.orphan-$ME-$1
    mv "$p" "$gone" 2>/dev/null || return 0
    rmdir "$gone" 2>/dev/null
    log_event "orphaned $1 without who removed (${age} s old)"
  fi
}

typeset -A LAST_REPORTED
report_stuck() {
  local n w start age
  for n in slot-1 slot-2; do
    w=$DIR/$n/who
    [[ -f "$w" ]] && alive "$w" || continue
    start=$(value "$w" start)
    [[ -n "$start" ]] || continue
    age=$(( (EPOCHSECONDS - start) / 60 ))
    (( age >= STUCK_AFTER_MIN )) || continue
    if (( EPOCHSECONDS - ${LAST_REPORTED[$n]:-0} >= STUCK_REPORT_MIN * 60 )); then
      LAST_REPORTED[$n]=$EPOCHSECONDS
      say "WARNING: $n holds $(value "$w" run) for $age min (tree $(value "$w" tree)). Report to the lead — remove nothing."
      log_event "stuck? $n $(value "$w" run) for $age min"
    fi
  done
}

# Tries to take a slot. Returns 0 and sets MY_SLOT if it worked;
# otherwise REASON says why not.
REASON=""
take() {
  local n disk=$(free_disk_gb)
  local -a candidates
  # The legacy lock blocks both slots: an old run knows nothing about slot 2 and expects
  # to check alone.
  if [[ -e "$OLD_LOCK" ]]; then
    REASON="legacy lock $OLD_LOCK is set ($(head -1 "$OLD_LOCK/who" 2>/dev/null)) — no slot free"
    return 1
  fi
  ask_gate
  if (( SMALL )); then
    # Fast lane: only slot-k, under the same gate and disk as slot 1.
    if (( disk < SLOT1_DISK_GB )); then
      REASON="only $disk GB disk free, slot k needs $SLOT1_DISK_GB"
    elif (( GATE_RC != 0 )); then
      if [[ -d "$DIR/slot-k" && $GATE_RC -eq 1 ]]; then
        REASON="slot k busy ($(value "$DIR/slot-k/who" run))"
      else
        REASON="slot k braked: $GATE_STATE ($(memory_snapshot))"
        BRAKE=1
      fi
    else
      candidates+=(slot-k)
      REASON="slot k busy ($(value "$DIR/slot-k/who" run))"
    fi
  elif (( disk < SLOT1_DISK_GB )); then
    REASON="only $disk GB disk free, slot 1 needs $SLOT1_DISK_GB"
  elif (( GATE_RC != 0 )); then
    # Not a candidate, even if slot 1 becomes free in a moment: otherwise the mkdir below would
    # take it without a memory check. If it is busy anyway, that is the reason (no brake in the log).
    if [[ -d "$DIR/slot-1" && $GATE_RC -eq 1 ]]; then
      REASON="slot 1 busy ($(value "$DIR/slot-1/who" run))"
    else
      REASON="slot 1 braked: $GATE_STATE ($(memory_snapshot))"
      BRAKE=1
    fi
  else
    candidates+=(slot-1)
    REASON="slot 1 busy ($(value "$DIR/slot-1/who" run))"
  fi
  if (( ! SMALL )) && [[ -f "$DIR/second-slot" && ! -d "$DIR/slot-2" ]]; then
    if [[ -d "$DIR/slot-1" || ${#candidates} -eq 0 ]]; then
      local pressure=$(pressure_level) free=$(free_percent)
      if (( GATE_RC == 0 )) && [[ "$pressure" == <-> && "$free" == <-> ]] && (( pressure <= SLOT2_PRESSURE_MAX && free >= SLOT2_FREE_PCT && disk >= SLOT2_DISK_GB )); then
        candidates+=(slot-2)
      else
        REASON="$REASON; slot 2 braked ($(memory_snapshot))"
        BRAKE=1
      fi
    fi
  fi
  for n in "${candidates[@]}"; do
    if mkdir "$DIR/$n" 2>/dev/null; then
      START=$EPOCHSECONDS
      print -r -- "run=$RUN
pid=$ME
proc_start=$MY_START${MY_KERNEL_START:+
kernel_start=$MY_KERNEL_START}
tree=$PWD
start=$START
memory=$(memory_snapshot)" > "$DIR/$n/.who-$ME" && mv "$DIR/$n/.who-$ME" "$DIR/$n/who"
      MY_SLOT=$n
      return 0
    fi
  done
  return 1
}

# --- Wait ----------------------------------------------------------------------------------
LAST_STATE=""
BRAKE_BEFORE=0
typeset -a queue
while true; do
  # If our own entry is missing (must not happen), write it again with the same name: the place
  # in the queue stays, and without an entry the run would wait forever.
  if [[ ! -f "$ENTRY" ]]; then
    write_entry
    log_event "own entry was missing — written again"
  fi
  queue=("${(@f)$(live_queue)}")
  front=${queue[1]:-}
  STATE=""
  BRAKE=0
  if [[ "$front" != "$ENTRY" ]]; then
    pos=${queue[(Ie)$ENTRY]}
    STATE="waiting in the queue at position $pos of ${#queue} (front: ${${front:t}#*-})"
  elif [[ -e "$DIR/paused" ]]; then
    STATE="paused by the lead (file paused) — waiting"
  else
    if (( SMALL )); then
      clean_slot slot-k
    else
      clean_slot slot-1
      clean_slot slot-2
    fi
    if take; then
      rm -f -- "$ENTRY"
      log_event "takes $MY_SLOT ($(memory_snapshot)) tree $PWD · folder $DIR"
      say "takes $MY_SLOT in $DIR$( (( TEST_MODE )) && print ' (acceptance test)') — command starts: $*"
      break
    fi
    STATE="at the front, waiting: $REASON"
    if (( BRAKE && ! BRAKE_BEFORE )); then log_event "brake: $REASON"; fi
  fi
  BRAKE_BEFORE=$BRAKE
  if [[ "$STATE" != "$LAST_STATE" ]]; then say "$STATE"; LAST_STATE=$STATE; fi
  report_stuck
  sleep "$TICK"
done

# Fast lane: the command runs under `timeout`. timeout puts itself into its own
# process group and at the limit ends only that — its own command with children, never a
# foreign process. Consequence: a signal to this script or its group no longer reaches the
# command; slot-k then stays busy until it ends, at most until the limit (as above: busy
# as long as checking happens). `-k 30`: after TERM 30 s to clean up (throwaway-db.sh
# --drop-after), then KILL. `nice -n 10` in front: the start gate measures
# memory, the bottleneck is the cores; nice replaces itself with timeout, group and 124 remain.
# PROJECT_SMALL_RUN=1 is the second layer against build and browser (header).
if (( SMALL )); then
  SMALL_GO=$EPOCHREALTIME
  export PROJECT_SMALL_RUN=1
  set -- nice -n 10 "$TIME_LIMIT" -k 30 "${SMALL_MIN}m" "$@"
fi

# --- Run -----------------------------------------------------------------------------------
LEFTOVER_DB=$(leftover_name "$@")
"$@"
EXIT_CODE=$?
trap '' PIPE
say "Command finished, exit code $EXIT_CODE."
# 124 after TERM, 137 after KILL — it only counts as the limit if the time is really up.
if (( SMALL && (EXIT_CODE == 124 || EXIT_CODE == 137) && EPOCHREALTIME - SMALL_GO >= SMALL_MIN * 60 - 1 )); then
  log_event "limit: $MY_SLOT reached after $SMALL_MIN min, own command ended (exit code $EXIT_CODE) — not a small run, queue normally"
  say "Limit of $SMALL_MIN min reached, own command ended: not a small run — queue normally (without --small). Exit code $SMALL_LIMIT_RC."
  EXIT_CODE=$SMALL_LIMIT_RC
fi
release
exit $EXIT_CODE
