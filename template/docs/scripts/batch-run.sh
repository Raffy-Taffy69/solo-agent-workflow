#!/bin/zsh
# Batch run: the same scope as `npm run check`, but the test phase runs in several
# vitest processes side by side (`--shard=i/n`), each in its own throwaway database.
# Reason: the test phase of the full run computed on one of six cores and took well over
# an hour. `package.json`, the chain `check` and `vitest.config.ts` stay untouched; the
# serial `npm run check` is the yardstick.
#
# ADJUST: stack. The script is built for Next.js + vitest + Prisma/Postgres (via throwaway-db.sh)
# and checks the wording of the npm chain `check` (CHAIN_EXPECTED, PRELANE, SIDE_LANE
# below). Enter your own chain; the principles (pre-lane, batches, serial lane, sum check,
# dropping) stay.
#
# Usage — from the code subfolder (<source-dir>/) of the tree being checked, in the background:
#   cd <tree>/<source-dir> && <code-dir>/<project>/docs/scripts/batch-run.sh <id> \
#       [--log <dir>] > <notes-dir>/<id>.log 2>&1 </dev/null
#   (the lead writes this log to work/lead/YYYY-MM-DD-k<n>-batch.log; pipeline-board reads the
#   newest *-batch.log there)
#   … --dry-run        shows all commands and the split, starts nothing, takes no slot
#
#   <id>               run id for the test slot (a–z, 0–9, . _ + -). From it come the
#                      throwaway DBs project_<id>_vp, _s1 … _s<n>, _sl (special characters become _).
#
#   The expected values of the sum check no longer need a run in one piece:
#   test files = inventory in the tree, each run exactly once; test cases and skipped ones are
#   counted by the lane `count` itself, per test file, without running a case (see "Count" below).
#   The nightly run in one piece on `main` is the cross-check; if it differs, that is a finding.
#   Stricter, in addition to the count:
#   --reference P      log of a run in one piece (`npm run check`) of the SAME state, output as
#                      written by the test slot. Its lines "Test Files … (D)" and
#                      "Tests … (F)" of the step check:test must match as well. Red cases in the
#                      reference are allowed (they count inside the parentheses); the red test files
#                      of both runs are put side by side at the end. If the reference reports a
#                      different number of test files than are in the tree, the script aborts before
#                      the start (different state).
#   --expect D/F       instead of --reference, by hand: test files / test cases across all lanes.
#   --skipped D/F      instead of --reference, by hand: skipped files / cases.
#   --keep             do not drop the throwaway DBs after a red run (to look into them);
#                      without the switch the run always drops them.
#   --timeout MS       timeout per test case in the batches, in milliseconds (default 20000);
#                      the one per setup (beforeAll …) is twice as long. Applies only in the batches
#                      (vitest --testTimeout/--hookTimeout), never in the serial lane and never in the
#                      chain `check` (there 5 s and 10 s). Reason: under the load of three batches
#                      one file exceeded the 5 s in the first calibration run without measuring time itself. Own timeouts of single cases stay as they
#                      are. What the longer limit was really needed for is reported by the sum check.
#   --batches N        number of vitest processes (default 3, allowed 1 to 6).
#   --serial P         list of test files for the serial lane (default
#                      batch-run-serial.txt next to this script).
#   --log P            folder for logs and measurement files (default $TMPDIR/batch-run-<id>).
#                      Never in the tree: format and character checks would see the files.
#
# Workflow (one test slot for everything, via test-slot.sh next to this script):
#   1. Pre-lane, serial, in project_<id>_vp (freshly created): format, characters, migrations,
#      types, seed, build — in the order of the chain. The fast checks come first,
#      so that a format error aborts after seconds as in the chain. Types come BEFORE the build
#      and not next to the tests: `next typegen` writes `.next/types`, and the
#      guard (tsconfig `include`) reads them during the tests.
#   2. Side by side: the batches s1 … s<n> (each creates a throwaway DB, seed, then
#      `npm run check:test -- --shard=i/n`), the lane vp (checksums, rollback probe over all
#      migrations, queue, linter), the count (lane count, in project_<id>_vp) and
#      creating the serial-lane DB.
#   3. Serial lane, alone: the files from batch-run-serial.txt in one vitest process,
#      one after another. All test files with a dev server are there (mandatory: if one is missing,
#      the run aborts before the start with rc=2) and those that depend on the load of the machine.
#   4. Secrets.
#
# Lean measurement: batches and serial lane set PROJECT_LEAN=1. Expensive test cases (e.g. an
# image comparison per screen across many versions) may then measure a shortened, justified list.
# The run in one piece (`npm run check`, nightly on main) does not set the switch and
# measures everything: what passes here is caught there. The number of cases must not depend on the
# switch (the same cases, only less work in them); the count does not need it.
# ADJUST: switch only needed if the project has such test cases.
#   5. Sum check (mandatory), from the lines "Test Files" and "Tests" and the measurement files of every
#      test lane: every test file of the inventory ran in exactly one lane, no other
#      (the set, not just the number); per test file as many cases and skipped ones as
#      counted; the totals equal to the count (and to the reference or --expect/--skipped, if
#      given). If anything differs, the run is red, even if every lane was green. That the
#      browser cases silently skip themselves without PROJECT_BUILD_REQUIRED=1 is caught by the check of the
#      wording of check:test before the start; the count sets PROJECT_BUILD_REQUIRED=1 itself.
#   6. Drop throwaway DBs, green or red. With --keep they stay after red
#      and are named, with their shadow databases.
#
# Count: vitest collects the cases of all test files, as `vitest run` does before
# running (`createVitest` + `collect` with `staticParse: false`): every test file is loaded,
# `describe` bodies run, cases and hooks do not. That way it also counts cases from loops,
# `it.each`, helper files and `if (…) it(…)`, and `skipIf` is decided in the same environment
# as in the run (after the build, with PROJECT_BUILD_REQUIRED=1). `vitest list` is no good for this: in
# vitest 5 it reads the files only statically by default (breaks on dynamically created cases)
# and leaves skipped cases out of its output. What no count can see: cases that
# only skip themselves while running (`ctx.skip()`, e.g. a test case against a third-party
# test API that bails out with a key but without network). The sum check names them as a deviation in the skipped ones,
# with the test file. The count loads `setupFiles` and `globalSetup` like the run and therefore
# needs a database: the one of lane vp.
#
# Exit code (last line of the output: `rc=<value>`):
#   0 green · 1 at least one lane red (also the count) · 3 all lanes green, but
#   sum check wrong ·
#   2 call or precondition wrong (nothing started) · otherwise the value of the test slot.
#
# Per lane a log `<log>/<lane>.log`, per test lane also `<log>/<lane>.json` (vitest
# `--reporter=json`: duration per test file). Every test lane has its own module cache
# (`node_modules/.vitest-cache-batch-<lane>`): vitest empties the shared one when
# package-lock.json has changed, and would otherwise do so under the neighbouring processes.
#
# A red lane does not abort the others: they run to the end, so that one run shows all findings.
# Only after a red pre-lane (no build) nothing else starts.
# **Nothing is killed.** Known gap as with the test slot: if only this script is ended,
# the lanes keep running, and the slot is free too early.

