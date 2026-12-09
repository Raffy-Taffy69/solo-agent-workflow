#!/bin/bash
# Checks the form of the task list and says whether the published project plan still matches the sources.
#
# Background: plan/project-plan.html is a copy. It silently falls behind the current state as soon as
# something is decided or built anywhere else. Reason: the local version showed new numbers, the
# published one old ones, and nobody noticed.
#
# The script publishes nothing — that takes Claude. It only says whether publishing would be needed.
#
# Marker: plan/.plan-published. Set by the skill /project-plan AFTER the artifact has actually
# been published.
#
# Part 1 — form of plan/tasks.json: required fields, allowed values, unique numbers, every
#          module exists, follow-ups (A2.05b) carry the module of their parent slice.
# Part 2 — field "journey" (optional): only if plan/journeys.json exists. Every slice created on or
#          after CUTOFF needs an ID from journeys.json (journey or branch, also as a list) or "none: <reason>".
# Part 3 — freshness: is any source newer than the marker?
#
# Call:    plan/check-plan.sh           (form, then freshness)
#          plan/check-plan.sh --form    (form only)
# The file under test can be swapped (for the counter-check with a deliberately broken copy):
#          TASKS_FILE=<path> plan/check-plan.sh --form
# Exit code: 0 = all right, 1 = out of date or form error, 2 = check not possible.

set -u
cd "$(dirname "$0")/.." || exit 2

TASKS="${TASKS_FILE:-plan/tasks.json}"
JOURNEYS="${JOURNEYS_FILE:-plan/journeys.json}"
CUTOFF="${JOURNEY_CUTOFF:-2000-01-01}"   # ADJUST: from which creation date on the field "journey" is required
MARKER="plan/.plan-published"
PLAN="plan/project-plan.html"

