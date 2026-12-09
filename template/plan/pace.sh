#!/bin/bash
# Computes progress from the sources — never carry numbers forward, always compute them.
#
# There are no hour figures; what remains is counted or measured:
#
#   Modules per stage and size class        from plan/tasks.json (list "modules")
#   Slices done / total per module          from plan/tasks.json (status, done_on)
#   Working days per module                 distinct acceptance dates (done_on)
#   Working days on code overall            distinct commit days in the source folder (git log)
#
# Call:  plan/pace.sh            print the overview
#        plan/pace.sh --check    additionally: does plan/project-plan.html show the same slice count
#                                for the first unfinished module? Exit code 1 if not.

# --- ADJUST: configuration ---
SOURCE_DIR="${SOURCE_DIR:-app}"      # ADJUST: code subfolder, like APP in the hooks and mods (for the working days on code)
# ------------------------------

set -u
MODE="${1:-}"
cd "$(dirname "$0")/.." || exit 2
command -v python3 >/dev/null 2>&1 || { echo "python3 missing"; exit 2; }

echo "Modules (plan/tasks.json)"
python3 - <<'PY'
import json
D = json.load(open('plan/tasks.json', encoding='utf-8'))
A, MODS = D['tasks'], D.get('modules', [])
def state(b):
    hs = [a for a in A if a.get('module') == b['id']]
    if hs:
        f = sum(1 for a in hs if a.get('done_on') or a['status'] == 'done')
        return 'done' if f == len(hs) else ('running' if f or any(a['status'] == 'running' for a in hs) else 'open')
    s = (b.get('state') or 'open').lower()
    return next((n for n in ('done', 'running') if s.startswith(n)), 'open')
order = []
for b in MODS:
    if b.get('stage') not in order: order.append(b.get('stage'))
for s in order:
    g = [b for b in MODS if b.get('stage') == s]
    k = {x: sum(1 for b in g if b.get('size') == x) for x in ('S', 'M', 'L', 'XL')}
    st = {x: sum(1 for b in g if state(b) == x) for x in ('done', 'running', 'open')}
    print(f"  Stage {s:<3} {len(g):2d} {'module ' if len(g) == 1 else 'modules'}  (S {k['S']} · M {k['M']} · L {k['L']} · XL {k['XL']})  "
          f"done {st['done']} · running {st['running']} · open {st['open']}")
PY

echo
echo "Slices and working days (plan/tasks.json)"
ROWS=$(python3 - <<'PY'
import json
D = json.load(open('plan/tasks.json', encoding='utf-8'))
A = D['tasks']
for b in D.get('modules', []):
    hs = [a for a in A if a.get('module') == b['id']]
    if not hs: continue
    done = [a for a in hs if a.get('done_on') or a['status'] == 'done']
    dated = [a for a in done if a.get('done_on')]
    print(b['id'], len(done), len(hs), len({a['done_on'] for a in dated}), len(dated))
PY
)
CURRENT=""
while read -r MODULE DONE TOTAL DAYS DATED; do
  [ -n "$MODULE" ] || continue
  if [ "$DATED" -lt "$DONE" ]; then
    DAYTEXT="working days recorded incompletely (only $DATED of $DONE acceptances dated)"
  elif [ "$DAYS" -eq 1 ]; then DAYTEXT="on 1 working day"
  else DAYTEXT="on $DAYS working days"; fi
  printf '  %-4s %2d / %2d slices done · %s\n' "$MODULE" "$DONE" "$TOTAL" "$DAYTEXT"
  [ "$DONE" -lt "$TOTAL" ] && [ -z "$CURRENT" ] && CURRENT="$MODULE $DONE $TOTAL"
done <<< "$ROWS"

echo
if git rev-parse --git-dir >/dev/null 2>&1; then
  DAY_LIST=$(git log --format='%ad' --date=short -- "$SOURCE_DIR/" 2>/dev/null | sort -u)
  CODE_DAYS=$(printf '%s' "$DAY_LIST" | grep -c . || true)
  echo "Working days on code per git: $CODE_DAYS ($(printf '%s\n' "$DAY_LIST" | head -1) to $(printf '%s\n' "$DAY_LIST" | tail -1))"
else
  echo "Working days on code: no git repo — not measurable"
fi

if [ "$MODE" = "--check" ]; then
  if [ -z "$CURRENT" ]; then echo "No unfinished module with slices — nothing to check."; exit 0; fi
  set -- $CURRENT
  EXPECTED="$2 / $3"
  if [ ! -f plan/project-plan.html ]; then echo "PLAN MISSING: plan/project-plan.html — run python3 plan/build-plan.py first"; exit 1; fi
  # read exactly the panel of this module, not any place with the same number
  ACTUAL=$(python3 -c '
import re, sys
t = open("plan/project-plan.html", encoding="utf-8").read()
m = re.search(r"id=\"mod-" + re.escape(sys.argv[1]) + r"\".*?<span class=\"counter\">([^<]*) slices done", t, re.S)
print(m.group(1) if m else "")' "$1")
  if [ "$ACTUAL" = "$EXPECTED" ]; then
    echo "Project plan shows $1 with $EXPECTED slices — matches."
  else
    echo "PLAN OUT OF DATE: plan/project-plan.html shows \"${ACTUAL:-nothing}\" instead of \"$EXPECTED\" slices for $1."
    exit 1
  fi
fi
exit 0