setopt no_err_exit no_unset pipe_fail
zmodload zsh/datetime

# --- Configuration --------------------------------------------------------------------------
# ADJUST: prefix of the throwaway DBs (as DB_PREFIX in throwaway-db.sh).
DB_PREFIX=project
# ---------------------------------------------------------------------------------------------

SELF=${0:A}
HERE=${0:A:h}
TEST_SLOT=$HERE/test-slot.sh
THROWAWAY=../docs/scripts/throwaway-db.sh
# Only before `npm run check:test` of the batches and the serial lane (see header, "Lean measurement").
LEAN=(env PROJECT_LEAN=1)

# The wording of the chain this script is built for. If `check` or
# `check:test` change in package.json, the batch run aborts instead of silently skipping a step.
CHAIN_EXPECTED='npm run check:format && npm run check:chars && npm run check:migrations && npm run check:checksums && npm run check:rollback && npm run db:queue && npm run check:linter && npm run check:types && npm run check:seed && npm run build && npm run check:test && npm run check:secrets'
TEST_EXPECTED='PROJECT_BUILD_REQUIRED=1 vitest run'
PRELANE='npm run check:format && npm run check:chars && npm run check:migrations && npm run check:types && npm run check:seed && npm run build'
SIDE_LANE='npm run check:checksums && npm run check:rollback && npm run db:queue && npm run check:linter'

# How this script recognises that a file starts Next from the tree (`next dev`, also
# `next build`): by the path of the start program, and by the file loading the shared
# helper file for the start. See "Dev server" further below.
NEXT_START_PATH='next/dist/bin/next'
SERVER_HELPER=tests/dev-server.ts
# A relative path in quotes to the helper file: `from "./dev-server.ts"`,
# also `import("../tests/dev-server.ts")`. Extended regex for grep -E.
SERVER_HELPER_LOAD='["'"'"']\.\.?/([^"'"'"']*/)?dev-server(\.ts)?["'"'"']'
# Journey files of the journey lane (`tests/journeys/<id>.journey.ts`). A relative path in
# quotes to a `.journey.ts`: `from "./journeys/x.journey.ts"`, also `import("../x.journey")`.
JOURNEY_DIR=tests/journeys
JOURNEY_LOAD='["'"'"']\.\.?/([^"'"'"']*/)?[^"'"'"'/]*\.journey(\.ts)?["'"'"']'

abort() {
  print -r -u2 -- "batch-run: $* — aborted, nothing started"
  print -r -- "rc=2"
  exit 2
}
pair() { [[ "$1" == <->/<-> ]]; }
# A switch with a value: without a value `shift` in zsh removed nothing, only reported
# "shift count must be <= $#", and the run went on with the default; `--log --dry-run`
# swallowed the next switch as a path. Now: value missing or starting with "-" → abort.
need_value() { # <switch> <value?>
  [[ -n "${2:-}" && "${2:-}" != -* ]] || abort "$1 needs a value (read: ${2:-nothing})"
}

# --- Read the call --------------------------------------------------------------------------
DRY_RUN=0
IN_SLOT=0
KEEP=0
RUN_ID=""
LOG=""
EXPECT_FILES=""
EXPECT_CASES=""
SKIP_FILES=""
SKIP_CASES=""
REFERENCE=""
TIMEOUT=20000
BATCHES=3
LIST=$HERE/batch-run-serial.txt
typeset -a ALL_ARGS
ALL_ARGS=("$@")
while (( $# )); do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --in-slot) IN_SLOT=1 ;;
    --keep) KEEP=1 ;;
    --log)
      need_value "$1" "${2:-}"
      LOG=$2
      shift
      ;;
    --expect)
      pair "${2:-}" || abort "--expect needs <files>/<cases>, e.g. --expect 627/18615"
      EXPECT_FILES=${2%/*}
      EXPECT_CASES=${2#*/}
      shift
      ;;
    --reference)
      [[ -f "${2:-}" ]] || abort "--reference: log of the run in one piece is missing (${2:-no path})"
      REFERENCE=${2:A}
      shift
      ;;
    --timeout)
      [[ "${2:-}" == <1000-600000> ]] ||
        abort "--timeout needs milliseconds from 1000 to 600000, e.g. --timeout 20000"
      TIMEOUT=$2
      shift
      ;;
    --skipped)
      pair "${2:-}" || abort "--skipped needs <files>/<cases>, e.g. 1/22"
      SKIP_FILES=${2%/*}
      SKIP_CASES=${2#*/}
      shift
      ;;
    --batches)
      [[ "${2:-}" == <1-6> ]] || abort "--batches needs a number from 1 to 6"
      BATCHES=$2
      shift
      ;;
    --serial)
      need_value "$1" "${2:-}"
      LIST=$2
      shift
      ;;
    -*) abort "unknown switch $1" ;;
    *)
      [[ -z "$RUN_ID" ]] || abort "exactly one id, read: $RUN_ID and $1"
      RUN_ID=$1
      ;;
  esac
  shift