# These files carry the content the plan shows. If one changes, the published plan is suspect.
SOURCES=(
  "docs/decisions.md"
  "docs/status.md"
  "plan/header.html"
  "plan/tasks.json"
  "plan/build-plan.py"
  "plan/plan-style.css"
  "$PLAN"
)   # ADJUST: further sources the plan shows (e.g. plan/journeys.json)
for f in plan/reports/*.html plan/signoff/*.html; do [ -f "$f" ] && SOURCES+=("$f"); done

check_form() {
  command -v jq >/dev/null 2>&1 || { echo "FORM: jq missing — check not possible."; return 2; }
  [ -f "$TASKS" ] || { echo "FORM ERROR: $TASKS missing."; return 1; }
  jq -e . "$TASKS" >/dev/null 2>&1 || { echo "FORM ERROR: $TASKS is not valid JSON."; return 1; }
  local errors
  errors=$(jq -r '
    def text: type == "string" and length > 0;
    def date: type == "string" and test("^[0-9]{4}-[0-9]{2}-[0-9]{2}");
    def base: (capture("^(?<b>[A-Z][0-9]+[a-z]?\\.[0-9]+)") // {b: null}).b;
    (.modules // []) as $ms
    | ($ms | map(.id)) as $ids
    | (.tasks // []) as $a
    | ($a | map(select(.module != null)) | map({key: .nr, value: .module}) | from_entries) as $mod_of
    | (
        (if (.tasks | type) == "array" then empty else "tasks missing or not a list" end),
        ( $ms[] | . as $b | (
            (if ($b.id | text) then empty else "id missing" end),
            (if ($b.name | text) then empty else "name missing" end),
            (if (["S","M","L","XL"] | index($b.size)) != null then empty else "size not S/M/L/XL" end),
            (if ($b.stage | text) then empty else "stage missing" end)
          ) | "Module \($b.id // "?"): \(.)" ),
        ( $ids | group_by(.) | map(select(length > 1) | .[0]) | .[] | "Module id twice: \(.)" ),
        ( $a | map(.nr) | group_by(.) | map(select(length > 1) | .[0]) | .[] | "Number twice: \(.)" ),
        ( $a[] | . as $x | (
            (if ($x.nr | text) then empty else "nr missing" end),
            (if ($x.id | text) then empty else "id missing" end),
            (if ($x.title | text) then empty else "title missing" end),
            (if (["open","running","waiting","done"] | index($x.status)) != null then empty
               else "status \"\($x.status)\" not open/running/waiting/done" end),
            (if ($x.who | type) == "array" then empty else "who is not a list" end),
            (if $x.done_on == null or ($x.done_on | date) then empty else "done_on not a date YYYY-MM-DD" end),
            (if $x.due == null or ($x.due | date) then empty else "due not a date YYYY-MM-DD" end),
            (if $x.created == null or ($x.created | date) then empty else "created not a date YYYY-MM-DD" end),
            (if $x.status == "waiting" and $x.done_on == null and ($x.waiting == null) then "status waiting without field waiting {kind, short}" else empty end),
            (if $x.waiting != null and (($x.waiting.kind | text) | not) then "waiting without kind" else empty end),
            (if $x.module == null or ($ids | index($x.module)) != null then empty
               else "module \"\($x.module)\" is not listed under modules" end),
            (if $x.signoff != null and ((["open","change","approved"] | index($x.signoff.state)) == null)
               then "signoff.state not open/change/approved" else empty end),
            (($x.nr | base) as $el
             | if $el != null and $el != $x.nr and ($mod_of[$el] // null) != null and $x.module != $mod_of[$el]
               then "follow-up: module \($x.module // "null") instead of \($mod_of[$el]) like \($el)" else empty end)
          ) | "Task \($x.nr // "?"): \(.)" )
      )
  ' "$TASKS" 2>&1)
  local rc=$?
  if [ $rc -ne 0 ]; then echo "FORM ERROR: the check itself failed (jq): $errors"; return 1; fi
  if [ -n "$errors" ]; then
    echo "FORM ERROR in $TASKS:"
    echo "$errors" | head -40 | sed 's/^/  - /'
    return 1
  fi
  echo "Form all right — $(jq '.modules // [] | length' "$TASKS") modules, $(jq '.tasks | length' "$TASKS") tasks."
  return 0
}

check_journey_field() {
  [ -f "$JOURNEYS" ] || return 0   # without a journey list, no required field
  local errors
  errors=$(jq -r --arg cutoff "$CUTOFF" --slurpfile w "$JOURNEYS" '
    ([($w[0].journeys // [])[].nr] + [($w[0].branches // [])[].id]) as $ids
    | def reason: type == "string" and test("^none: *[^ ].*");
      def known: type == "string" and (. as $k | $ids | index($k)) != null;
    .tasks[]
    | select((.created | type) == "string" and .created >= $cutoff)
    | .nr as $nr
    | if (has("journey") | not) or .journey == null then "\($nr): field journey missing (ID from journeys.json or \"none: <reason>\")"
      elif (.journey | reason) or (.journey | known) then empty
      elif (.journey | type) == "array" and (.journey | length) > 0 and (.journey | all(known)) then empty
      else "\($nr): journey \(.journey | tojson) is neither an ID from journeys.json nor \"none: <reason>\"" end
  ' "$TASKS" 2>&1)
  if [ -n "$errors" ]; then
    echo "JOURNEY FIELD ERROR (slices from $CUTOFF on):"
    echo "$errors" | head -40 | sed 's/^/  - /'
    return 1
  fi
  echo "Journey field all right."
  return 0
}

FORM_RC=0
check_form || FORM_RC=$?
[ "$FORM_RC" -eq 0 ] && { check_journey_field || FORM_RC=$?; }
if [ "${1:-}" = "--form" ]; then exit "$FORM_RC"; fi
echo

if [ ! -f "$MARKER" ]; then
  echo "PLAN OUT OF DATE: no marker ($MARKER) — the plan was never published from this checkout."
  exit 1
fi

NEWER=()
for f in "${SOURCES[@]}"; do
  [ -f "$f" ] || continue
  [ "$f" -nt "$MARKER" ] && NEWER+=("$f")
done

if [ ${#NEWER[@]} -eq 0 ]; then
  echo "Plan up to date — no source has changed since the last publication ($(head -1 "$MARKER" 2>/dev/null))."
  exit "$FORM_RC"
fi

echo "PLAN OUT OF DATE — changed since the last publication:"
for f in "${NEWER[@]}"; do echo "  - $f"; done
echo
echo "Bring it up to date and publish with:  /project-plan  (or at the end of the session /session-end)"
exit 1
