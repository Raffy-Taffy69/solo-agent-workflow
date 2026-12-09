#!/bin/zsh
# Start gate: starts a command only when memory allows it — memory pressure
# at most 2 and at least 25 % free. Otherwise it measures again every 30 s, for at most 30 minutes, and then aborts with exit code 75 and a message that names pressure and
# percent. If memory fits, the command replaces the script (`exec`): same process,
# same exit code, input and output unchanged (also a `</dev/null` of the caller).
#
# Reason: one night several single runs started at high memory pressure, although
# "check separately" was in the brief — check and start were in one command chain. And
# `test-slot.sh` only looked at the disk for slot 1; so a full `check` started at
# pressure 2. The gate turns the manual rule into a step that cannot be skipped
# when the command is started through it.
#
# ADJUST: the measurements come from measure-memory.zsh (macOS via sysctl, Linux/WSL via
# /proc); calibrate the thresholds below on your own machine.
#
# Usage — put in front of the command, the arguments stay exactly as they are:
#   cd <tree>/<source-dir> && <code-dir>/<project>/docs/scripts/start-gate.sh \
#       env THROWAWAY_DB=project_builder_a2_01 ../docs/scripts/throwaway-db.sh npx vitest run tests/x.test.ts </dev/null
#
# Two call forms without a command, so that the threshold lives only here:
#   start-gate.sh --assess <pressure> <free>
#       only the threshold: 0 if these values fit, otherwise 1; names them on stdout. Does not measure,
#       does not wait. This is how `test-slot.sh` asks with its measurements when taking a slot.
#   start-gate.sh --wait
#       measures and waits as before a command, then ends with 0 instead of starting one (or
#       with 75). This is how `throwaway-db.sh` waits before `--create` and before the command.
#
# Exit codes: that of the command · 2 wrong call · 75 memory stayed too tight until the maximum time
# (command not started; 75 = EX_TEMPFAIL from sysexits.h, "try again later") ·
# 127 command not found (as in the shell).
#
# Measurements (as `test-slot.sh`, both via measure-memory.zsh, in macOS units):
#   Pressure  kern.memorystatus_vm_pressure_level  1 normal, 2 warning, 4 critical (Linux: from PSI)
#   Free      kern.memorystatus_level              share of free memory in percent (Linux: MemAvailable)
# An unreadable measurement counts as "not met": better wait than start blindly.
#
# Test mode: fakes for the measurements, tick and maximum time in seconds work ONLY if
# PROJECT_START_GATE_PROBE names a folder that (after resolving links and `..`) lies
# in the system temp folder and contains the marker `start-gate-probe`. The folder is created by
# the test case (e.g. `<source-dir>/tests/start-gate.test.ts`) itself and removed at the end. A
# leftover variable then points nowhere and switches nothing off; a fake without a
# probe folder is deleted before measuring (pattern as in test-slot.sh).
# Reason: a leftover test variable must never defeat the gate in real operation.
#
# **Nothing is killed, there is no kill and no rm.** The script only reads measurements.

setopt no_err_exit no_unset pipe_fail
zmodload zsh/datetime

# --- Thresholds -----------------------------------------------------------------------------
# ADJUST: calibrate the thresholds on your own machine. Fixed in real operation; changing means
# changing these lines (and the test cases run against them).
#
# Lesson for calibrating: `PRESSURE_MAX=1` was never reachable on a Mac with 8 GB RAM —
# shortly after a reboot the pressure was back at 2 (macOS compresses). The gate
# thus stopped every run instead of only in real need; a single test case waited the full
# maximum time and aborted without anything ever running. Pressure 2 means macOS compresses; only
# pressure 4 means macOS ends processes (abort with 137). `FREE_MIN` is the
# actual lock.
PRESSURE_MAX=2        # kern.memorystatus_vm_pressure_level: 1 normal, 2 warning, 4 critical
FREE_MIN=25           # kern.memorystatus_level in percent (test-slot.sh requires 40 for slot 2)
TICK=30               # seconds between two measurements (sensible: 30 to 60)
WAIT_MIN_DEFAULT=30   # maximum time in minutes; changeable via PROJECT_START_GATE_WAIT_MIN
WAIT_MIN_LIMIT=120    # more is no longer "limited" (the same limit as STUCK_AFTER_MIN in test-slot.sh)

now() { strftime "%H:%M:%S" $EPOCHSECONDS; }
say() { print -r -u2 -- "[start-gate $(now)] $*"; }

# The threshold, exactly once: applies to PRESSURE and FREE (measured or passed with --assess).
fits() {
  [[ "$PRESSURE" == <-> && "$FREE" == <-> ]] && (( PRESSURE <= PRESSURE_MAX && FREE >= FREE_MIN ))
}
state() {
  local d=${PRESSURE:-?} f=${FREE:-?}
  local text="pressure $d (allowed at most $PRESSURE_MAX), free $f % (required at least $FREE_MIN %)"
  [[ "$PRESSURE" == <-> && "$FREE" == <-> ]] || text="$text — measurement not readable (sysctl or /proc)"
  print -r -- "$text"
}
PRESSURE=""
FREE=""