done

[[ -n "$RUN_ID" ]] ||
  abort "Usage: batch-run.sh <id> [--dry-run] [--log <dir>] [--reference <log>]"
[[ "$RUN_ID" =~ '^[a-z0-9._+-]+$' ]] || abort "id only from a–z, 0–9, . _ + - : $RUN_ID"
DB=${DB_PREFIX}_${RUN_ID//[^a-z0-9]/_}
# throwaway-db.sh allows 59 characters; the longest suffix here has three (_vp, _sl, _s1).
(( ${#DB} + 3 <= 59 )) || abort "id too long: ${DB}_s1 would have more than 59 characters"

# --- Preconditions in the tree --------------------------------------------------------------
[[ -f package.json && -f vitest.config.ts && -f "$THROWAWAY" ]] ||
  abort "call from the code subfolder of a tree (package.json, vitest.config.ts, $THROWAWAY)"
[[ -f "$TEST_SLOT" ]] || abort "$TEST_SLOT is missing"
npm_script() { node -p 'require("./package.json").scripts[process.argv[1]] ?? ""' "$1" 2>/dev/null; }
[[ "$(npm_script check)" == "$CHAIN_EXPECTED" ]] ||
  abort "the chain check in package.json reads differently than this script knows it (update docs/scripts/batch-run.sh first)"
[[ "$(npm_script check:test)" == "$TEST_EXPECTED" ]] ||
  abort "check:test in package.json does not read \"$TEST_EXPECTED\" (update docs/scripts/batch-run.sh first)"

# The serial lane: one test file per line, the reason after #. Count check: every file must
# exist in the tree, otherwise it would run neither in a batch nor in the serial lane, out of sight.
[[ -f "$LIST" ]] || abort "list of serial test files is missing: $LIST"
typeset -a SERIAL EXCLUDE MISSING
while IFS= read -r LINE || [[ -n "$LINE" ]]; do
  LINE=${LINE%%\#*}
  LINE=${LINE//[[:space:]]/}
  [[ -z "$LINE" ]] && continue
  SERIAL+=("$LINE")
done < "$LIST"
for F in "${SERIAL[@]}"; do
  [[ "$F" == (src|tests)/*.test.ts && -f "$F" ]] || MISSING+=("$F")
  EXCLUDE+=(--exclude "$F")
done
(( ${#MISSING} == 0 )) ||
  abort "serial test file(s) not in the tree or not under src/ or tests/: ${MISSING[*]} (list $LIST)"
typeset -aU ONCE
ONCE=("${SERIAL[@]}")
(( ${#ONCE} == ${#SERIAL} )) || abort "a test file is listed twice in $LIST"

# Dev server: Next allows exactly one `next dev` per folder, the second ends with
# "Another next dev server is already running". In the first calibration run two batches
# met this way twice. That is why no test file that starts Next from the tree may run in a batch:
# each one must be in the list of the serial lane. The search is for the start path, not for the
# word "dev" (that is also in comments), and in every file under src/ and tests/, not only
# in test files: a helper file with the start path could be loaded by several test files,
# and then this script would not know which ones start the server. Then better abort.
# The one exception is the shared helper file $SERVER_HELPER. Every test file that
# loads it counts as a test file with dev server; if another helper file loads it, the run
# aborts (for the same reason). A tree without the helper file (older state) is recognised
# by the start path alone.
# A journey file directly in $JOURNEY_DIR (not deeper, not
# elsewhere) may load $SERVER_HELPER, but must not contain the start path itself. It never runs
# in a batch (`include` in vitest.config.ts only matches *.test.ts), but with its own
# vitest configuration. So that no server start hides behind it, no file under
# src/ and tests/ may load a journey file (abort further below).
typeset -a WITH_NEXT WITH_HELPER WITH_SERVER HELPER_WITH_SERVER SERVER_MISSING LOADS_JOURNEY
WITH_NEXT=(${(f)"$(grep -rlF -- "$NEXT_START_PATH" src tests 2>/dev/null | sort)"})
WITH_HELPER=(${(f)"$(grep -rlE -- "$SERVER_HELPER_LOAD" src tests 2>/dev/null | sort)"})
LOADS_JOURNEY=(${(f)"$(grep -rlE -- "$JOURNEY_LOAD" src tests 2>/dev/null | sort)"})
for F in "${WITH_NEXT[@]}" "${WITH_HELPER[@]}"; do
  if [[ "$F" == "$SERVER_HELPER" ]]; then
    continue
  elif [[ ${F:h} == "$JOURNEY_DIR" && "$F" == *.journey.ts ]] && (( ! ${WITH_NEXT[(Ie)$F]} )); then
    continue
  elif [[ "$F" == *.test.ts ]]; then
    (( ${WITH_SERVER[(Ie)$F]} )) && continue
    WITH_SERVER+=("$F")
    (( ${SERIAL[(Ie)$F]} )) || SERVER_MISSING+=("$F")
  else
    HELPER_WITH_SERVER+=("$F")
  fi
done
(( ${#HELPER_WITH_SERVER} == 0 )) ||
  abort "a helper file (not *.test.ts) starts Next from the tree or loads $SERVER_HELPER: ${(u)HELPER_WITH_SERVER[*]} — this script cannot see which test files load it (start Next only via $SERVER_HELPER, and load that only from test files)"
(( ${#LOADS_JOURNEY} == 0 )) ||
  abort "a file loads a journey file (*.journey.ts): ${LOADS_JOURNEY[*]} — journey files may load $SERVER_HELPER because they never run in a batch; loaded by another file, a server start would hide behind it (put shared code from $JOURNEY_DIR into a helper file without .journey.ts)"
(( ${#SERVER_MISSING} == 0 )) ||
  abort "test file(s) with dev server missing in the serial lane: ${SERVER_MISSING[*]} — two of them at the same time abort (Next allows one per folder). Add one line per file to $LIST"

# The inventory: what `include` in vitest.config.ts matches. The sum check compares it with what
# vitest reported.
typeset -a INVENTORY_LIST
INVENTORY_LIST=(src/**/*.test.ts(N.) tests/**/*.test.ts(N.))
INVENTORY=${#INVENTORY_LIST}
(( INVENTORY > ${#SERIAL} )) || abort "the tree has only $INVENTORY test files, the serial lane alone would have ${#SERIAL}"

# --- Read summary lines (for the batches and for the reference) -----------------------------
# Number before a word in a summary line of vitest ("618 passed | 1 skipped"), otherwise 0.
number() { # <line> <word>
  local t
  t=$(print -r -- "$1" | grep -oE "[0-9]+ $2" | head -1)
  print -r -- "${${t%% *}:-0}"
}
no_colour() { sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g'; }
# Reads the last lines "Test Files … (D)" and "Tests … (F)" from a text on stdin and
# sets Z_D Z_F (values in parentheses), Z_UD Z_UF (skipped), Z_RD Z_RF (red). Returns 1 if one
# of the two lines is missing.
typeset -i Z_D Z_F Z_UD Z_UF Z_RD Z_RF
summary_lines() {
  local clean zd zf
  clean=$(no_colour)
  zd=$(print -r -- "$clean" | grep -E '^[[:space:]]*Test Files[[:space:]]+[0-9]' | tail -1)
  zf=$(print -r -- "$clean" | grep -E '^[[:space:]]*Tests[[:space:]]+[0-9]' | tail -1)
  [[ "$zd" =~ '\(([0-9]+)\)[[:space:]]*$' ]] || return 1
  Z_D=${match[1]}
  [[ "$zf" =~ '\(([0-9]+)\)[[:space:]]*$' ]] || return 1
  Z_F=${match[1]}
  Z_UD=$(number "$zd" skipped)
  Z_UF=$(number "$zf" skipped)
  Z_RD=$(number "$zd" failed)
  Z_RF=$(number "$zf" failed)
}
# Red test files, as the default reporter of vitest names them (" FAIL  tests/x.test.ts > …").
red_files() { no_colour | grep -oE '^[[:space:]]*FAIL[[:space:]]+(src|tests)/[^[:space:]]+\.test\.ts' | awk '{print $2}' | sort -u; }

# The reference: only the section of the step check:test in the log of the run in one piece, i.e.
# from the header line npm writes for it ("> <package-name>@… check:test") up to the header line of the
# next step. Other steps could print "Test Files" lines of their own.
typeset -a REFERENCE_RED
if [[ -n "$REFERENCE" ]]; then
  [[ -z "$EXPECT_FILES$SKIP_FILES" ]] || abort "--reference or --expect/--skipped, not both"
  REFERENCE_TEXT=$(no_colour < "$REFERENCE" | awk '
    /^> [^ ]+ check:test$/ { inside = 1; text = ""; next }
    inside && /^> [^ ]+ [^ ]+$/ && !/^> PROJECT_BUILD_REQUIRED/ { inside = 0 }
    inside { text = text $0 "\n" }
    END { printf "%s", text }')
  [[ -n "$REFERENCE_TEXT" ]] ||
    abort "--reference: the log has no step check:test (header line \"> <package-name>@… check:test\") — is it a log of npm run check? ($REFERENCE)"
  print -r -- "$REFERENCE_TEXT" | summary_lines ||
    abort "--reference: the step check:test has no lines \"Test Files … (n)\" and \"Tests … (n)\" — run aborted? ($REFERENCE)"
  EXPECT_FILES=$Z_D EXPECT_CASES=$Z_F SKIP_FILES=$Z_UD SKIP_CASES=$Z_UF
  REFERENCE_RED=(${(f)"$(print -r -- "$REFERENCE_TEXT" | red_files)"}) # sorted, without duplicates
  REFERENCE_LINE="Reference: $Z_D files, $Z_F cases, skipped $Z_UD / $Z_UF, red $Z_RD / $Z_RF ($REFERENCE)"
  (( Z_D == INVENTORY )) ||
    abort "the reference reports $Z_D test files, the tree has $INVENTORY — it comes from a different state ($REFERENCE)"
fi

[[ -n "$LOG" ]] || LOG=${TMPDIR:-/tmp}/batch-run-$RUN_ID
[[ "${LOG:A}/" != "${PWD:h:A}/"* ]] ||
  abort "--log is inside the tree (${LOG:A}); format and character checks would see the logs"
LOG=${LOG:A}
# Without reference and without --expect, inventory and count apply; whatever is given applies too.
EXPECT_LINE="Expected: test files = inventory $INVENTORY, cases and skipped ones from the count"
if [[ -n "$EXPECT_FILES$SKIP_FILES" ]]; then
  SOURCE="by hand"
  [[ -n "$REFERENCE" ]] && SOURCE="from the reference"
  EXPECT_LINE+=" · plus $SOURCE: ${EXPECT_FILES:-–} files / ${EXPECT_CASES:-–} cases, skipped ${SKIP_FILES:-–} / ${SKIP_CASES:-–}"
fi

typeset -a TEST_LANES DATABASES
for I in {1..$BATCHES}; do
  TEST_LANES+=(s$I)
  DATABASES+=(${DB}_s$I)
done
(( ${#SERIAL} )) && TEST_LANES+=(sl) && DATABASES+=(${DB}_sl)
DATABASES+=(${DB}_vp)

now() { strftime "%H:%M:%S" $EPOCHSECONDS; }
say() { print -r -- "[batch-run $(now) $RUN_ID] $*"; }

# The count: collects all test files from `include` of vitest.config.ts
# like `vitest run`, runs nothing and writes per test file the number of cases, of
# skipped ones (`skip`, also from `skipIf`/`describe.skip`) and the names of the cases with their own
# timeout (for the line "Timeout"). Errors while collecting (a test file does not load) →
# exit code 1: the lane is red and the sum check has no expected number. Own module cache
# like every test lane. Runs as `node -e` in the code subfolder, so that `vitest/node` comes from its
# node_modules.
COUNTER='
const { writeFileSync } = await import("node:fs");
const { relative } = await import("node:path");
const { createVitest } = await import("vitest/node");
const target = process.argv[1];
const vt = await createVitest("test", {
  watch: false,
  run: true,
  fsModuleCachePath: "node_modules/.vitest-cache-batch-count",
});
const { testModules, unhandledErrors } = await vt.collect([], { staticParse: false });
const title = (t) => {
  const n = [];
  for (let p = t; p && p.type !== "module"; p = p.parent) n.unshift(p.name);
  return n.join(" > ");
};
const errors = unhandledErrors.map((e) => String(e?.message ?? e));
const files = {};
for (const m of testModules) {
  const name = relative(process.cwd(), m.moduleId);
  for (const e of m.task.result?.errors ?? []) errors.push(`${name}: ${e?.message ?? e}`);
  for (const s of m.children.allSuites())
    for (const e of s.errors()) errors.push(`${name}: ${e?.message ?? e}`);
  const d = { cases: 0, skipped: 0, ownTimeout: [] };
  for (const t of m.children.allTests()) {
    d.cases += 1;
    if (t.options.mode === "skip") d.skipped += 1;
    if (t.options.timeout !== undefined && t.options.timeout !== vt.config.testTimeout)
      d.ownTimeout.push(title(t));
  }
  files[name] = d;
}
writeFileSync(target, JSON.stringify({ files, errors }));
await vt.close();
const total = Object.values(files).reduce((s, d) => s + d.cases, 0);
console.log(`Count: ${Object.keys(files).length} test files, ${total} cases, ${errors.length} errors while collecting`);
for (const f of errors.slice(0, 20)) console.log(`  Error: ${f}`);
process.exit(errors.length ? 1 : 0);
'

# Shows the command and starts it; with --dry-run it only shows it. The program of the count
# appears only as a name.
run_cmd() {
  local -a shown
  local a
  for a in "$@"; do
    if [[ "$a" == "$COUNTER" ]]; then shown+=('"$COUNTER"'); else shown+=("${(q-)a}"); fi
  done
  print -r -- "+ ${(j: :)shown}"
  (( DRY_RUN )) && return 0
  "$@"
}

# --- The lanes ------------------------------------------------------------------------------
test_switches() { # <lane>: own measurement file, own module cache
  print -rl -- --reporter=default --reporter=json "--outputFile.json=$LOG/$1.json" \
    "--fsModuleCachePath=node_modules/.vitest-cache-batch-$1"
}
# Only the batches: longer timeout per case and per setup. A case with its own limit
# (`it(…, 120_000)`) keeps it; only the vitest default (5 s / 10 s) is replaced.
timeout_switches() {
  print -rl -- "--testTimeout=$TIMEOUT" "--hookTimeout=$(( 2 * TIMEOUT ))"
}
lane_prelane() {
  run_cmd env THROWAWAY_DB=${DB}_vp "$THROWAWAY" --create zsh -o pipefail -c "$PRELANE"
}
lane_batch() { # <i>
  run_cmd env THROWAWAY_DB=${DB}_s$1 "$THROWAWAY" --create npm run check:seed || return
  run_cmd env THROWAWAY_DB=${DB}_s$1 "$THROWAWAY" "${LEAN[@]}" npm run check:test -- --shard=$1/$BATCHES \
    "${EXCLUDE[@]}" "${(@f)$(test_switches s$1)}" "${(@f)$(timeout_switches)}"
}
lane_vp() {
  run_cmd env THROWAWAY_DB=${DB}_vp "$THROWAWAY" zsh -o pipefail -c "$SIDE_LANE"
}
# PROJECT_BUILD_REQUIRED=1 as in check:test (TEST_EXPECTED): a missing build is an error while
# collecting, not a silent `skipIf`.
lane_count() {
  run_cmd env THROWAWAY_DB=${DB}_vp "$THROWAWAY" env PROJECT_BUILD_REQUIRED=1 \
    node --input-type=module -e "$COUNTER" "$LOG/count.json"
}
lane_sl_create() {
  run_cmd env THROWAWAY_DB=${DB}_sl "$THROWAWAY" --create npm run check:seed
}
lane_sl() {
  run_cmd env THROWAWAY_DB=${DB}_sl "$THROWAWAY" "${LEAN[@]}" npm run check:test -- "${SERIAL[@]}" \
    "${(@f)$(test_switches sl)}"
}
lane_secrets() {
  run_cmd env THROWAWAY_DB=${DB}_vp "$THROWAWAY" npm run check:secrets
}
drop_db() { # <database>
  run_cmd env THROWAWAY_DB=$1 "$THROWAWAY" --drop
}

# --- --dry-run: only show -------------------------------------------------------------------
if (( DRY_RUN )); then
  print -r -- "Batch run $RUN_ID, dry run: nothing is started, no test slot taken."
  print -r -- "tree ${PWD:h} · $INVENTORY test files in the tree, ${#SERIAL} of them in the serial lane (${#WITH_SERVER} with dev server) · $BATCHES batches"
  [[ -n "$REFERENCE" ]] && print -r -- "$REFERENCE_LINE"
  print -r -- "$EXPECT_LINE · timeout in the batches $(( TIMEOUT / 1000 )) s per case, $(( TIMEOUT / 500 )) s per setup · logs to $LOG"
  print -r -- "Test slot: ${(q-)TEST_SLOT} $RUN_ID ${(q-)SELF} --in-slot …"
  print -r -- "1 pre-lane (serial; on red the run ends here):"
  lane_prelane
  print -r -- "2 side by side:"
  for I in {1..$BATCHES}; do
    print -r -- "  batch s$I:"
    lane_batch $I
  done
  print -r -- "  lane vp:"
  lane_vp
  print -r -- "  count of the cases (lane count; the program is in COUNTER in ${SELF:t}):"
  lane_count
  if (( ${#SERIAL} )); then
    print -r -- "  create serial-lane DB:"
    lane_sl_create
    print -r -- "3 serial lane (alone, after batches and vp), ${#SERIAL} files:"
    lane_sl
  else
    print -r -- "3 serial lane: none, the list is empty."
  fi
  print -r -- "4 secrets:"
  lane_secrets
  print -r -- "5 sum check over ${TEST_LANES[*]}: each of the $INVENTORY test files in exactly one lane, per test file cases and skipped ones as counted, totals as counted${EXPECT_FILES:+, expected values by hand or from the reference}${SKIP_FILES:+, skipped ones by hand or from the reference}."
  if (( KEEP )); then
    print -r -- "6 only on green (--keep):"
  else
    print -r -- "6 green or red:"
  fi
  for D in "${DATABASES[@]}"; do drop_db "$D"; done
  print -r -- "rc=0"
  exit 0
fi

# --- Outside: take a test slot, start itself inside it --------------------------------------
if (( ! IN_SLOT )); then
  mkdir -p "$LOG" || abort "cannot create log folder $LOG"
  "$TEST_SLOT" "$RUN_ID" "$SELF" --in-slot "${ALL_ARGS[@]}"
  EXIT_CODE=$?
  print -r -- "rc=$EXIT_CODE"
  exit $EXIT_CODE
fi

# --- Inside: only as the command of the test slot -------------------------------------------
[[ "$(ps -o args= -p $PPID 2>/dev/null)" == *test-slot.sh* ]] ||
  abort "--in-slot is the inner call of the test slot; start by hand without --in-slot"
# Another run in the same tree: the test slot has two slots, and the calibration run runs
# in the tree of a candidate. Two runs there both build into `.next` and destroy each other's
# build. Asked only here, with the slot taken: whoever waited before sees the state
# at the start. Only what test-slot.sh writes per slot is read (`who`: run, pid, tree).
# Also slot-k of the fast lane: `check:types` writes into `.next` with `next typegen`.
for W in ${TEST_SLOT_DIR:-$HOME/code/.test-slots}/slot-(<->|k)/who(N); do
  [[ "$(sed -n 's/^tree=//p' "$W" | head -1)" == "$PWD" ]] || continue
  NEIGHBOUR=$(sed -n 's/^run=//p' "$W" | head -1)
  NEIGHBOUR_PID=$(sed -n 's/^pid=//p' "$W" | head -1)
  [[ "$NEIGHBOUR" != "$RUN_ID" && "$NEIGHBOUR_PID" == <-> ]] && kill -0 "$NEIGHBOUR_PID" 2>/dev/null &&
    abort "in the same tree $NEIGHBOUR holds a test slot (${W:h:t}) — start only after it ends"
done
mkdir -p "$LOG" || abort "cannot create log folder $LOG"
# Measurement files of an earlier run with the same id: the sum check would otherwise read them if a
# lane of this run writes none.
rm -f -- "$LOG"/*.json(N) "$LOG/reconcile.txt" "$LOG/inventory.txt"

typeset -A PID RC DURATION
start_lane() { # <name> <function> [arguments …]
  local name=$1
  shift
  rm -f -- "$LOG/$name.end"
  {
    local start=$EPOCHSECONDS
    "$@"
    local rc=$?
    print -r -- "$rc $(( EPOCHSECONDS - start ))" > "$LOG/$name.end"
    exit $rc
  } > "$LOG/$name.log" 2>&1 < /dev/null &
  # First into a plain variable: `PID[$name]=$!` stores the characters "$!" in zsh 5.9.
  local pid=$!
  PID[$name]=$pid
  say "Lane $name started — log $LOG/$name.log"
}
# The exit code comes from the file the lane itself writes last. If it is missing,
# the lane did not get to the end: red.
await_lane() { # <name>
  local name=$1
  wait ${PID[$name]} 2>/dev/null
  local -a end
  end=(${=$(cat "$LOG/$name.end" 2>/dev/null)})
  if [[ "${end[1]:-}" == <-> ]]; then
    RC[$name]=${end[1]}
    DURATION[$name]=$(( ${end[2]:-0} / 60 ))
  else
    RC[$name]=1
    DURATION[$name]="?"
  fi
  if (( ${RC[$name]} == 0 )); then
    say "Lane $name green after ${DURATION[$name]} min"
  else
    RED+=("$name (exit code ${RC[$name]}, log $LOG/$name.log)")
    say "Lane $name RED after ${DURATION[$name]} min, exit code ${RC[$name]}$( (( ${RC[$name]} == 75 )) && print ' (start gate: memory stayed too tight)') — end of the log:"
    tail -n 25 "$LOG/$name.log" 2>/dev/null | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g; s/^/    | /'
  fi
}

# Reconciliation of the measurement files — reads the inventory (one test file per line), the count
# and per test lane `<lane>=<measurement file>` and writes lines:
#   ERROR <text>         goes into the sum check
#   COUNT <cases> <skipped files> <skipped cases>
#   TIME <text>          line "Timeout" (note, not a condition)
# Checked is the set of test files that ran against the inventory (review finding: not only the
# number — one file twice and another not at all would give the same total), plus per test file
# the cases and skipped ones against the count; that way a deviation names the test file.
# Skipped means as in vitest: status skipped or pending; a test file counts as
# skipped if it has cases and all of them are skipped.
# Timeout: cases of the batches over 5 s, split by own timeout (from the
# count) and without. Only those without would have exceeded the 5 s in the chain.
RECONCILE='
const fs = require("node:fs");
const path = require("node:path");
const [inventoryFile, countFile, ...lanes] = process.argv.slice(1);
const out = (kind, text) => console.log(`${kind} ${text}`);
const read = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const list = (xs) => (xs.length > 8 ? `${xs.slice(0, 8).join(", ")} … (${xs.length} in total)` : xs.join(", "));
const inventory = fs.readFileSync(inventoryFile, "utf8").split("\n").filter((z) => z !== "");
const inInventory = new Set(inventory);
const ran = new Map();
const slow = [];
for (const sp of lanes) {
  const i = sp.indexOf("=");
  const lane = sp.slice(0, i);
  const j = read(sp.slice(i + 1));
  if (!j) { out("ERROR", `lane ${lane}: no measurement file ${lane}.json`); continue; }
  for (const t of j.testResults ?? []) {
    const f = path.relative(process.cwd(), t.name);
    const e = ran.get(f) ?? { lanes: [], cases: 0, skipped: 0 };
    e.lanes.push(lane);
    for (const a of t.assertionResults ?? []) {
      e.cases += 1;
      if (a.status === "skipped" || a.status === "pending") e.skipped += 1;
      if (/^s[0-9]+$/.test(lane) && (a.duration ?? 0) > 5000)
        slow.push({ ms: a.duration, f, title: [...(a.ancestorTitles ?? []), a.title].join(" > ") });
    }
    ran.set(f, e);
  }
}
const twice = [...ran].filter(([, e]) => e.lanes.length > 1).map(([f, e]) => `${f} (${e.lanes.join(", ")})`);
const missing = inventory.filter((f) => !ran.has(f));
const foreign = [...ran.keys()].filter((f) => !inInventory.has(f));
if (twice.length) out("ERROR", `test file(s) ran in more than one lane: ${list(twice)}`);
if (missing.length) out("ERROR", `test file(s) of the inventory ran in no lane: ${list(missing)}`);
if (foreign.length) out("ERROR", `ran, but not in the inventory: ${list(foreign)}`);
const z = read(countFile);
const own = new Set();
if (!z || typeof z.files !== "object") {
  out("ERROR", "no count (lane count): the expected number of cases is missing");
} else {
  if ((z.errors ?? []).length) out("ERROR", `count incomplete, errors while collecting: ${list(z.errors)}`);
  const uncounted = inventory.filter((f) => !(f in z.files));
  const countedForeign = Object.keys(z.files).filter((f) => !inInventory.has(f));
  if (uncounted.length) out("ERROR", `test file(s) of the inventory not counted: ${list(uncounted)}`);
  if (countedForeign.length) out("ERROR", `counted, but not in the inventory: ${list(countedForeign)}`);
  let cases = 0, skipD = 0, skipC = 0;
  const devC = [], devS = [];
  for (const [f, d] of Object.entries(z.files)) {
    cases += d.cases;
    skipC += d.skipped;
    if (d.cases > 0 && d.skipped === d.cases) skipD += 1;
    for (const t of d.ownTimeout ?? []) own.add(`${f}\u0000${t}`);
    const e = ran.get(f);
    if (!e || e.lanes.length !== 1) continue;
    if (e.cases !== d.cases) devC.push(`${f} ran ${e.cases}, counted ${d.cases}`);
    else if (e.skipped !== d.skipped) devS.push(`${f} skipped ${e.skipped}, counted ${d.skipped}`);
  }
  if (devC.length) out("ERROR", `cases per test file differ from the count: ${list(devC)}`);
  if (devS.length) out("ERROR", `skipped ones per test file differ from the count (skipped at run time, e.g. ctx.skip()?): ${list(devS)}`);
  out("COUNT", `${cases} ${skipD} ${skipC}`);
}
const withOwn = slow.filter((l) => own.has(`${l.f}\u0000${l.title}`));
const without = slow.filter((l) => !own.has(`${l.f}\u0000${l.title}`)).sort((x, y) => y.ms - x.ms);
const top5 = without.slice(0, 5).map((l) => `${(l.ms / 1000).toFixed(1)} s ${l.f}`).join("; ");
const part = z ? `${withOwn.length} with own timeout, ${without.length} without (only these would have exceeded the 5 s in the chain)` : "own timeouts unknown (no count)";
out("TIME", `${slow.length} cases in the batches over 5 s: ${part}${top5 ? ` — slowest without own limit: ${top5}` : ""}`);
'
SUM_OK=0
sum_check() {
  local name line
  local -i sd=0 sf=0 ud=0 uf=0 rd=0 rf=0
  local -a errors red counted measurements
  for name in "${TEST_LANES[@]}"; do
    measurements+=("$name=$LOG/$name.json")
    if ! summary_lines < "$LOG/$name.log" 2>/dev/null; then
      errors+=("lane $name: no lines \"Test Files … (n)\" and \"Tests … (n)\" in the log")
      continue
    fi
    say "  $name: $Z_D files ($Z_UD skipped, $Z_RD red) · $Z_F cases ($Z_UF skipped, $Z_RF red)"
    (( sd += Z_D, sf += Z_F, ud += Z_UD, uf += Z_UF, rd += Z_RD, rf += Z_RF ))
    red+=(${(f)"$(red_files < "$LOG/$name.log")"})
  done
  red=(${(ou)red})
  print -rl -- "${INVENTORY_LIST[@]}" > "$LOG/inventory.txt"
  node -e "$RECONCILE" "$LOG/inventory.txt" "$LOG/count.json" "${measurements[@]}" > "$LOG/reconcile.txt" 2>&1 ||
    errors+=("reconciliation of the measurement files aborted (log $LOG/reconcile.txt)")
  while IFS= read -r line; do
    case "$line" in
      "ERROR "*) errors+=("${line#ERROR }") ;;
      "COUNT "*) counted=(${=line#COUNT }) ;;
      "TIME "*) say "  Timeout: ${line#TIME }" ;;
    esac
  done < "$LOG/reconcile.txt"
  [[ -n "$REFERENCE" ]] && say "  $REFERENCE_LINE"
  say "  Total: $sd files, $sf cases, skipped $ud files / $uf cases, red $rd / $rf · in the tree: $INVENTORY test files · counted: ${counted[1]:-?} cases, skipped ${counted[2]:-?} / ${counted[3]:-?}"
  # Red test files next to the reference: note, not a condition (the lane is already red).
  if [[ -n "$REFERENCE" ]] && (( ${#red} + ${#REFERENCE_RED} )); then
    if [[ "${red[*]}" == "${REFERENCE_RED[*]}" ]]; then
      say "  red test files as in the reference: ${red[*]}"
    else
      say "  red test files DIFFERENT from the reference — batch run: ${red[*]:-none} · reference: ${REFERENCE_RED[*]:-none}"
    fi
  fi
  (( sd == INVENTORY )) || errors+=("vitest reports $sd test files, the tree has $INVENTORY")
  if (( ${#counted} == 3 )); then
    (( sf == counted[1] )) || errors+=("test cases $sf, counted ${counted[1]}")
    (( ud == counted[2] )) || errors+=("skipped files $ud, counted ${counted[2]}")
    (( uf == counted[3] )) || errors+=("skipped cases $uf, counted ${counted[3]}")
  fi
  # What --reference or --expect/--skipped specify applies in addition.
  if [[ -n "$EXPECT_FILES" ]]; then
    (( sd == EXPECT_FILES )) || errors+=("test files $sd instead of $EXPECT_FILES (expected)")
    (( sf == EXPECT_CASES )) || errors+=("test cases $sf instead of $EXPECT_CASES (expected)")
  fi
  if [[ -n "$SKIP_FILES" ]]; then
    (( ud == SKIP_FILES )) || errors+=("skipped files $ud instead of $SKIP_FILES (expected)")
    (( uf == SKIP_CASES )) || errors+=("skipped cases $uf instead of $SKIP_CASES (expected)")
  fi
  if (( ${#errors} )); then
    say "SUM CHECK RED: ${(j:; :)errors}"
    return 1
  fi
  say "SUM CHECK GREEN"
  SUM_OK=1
}

START=$EPOCHSECONDS
typeset -a RED
say "Batch run starts: tree ${PWD:h} · $INVENTORY test files, ${#SERIAL} of them in the serial lane (${#WITH_SERVER} with dev server) · $BATCHES batches · logs $LOG"
say "Timeout in the batches $(( TIMEOUT / 1000 )) s per case, $(( TIMEOUT / 500 )) s per setup · $EXPECT_LINE"
[[ -n "$REFERENCE" ]] && say "$REFERENCE_LINE"

start_lane prelane lane_prelane
await_lane prelane
if (( ${RC[prelane]} == 0 )); then
  for I in {1..$BATCHES}; do start_lane s$I lane_batch $I; done
  start_lane vp lane_vp
  start_lane count lane_count
  (( ${#SERIAL} )) && start_lane sldb lane_sl_create
  for I in {1..$BATCHES}; do await_lane s$I; done
  await_lane vp
  await_lane count
  if (( ${#SERIAL} )); then
    await_lane sldb
    if (( ${RC[sldb]} == 0 )); then
      start_lane sl lane_sl
      await_lane sl
    fi
  fi
  start_lane secrets lane_secrets
  await_lane secrets
  say "Sum check:"
  sum_check
else
  say "Pre-lane red: no build, so no batches, no serial lane, no sum check."
fi

RESULT=0
if (( ${#RED} )); then
  RESULT=1
  say "RED — lanes: ${(j:; :)RED}"
elif (( ! SUM_OK )); then
  RESULT=3
  say "RED — all lanes green, but the sum check does not match (see above)."
fi

# Clean up: green or red, like throwaway-db.sh --drop-after.
# Logs and measurement files stay; nobody has ever read a finding from a throwaway DB after a run of
# about an hour, but leftover ones filled the disk (reason: hundreds of
# leftover throwaway DBs).
# `--drop` takes the shadow database `_shd` and the remains of the rollback probe along per name;
# a never created DB (red pre-lane) is "nothing to do" there.
if (( RESULT == 0 || ! KEEP )); then
  : > "$LOG/drop.log"
  for D in "${DATABASES[@]}"; do
    drop_db "$D" >> "$LOG/drop.log" 2>&1 < /dev/null ||
      say "Throwaway DB $D could not be dropped (log $LOG/drop.log) — do it by hand."
  done
  say "Throwaway DBs dropped (each with shadow database _shd): ${DATABASES[*]}"
else
  typeset -a KEPT
  for D in "${DATABASES[@]}"; do KEPT+=("$D" "${D}_shd"); done
  say "Throwaway DBs still exist (--keep; whatever of them was created): ${KEPT[*]}"
  say "Drop when no longer needed, per throwaway DB (takes _shd along): $THROWAWAY --db <name> --drop"
fi
if (( RESULT == 0 )); then
  say "GREEN after $(( (EPOCHSECONDS - START) / 60 )) min"
else
  say "Duration $(( (EPOCHSECONDS - START) / 60 )) min"
fi
exit $RESULT