# --- Check the call ------------------------------------------------------------------------
if (( $# < 1 )); then
  print -u2 "Usage: start-gate.sh <command …>   (starts <command> only at memory pressure ≤ $PRESSURE_MAX and ≥ $FREE_MIN % free)"
  exit 2
fi

# --assess before everything else: no environment variable (not even an invalid maximum time) should
# change the answer to `test-slot.sh`.
if [[ "$1" == "--assess" ]]; then
  if (( $# != 3 )); then
    print -u2 "Usage: start-gate.sh --assess <pressure> <free>   (two measurements, nothing else)"
    exit 2
  fi
  PRESSURE=$2
  FREE=$3
  state
  fits && exit 0
  exit 1
fi

ONLY_WAIT=0
if [[ "$1" == "--wait" ]]; then
  if (( $# != 1 )); then
    print -u2 -- "--wait takes no command (otherwise call without --wait) — aborted, nothing started"
    exit 2
  fi
  ONLY_WAIT=1
fi
if (( ONLY_WAIT )); then
  WHAT="Nothing started"
  STILL="nothing started yet"
else
  WHAT="Command ${1:t} not started"
  STILL="${1:t} not started yet"
fi

WAIT_MIN=${PROJECT_START_GATE_WAIT_MIN-$WAIT_MIN_DEFAULT}
if [[ "$WAIT_MIN" != <-> ]] || (( WAIT_MIN > WAIT_MIN_LIMIT )); then
  print -r -u2 -- "PROJECT_START_GATE_WAIT_MIN must be a whole number from 0 to $WAIT_MIN_LIMIT (minutes), is \"$WAIT_MIN\" — aborted, nothing started"
  exit 2
fi
WAIT_S=$(( WAIT_MIN * 60 ))

# --- Test mode -----------------------------------------------------------------------------
TEST_MODE=0
PROBE=${PROJECT_START_GATE_PROBE:-}
if [[ -n "$PROBE" && -d "$PROBE" && -f "$PROBE/start-gate-probe" ]]; then
  PROBE_REAL=${PROBE:A}
  for t in "${TMPDIR:-/tmp}" /private/tmp /tmp; do
    [[ -d "$t" ]] || continue
    [[ "$PROBE_REAL" == "${t:A}"/* ]] && TEST_MODE=1
  done
fi
typeset -a FAKE_PRESSURE FAKE_FREE
if (( TEST_MODE )); then
  TICK=${PROJECT_START_GATE_TICK:-$TICK}
  WAIT_S=${PROJECT_START_GATE_WAIT_S:-$WAIT_S}
  if [[ "$TICK" != <->(|.<->) || "$WAIT_S" != <->(|.<->) ]]; then
    print -r -u2 -- "Probe: PROJECT_START_GATE_TICK and _WAIT_S must be numbers — aborted"
    exit 2
  fi
  # Per measurement the next value, the last one stays ("2 2 1": twice 2, then 1).
  # Empty list with the variable set: measurement "unreadable".
  if (( ${+PROJECT_START_GATE_FAKE_PRESSURE} )); then
    FAKE_PRESSURE=(${(s:,:)${PROJECT_START_GATE_FAKE_PRESSURE// /,}}); (( ${#FAKE_PRESSURE} )) || FAKE_PRESSURE=(empty)
  fi
  if (( ${+PROJECT_START_GATE_FAKE_FREE} )); then
    FAKE_FREE=(${(s:,:)${PROJECT_START_GATE_FAKE_FREE// /,}}); (( ${#FAKE_FREE} )) || FAKE_FREE=(empty)
  fi
else
  # Outside test mode the real values apply; the fakes do not reach the
  # command either.
  unset PROJECT_START_GATE_FAKE_PRESSURE PROJECT_START_GATE_FAKE_FREE \
    PROJECT_START_GATE_TICK PROJECT_START_GATE_WAIT_S PROJECT_PROC_MEMINFO PROJECT_PROC_PRESSURE \
    PROJECT_SYSTEM_FAKE
fi
source "${0:A:h}/measure-memory.zsh"
MEASURE_NOTE=$(measure_note); [[ -n "$MEASURE_NOTE" ]] && say "$MEASURE_NOTE"

# --- Measure -------------------------------------------------------------------------------
ROUND=0
fake() { # <list…> → value of the current round
  local -a l=("$@")
  local w=${l[ROUND < ${#l} ? ROUND : ${#l}]}
  [[ "$w" == empty ]] && w=""
  print -r -- "$w"
}
measure() {
  (( ROUND++ ))
  if (( ${#FAKE_PRESSURE} )); then PRESSURE=$(fake "${FAKE_PRESSURE[@]}")
  else PRESSURE=$(measure_pressure); fi
  if (( ${#FAKE_FREE} )); then FREE=$(fake "${FAKE_FREE[@]}")
  else FREE=$(measure_free); fi
}

# --- Wait, then start or abort -------------------------------------------------------------
duration() { local s=${1%.*}; if (( s >= 60 )); then print -r -- "$(( s / 60 )) min"; else print -r -- "$s s"; fi; }
START=$EPOCHREALTIME
END=$(( START + WAIT_S ))
LAST=""
while true; do
  measure
  if fits; then
    if (( ONLY_WAIT )); then
      say "memory fits (pressure $PRESSURE, free $FREE %) — continuing$( (( TEST_MODE )) && print ' (probe)')"
      exit 0
    fi
    say "memory fits (pressure $PRESSURE, free $FREE %) — starting ${1:t}$( (( TEST_MODE )) && print ' (probe)')"
    exec "$@"
  fi
  if (( EPOCHREALTIME + TICK > END )); then
    say "aborted after $(duration $(( EPOCHSECONDS - ${START%.*} ))) of waiting: $(state). $WHAT. Try again later; if a full check is running, only single test files."
    exit 75
  fi
  if [[ "$(state)" != "$LAST" ]]; then
    LAST=$(state)
    say "waiting: $LAST — measuring every $TICK s, at most $(duration $WAIT_S) ($STILL)"
  fi
  sleep "$TICK"
done
