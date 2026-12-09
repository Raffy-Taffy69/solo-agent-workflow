// Pipeline board: the two shell queries and their parsing. Read only (ls, grep, sed, git
// worktree list, stat, /proc/<pid>); writes nothing and stops nothing. Output: one line per finding,
// fields separated by tab, the first field names the kind.
//
//   Z  time offset                      clock of the query (date +%s, date +%z)
//   W  slot run tree start alive        test slot (~/<TEST_SLOT_REL>/slot-*/who)
//   K  switch waiting                   fast lane: file fastlane present (1/0), entries in queue-k
//   S  log id start tree candidate files serial batches expected rc   newest batch run
//   P  lane end-rc end-sec done testfiles logline                     per lane
//   E  text                             result line (Total, SUM CHECK, RED/GREEN, Duration)
//   F  minutes                          duration of earlier batch runs (newest first, at most 20)
//   B  branch tree kind file mtime line newest report per builder branch (kind builder|reviewer)
//   Y  branch tree                      builder branch with tree
//   M  branch                           branch tip is already in main
//   N  session name cwd                 other live Claude session under ~/code/ (~/.claude/sessions)
//   A  session agent type description model first-timestamp change   open subagent there
//   D  file type first last             earlier agent runs (second query)
//
// The script contains no dollar-curly-brace anywhere: String.raw would read it as a placeholder.
// Call: bash -c QUERY board <own session id>; $1 excludes the own session.

import type {
  PipelineBranch,
  PipelineEstimate,
  PipelineForeign,
  PipelineLane,
  PipelineReport,
  PipelineRun,
  PipelineSlot,
  PipelineState,
} from '../types'
import { PROJECT_REL, TEST_SLOT_REL } from './config'

// The paths come from hooks/config.ts (JavaScript inserts them on load); otherwise the script has
// no dollar-curly-brace, because String.raw would read it as a placeholder.
export const QUERY = String.raw`
H="$HOME/${PROJECT_REL}"
O="$HOME/${TEST_SLOT_REL}"
printf 'Z\t%s\t%s\n' "$(date +%s)" "$(date +%z)"
WT=$(git -C "$H" worktree list --porcelain 2>/dev/null)

for d in "$O"/slot-*; do
  [ -d "$d" ] || continue
  p=$(basename "$d"); w="$d/who"
  if [ -f "$w" ]; then
    run=$(sed -n 's/^run=//p' "$w" | head -1); tree=$(sed -n 's/^tree=//p' "$w" | head -1)
    start=$(sed -n 's/^start=//p' "$w" | head -1); pid=$(sed -n 's/^pid=//p' "$w" | head -1)
    alive=0; [ -n "$pid" ] && [ -d "/proc/$pid" ] && alive=1
    printf 'W\t%s\t%s\t%s\t%s\t%s\n' "$p" "$run" "$tree" "$start" "$alive"
  else
    printf 'W\t%s\t\t\t\t0\n' "$p"
  fi
done

# Fast lane: switch and waiting entries of the small runs; slot-k itself comes in above via slot-*.
fl=0; [ -f "$O/fastlane" ] && fl=1
qk=0; for f in "$O"/queue-k/*; do [ -f "$f" ] && qk=$((qk+1)); done
printf 'K\t%s\t%s\n' "$fl" "$qk"

log=$(ls -t "$H"/work/lead/*-batch.log 2>/dev/null | head -1)
if [ -n "$log" ]; then
  first=$(grep -m1 ' test files, .* of them in the serial lane' "$log")
  cmd=$(grep -m1 'command starts:' "$log")
  id=$(printf '%s' "$first" | sed -n 's/^\[batch-run [0-9:]* \([^]]*\)\].*/\1/p')
  [ -n "$id" ] || id=$(printf '%s' "$cmd" | sed -n 's/^\[test-slot [0-9:]* \([^]]*\)\].*/\1/p')
  begin=$(printf '%s' "$first" | sed -n 's/^\[batch-run \([0-9:]*\) .*/\1/p')
  tree=$(printf '%s' "$first" | sed -n 's/.*tree \([^ ]*\) .*/\1/p')
  files=$(printf '%s' "$first" | sed -n 's/.* \([0-9][0-9]*\) test files, .*/\1/p')
  serial=$(printf '%s' "$first" | sed -n 's/.* \([0-9][0-9]*\) of them in the serial lane.*/\1/p')
  batches=$(printf '%s' "$first" | sed -n 's/.* \([0-9][0-9]*\) batches · .*/\1/p')
  logs=$(printf '%s' "$first" | sed -n 's/.*logs \([^ ]*\)$/\1/p')
  expected=$(printf '%s' "$cmd" | grep -o -- '--skipped [^ ]*' | head -1 | cut -d' ' -f2)
  candidate=$(printf '%s\n' "$WT" | awk -v b="$tree" '$1=="worktree"{w=$2} $1=="branch" && w==b {sub("refs/heads/","",$2); print $2; exit}')
  rc=$(sed -n 's/.*\] Command finished, exit code \([0-9][0-9]*\).*/\1/p' "$log" | tail -1)
  printf 'S\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$(basename "$log")" "$id" "$begin" "$tree" "$candidate" "$files" "$serial" "$batches" "$expected" "$rc"
  grep -o 'Lane [A-Za-z0-9_-]* started' "$log" | awk '!s[$2]++{print $2}' | while read -r s; do
    erc=''; esec=''; fin=0; tf=''
    if [ -n "$logs" ] && [ -f "$logs/$s.end" ]; then read -r erc esec < "$logs/$s.end"; fi
    line=$(grep -E "\] Lane $s (green|RED) after" "$log" | tail -1 | sed 's/^\[[^]]*\] *//' | tr -d '\t' | cut -c1-200)
    if [ -n "$logs" ] && [ -f "$logs/$s.log" ]; then
      fin=$(grep -cE '^ (✓|❯|×|↓) [^ ]+\.test\.tsx? \(' "$logs/$s.log")
      tf=$(grep -E '^ +Test Files +[0-9]' "$logs/$s.log" | tail -1 | sed -n 's/.*(\([0-9][0-9]*\))[[:space:]]*$/\1/p')
    fi
    printf 'P\t%s\t%s\t%s\t%s\t%s\t%s\n' "$s" "$erc" "$esec" "$fin" "$tf" "$line"
  done
  grep -E '\] +(Total:|SUM CHECK|RED — |GREEN after|Duration [0-9]+ min)' "$log" | sed 's/^\[[^]]*\] *//' | tr -d '\t' | cut -c1-400 | while IFS= read -r l; do printf 'E\t%s\n' "$l"; done
  ls -t "$H"/work/lead/*-batch.log | while read -r f; do
    [ "$f" = "$log" ] && continue
    grep -hoE '\] (GREEN after|Duration) [0-9]+ min$' "$f" | tail -1 | grep -oE '[0-9]+'
  done | head -20 | while read -r m; do printf 'F\t%s\n' "$m"; done
fi

printf '%s\n' "$WT" | awk '$1=="worktree"{w=$2} $1=="branch"{b=$2; sub("refs/heads/","",b); if (b ~ /^builder\//) print b "\t" w}' | while IFS=$'\t' read -r b w; do
  k=$(printf '%s' "$b" | sed 's|^builder/||')
  printf 'Y\t%s\t%s\n' "$b" "$w"
  # In main: the tip is an ancestor of main and not main itself (a freshly created branch without
  # a commit of its own would otherwise already show under "Done").
  if [ "$(git -C "$H" rev-parse -q --verify "$b" 2>/dev/null)" != "$(git -C "$H" rev-parse -q --verify main 2>/dev/null)" ] &&
    git -C "$H" merge-base --is-ancestor "$b" main 2>/dev/null; then printf 'M\t%s\n' "$b"; fi
  for a in builder reviewer; do
    f=$(ls -t "$H/work/$a"/????-??-??-"$k".md "$H/work/$a"/????-??-??-*-"$k".md 2>/dev/null | head -1)
    [ -n "$f" ] && printf 'B\t%s\t%s\t%s\t%s\t%s\t%s\n' "$b" "$w" "$a" "$(basename "$f")" "$(stat -c %Y "$f")" "$(head -1 "$f" | tr -d '\t\r' | cut -c1-300)"
  done
done

# Agents of other sessions. A session only counts if it is alive: ~/.claude/sessions/<pid>.json,
# /proc/<pid> exists and its start time (stat field 22) equals procStart (protects against a
# reused PID). Only working directories under ~/code/, never the own session ($1).
# A subagent counts as running if its meta.json has no "finished":true, its transcript was
# written in the last 24 h and the last message about it in the session's transcript does not
# say "killed", "failed" or "… finished".
me="$1"
for f in "$HOME"/.claude/sessions/*.json; do
  [ -f "$f" ] || continue
  pid=$(sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p' "$f")
  sid=$(sed -n 's/.*"sessionId":"\([^"]*\)".*/\1/p' "$f")
  cwd=$(sed -n 's/.*"cwd":"\([^"]*\)".*/\1/p' "$f")
  ps=$(sed -n 's/.*"procStart":"\([^"]*\)".*/\1/p' "$f")
  name=$(sed -n 's/.*"name":"\([^"]*\)".*/\1/p' "$f" | tr -d '\t')
  [ -n "$pid" ] && [ -n "$sid" ] || continue
  [ "$sid" = "$me" ] && continue
  case "$cwd" in "$HOME"/code/*) ;; *) continue ;; esac
  [ -r "/proc/$pid/stat" ] || continue
  [ "$(sed 's/^.*) //' "/proc/$pid/stat" | cut -d' ' -f20)" = "$ps" ] || continue
  pj="$HOME/.claude/projects/$(printf '%s' "$cwd" | sed 's/[^A-Za-z0-9]/-/g')"
  parent="$pj/$sid.jsonl"
  printf 'N\t%s\t%s\t%s\n' "$sid" "$name" "$cwd"
  find "$pj/$sid/subagents" -maxdepth 1 -name 'agent-*.jsonl' -mmin -1440 2>/dev/null | while read -r j; do
    m=$(printf '%s' "$j" | sed 's/\.jsonl$/.meta.json/')
    [ -f "$m" ] || continue
    grep -q '"finished":true' "$m" && continue
    id=$(basename "$j" .jsonl | sed 's/^agent-//')
    if [ -f "$parent" ]; then
      w=$(grep -F "<task-id>$id</task-id>" "$parent" | tail -1 | sed "s|.*<task-id>$id</task-id>|@|" | cut -c1-800)
      case "$w" in *'<status>killed</status>'*|*'<status>failed</status>'*|*'finished</summary>'*) continue ;; esac
    fi
    type=$(sed -n 's/.*"agentType":"\([^"]*\)".*/\1/p' "$m")
    desc=$(sed -n 's/.*"description":"\([^"]*\)".*/\1/p' "$m" | tr -d '\t')
    mod=$(sed -n 's/.*"model":"\([^"]*\)".*/\1/p' "$m")
    a=$(head -n 2 "$j" | grep -o '"timestamp":"[^"]*"' | head -1 | cut -d'"' -f4)
    printf 'A\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$sid" "$id" "$type" "$desc" "$mod" "$a" "$(stat -c %Y "$j")"
  done
done
exit 0
`

// Earlier agent runs: the newest 200 finished subagent transcripts of this project
// (meta.json with "finished":true), each with first and last timestamp. Expensive (a few seconds),
// so only every 30 minutes and only while the side panel is open.
export const DURATION_QUERY = String.raw`
# board: durations of earlier agent runs
H="$HOME/${PROJECT_REL}"
P="$HOME/.claude/projects/$(printf '%s' "$H" | sed 's/[^A-Za-z0-9]/-/g')"
ls -t "$P"/*/subagents/*.meta.json 2>/dev/null | head -200 | while read -r m; do
  grep -q '"finished":true' "$m" || continue
  j=$(printf '%s' "$m" | sed 's/\.meta\.json$/.jsonl/'); [ -f "$j" ] || continue
  t=$(grep -o '"agentType":"[^"]*"' "$m" | head -1 | cut -d'"' -f4)
  a=$(head -c 4000 "$j" | grep -o '"timestamp":"[^"]*"' | head -1 | cut -d'"' -f4)
  b=$(tail -c 4000 "$j" | grep -o '"timestamp":"[^"]*"' | tail -1 | cut -d'"' -f4)
  [ -n "$t" ] && [ -n "$a" ] && [ -n "$b" ] && printf 'D\t%s\t%s\t%s\t%s\n' "$(basename "$j")" "$t" "$a" "$b"
done
exit 0
`

const num = (s: string | undefined): number => {
  const n = Number(s)
  return s !== undefined && s !== '' && Number.isFinite(n) ? n : 0
}

/** Files per batch like vitest 5 `calculateShardRange`: the first (n mod k) batches get one more each. */
export const share = (n: number, i: number, k: number): number => {
  if (k <= 0 || i < 1 || i > k || n <= 0) return 0
  const base = Math.floor(n / k)
  return i <= n % k ? base + 1 : base
}

/** Quantile with linear interpolation between neighbouring values (like Excel QUARTILE.INC). */
export const quantile = (xs: readonly number[], q: number): number => {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return (s[lo] ?? 0) + ((s[hi] ?? 0) - (s[lo] ?? 0)) * (pos - lo)
}

/** With fewer earlier runs than this there is no range ("unknown"). */
export const MIN_RUNS = 4

/** Middle half (25th to 75th percentile) of earlier run times in minutes; n = number of runs. */
export const range = (xs: readonly number[]): PipelineEstimate => ({
  from: xs.length >= MIN_RUNS ? Math.round(quantile(xs, 0.25)) : 0,
  to: xs.length >= MIN_RUNS ? Math.round(quantile(xs, 0.75)) : 0,
  n: xs.length,
})

export type Remaining = { kind: 'unknown' | 'range' | 'upTo' | 'longer'; from: number; to: number }

/** How much longer, from the range of earlier runs and the run time so far (minutes). */
export const remaining = (sp: PipelineEstimate | undefined, runMin: number): Remaining => {
  if (sp === undefined || sp.n < MIN_RUNS || runMin < 0) return { kind: 'unknown', from: 0, to: 0 }
  if (runMin >= sp.to) return { kind: 'longer', from: sp.from, to: sp.to }
  const to = Math.max(1, Math.round(sp.to - runMin))
  if (runMin >= sp.from) return { kind: 'upTo', from: 0, to }
  return { kind: 'range', from: Math.max(1, Math.round(sp.from - runMin)), to }
}

/** Short form for a table cell: "20–110m", "≤40m", "longer", "?". */
export const remainingShort = (n: Remaining): string =>
  n.kind === 'range' ? `${n.from}–${n.to}m` : n.kind === 'upTo' ? `≤${n.to}m` : n.kind === 'longer' ? 'longer' : '?'

/** Long form with source: "20–110 min left (estimate, 8 runs)". */
export const remainingLong = (n: Remaining, sp: PipelineEstimate | undefined): string => {
  const z = sp?.n ?? 0
  if (n.kind === 'range') return `${n.from}–${n.to} min left (estimate, ${z} runs)`
  if (n.kind === 'upTo') return `up to ~${n.to} min left (estimate, ${z} runs)`
  if (n.kind === 'longer') return `longer than usual (middle half ${n.from}–${n.to} min, ${z} runs)`
  return `time left: unknown (${z} earlier runs, fewer than ${MIN_RUNS})`
}

const laneFrom = (f: string[], run: { files: number; serial: number; batches: number }): PipelineLane => {
  const name = f[1] ?? ''
  const erc = f[2] ?? ''
  const line = f[6] ?? ''
  let state: PipelineLane['state'] = 'running'
  let rc: number | null = null
  let minutes: number | null = null
  if (erc !== '') {
    rc = num(erc)
    state = rc === 0 ? 'green' : 'red'
    minutes = Math.round(num(f[3]) / 60)
  } else {
    const green = /green after (\d+) min/.exec(line)
    const red = /RED after (\d+) min(?:, exit code (\d+))?/.exec(line)
    if (green) {
      state = 'green'
      rc = 0
      minutes = num(green[1])
    } else if (red) {
      state = 'red'
      rc = red[2] !== undefined ? num(red[2]) : null
      minutes = num(red[1])
    }
  }
  const tf = f[5] ?? ''
  let total = 0
  let source: PipelineLane['source'] = ''
  const batchNo = /^s(\d+)$/.exec(name)
  if (tf !== '') {
    total = num(tf)
    source = 'vitest'
  } else if (batchNo && run.files > 0 && run.batches > 0) {
    total = share(run.files - run.serial, num(batchNo[1]), run.batches)
    source = total > 0 ? 'split' : ''
  } else if (name === 'sl' && run.serial > 0) {
    total = run.serial
    source = 'split'
  }
  return { name, state, done: total > 0 ? num(f[4]) : 0, total, source, rc, minutes }
}

/** Parses the output of QUERY. Agents and estimate come from elsewhere. */
export const parse = (
  out: string,
): Pick<PipelineState, 'time' | 'offset' | 'run' | 'branches' | 'slots' | 'foreign' | 'fastlane'> => {
  let fastlane: PipelineState['fastlane'] = { on: false, waiting: 0 }
  let time = 0
  let offset = 0
  let run: PipelineRun | null = null
  const slots: PipelineSlot[] = []
  const branches = new Map<string, PipelineBranch>()
  const lanes: string[][] = []
  const result: string[] = []
  const previous: number[] = []
  const sessions = new Map<string, string>()
  const foreign: PipelineForeign[] = []

  for (const line of out.split('\n')) {
    const f = line.split('\t')
    const kind = f[0]
    if (kind === 'Z') {
      time = num(f[1])
      const z = f[2] ?? ''
      const sign = z.startsWith('-') ? -1 : 1
      offset = sign * (num(z.slice(1, 3)) * 3600 + num(z.slice(3, 5)) * 60)
    } else if (kind === 'K' && f.length >= 3) {
      fastlane = { on: f[1] === '1', waiting: num(f[2]) }
    } else if (kind === 'W' && f.length >= 6) {
      slots.push({
        slot: f[1] ?? '',
        run: f[2] ?? '',
        tree: f[3] ?? '',
        start: num(f[4]),
        alive: f[5] === '1',
      })
    } else if (kind === 'S' && f.length >= 11) {
      const rc = f[10] ?? ''
      run = {
        log: f[1] ?? '',
        id: f[2] ?? '',
        start: f[3] ?? '',
        startEpoch: 0,
        tree: f[4] ?? '',
        candidate: f[5] ?? '',
        files: num(f[6]),
        serial: num(f[7]),
        batches: num(f[8]),
        expectedSkipped: f[9] ?? '',
        state: rc !== '' ? 'finished' : 'gone',
        rc: rc !== '' ? num(rc) : null,
        lanes: [],
        result: [],
        previous: [],
      }
    } else if (kind === 'P' && f.length >= 7) {
      lanes.push(f)
    } else if (kind === 'E' && f.length >= 2) {
      result.push(f.slice(1).join(' ').trim())
    } else if (kind === 'F') {
      const m = num(f[1])
      if (m > 0) previous.push(m)
    } else if ((kind === 'Y' || kind === 'B') && f.length >= 3) {
      const name = f[1] ?? ''
      const b = branches.get(name) ?? { branch: name, tree: f[2] ?? '', builder: null, reviewer: null, inMain: false }
      if (kind === 'B' && f.length >= 7) {
        const file = f[4] ?? ''
        const report: PipelineReport = {
          file,
          line: f.slice(6).join(' ').trim(),
          date: /^\d{4}-\d{2}-\d{2}/.exec(file)?.[0] ?? '',
          mtime: num(f[5]),
        }
        if (f[3] === 'builder') b.builder = report
        else if (f[3] === 'reviewer') b.reviewer = report
      }
      branches.set(name, b)
    } else if (kind === 'M' && f.length >= 2) {
      const b = branches.get(f[1] ?? '')
      if (b) b.inMain = true
    } else if (kind === 'N' && f.length >= 3) {
      sessions.set(f[1] ?? '', f[2] ?? '')
    } else if (kind === 'A' && f.length >= 8) {
      const start = Date.parse(f[6] ?? '')
      foreign.push({
        session: f[1] ?? '',
        sessionName: '',
        id: f[2] ?? '',
        type: f[3] ?? '',
        description: f[4] ?? '',
        model: modelName(f[5]),
        start: Number.isFinite(start) ? start : 0,
        last: num(f[7]),
      })
    }
  }

  if (run !== null) {
    const r: PipelineRun = run
    r.lanes = lanes.map(f => laneFrom(f, r))
    r.result = result
    r.previous = previous
    const slot = slots.find(p => p.run !== '' && p.run === r.id)
    if (r.rc === null && slot !== undefined && slot.alive) {
      r.state = 'running'
      r.startEpoch = slot.start
    }
  }

  for (const a of foreign) a.sessionName = sessions.get(a.session) || a.session.slice(0, 8)
  foreign.sort((a, b) => a.sessionName.localeCompare(b.sessionName) || a.start - b.start)

  return { time, offset, run, branches: sortBranches([...branches.values()]), slots, foreign, fastlane }
}

const newer = (a: PipelineReport | null, b: PipelineReport | null): boolean => {
  // true if a is newer than b (first the date in the name, then the modification time)
  if (a === null) return false
  if (b === null) return true
  if (a.date !== b.date) return a.date > b.date
  return a.mtime >= b.mtime
}

const sortBranches = (bs: PipelineBranch[]): PipelineBranch[] => {
  const newest = (b: PipelineBranch) => (newer(b.reviewer, b.builder) ? b.reviewer : b.builder)
  return bs.sort((x, y) => {
    const a = newest(x)
    const b = newest(y)
    if (a === null && b === null) return x.branch.localeCompare(y.branch)
    if (a === null) return 1
    if (b === null) return -1
    return newer(a, b) ? -1 : 1
  })
}

export type BranchStatus = { word: string; color: 'success' | 'suggestion' | 'warning' | 'error' | ''; source: 'builder' | 'reviewer' | '' }

/** Verdict of a reviewer first line; null if the line is not a verdict (e.g. a heading). */
export const verdict = (line: string): BranchStatus | null => {
  const t = line.replace(/\*/g, '').trim()
  if (!/^VERDICT\b[^:]*:|^(NOT )?APPROV|^BLOCK|^SIGN-?OFF/i.test(t)) return null
  const word = t.replace(/^VERDICT\b[^:]*:\s*/i, '')
  if (/holds candidate:\s*yes/i.test(t) || /^(BLOCK|NOT\s+(APPROV|SIGN))/i.test(word)) {
    return { word: 'holds', color: 'error', source: 'reviewer' }
  }
  if (/APPROV|SIGN-?OFF/i.test(word)) return { word: 'approved', color: 'success', source: 'reviewer' }
  return null
}

/** Result of a builder first line: DONE, PARTIAL, otherwise the word itself without color. */
export const result = (line: string): BranchStatus | null => {
  const m = /^\**\s*RESULT:\s*\**\s*([A-Za-z]+)/.exec(line.trim())
  if (!m) return null
  const w = (m[1] ?? '').toUpperCase()
  if (w === 'DONE') return { word: 'done', color: 'suggestion', source: 'builder' }
  if (w === 'PARTIAL') return { word: 'partial', color: 'warning', source: 'builder' }
  return { word: (m[1] ?? '').toLowerCase(), color: '', source: 'builder' }
}

/**
 * Status of a branch. The reviewer report decides as long as it is not from an earlier day than
 * the builder report (date in the file name). The modification time is no use here: builder
 * reports are still amended after the verdict, whereas a follow-up
 * gets a short name of its own (such as v12b).
 */
export const statusOf = (b: PipelineBranch): BranchStatus => {
  if (b.reviewer !== null && (b.builder === null || b.reviewer.date >= b.builder.date)) {
    return verdict(b.reviewer.line) ?? { word: 'verdict unclear', color: '', source: 'reviewer' }
  }
  if (b.builder !== null) return result(b.builder.line) ?? { word: 'result unclear', color: '', source: 'builder' }
  return { word: 'no report yet', color: '', source: '' }
}

/** Parses DURATION_QUERY: range (middle half) per agent type over the newest 20 runs. */
export const parseDurations = (out: string): Record<string, PipelineEstimate> => {
  const seen = new Set<string>()
  const per = new Map<string, number[]>()
  for (const line of out.split('\n')) {
    const f = line.split('\t')
    if (f[0] !== 'D' || f.length < 5) continue
    const file = f[1] ?? ''
    if (seen.has(file)) continue
    seen.add(file)
    const a = Date.parse(f[3] ?? '')
    const b = Date.parse(f[4] ?? '')
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) continue
    const type = f[2] ?? ''
    const list = per.get(type) ?? []
    if (list.length < 20) list.push((b - a) / 60000)
    per.set(type, list)
  }
  const estimates: Record<string, PipelineEstimate> = {}
  for (const [type, list] of per) estimates[type] = range(list)
  return estimates
}

/** Slice ids from the description (V-12b, B1.01, K-7), otherwise the short name of the tree. */
export const slice = (description: string, cwd: string): string => {
  const hits = description.match(/\b(?:V-\d+[a-z0-9]*|[AB]\d+(?:\.\d+[a-z0-9]*)?|K-?\d+[a-z0-9]*)\b/g)
  if (hits && hits.length > 0) return [...new Set(hits)].join(' + ')
  const tree = /-wt-([^/]+)\/?$/.exec(cwd)
  return tree?.[1] ?? ''
}

/** claude-opus-5-5 → Opus 5.5; short name opus → Opus (no version: there is no source for one). */
export const modelName = (id: string | undefined): string => {
  if (id === undefined || id === '') return ''
  if (/^(opus|sonnet|haiku|fable)$/i.test(id)) return id.charAt(0).toUpperCase() + id.slice(1).toLowerCase()
  const m = /claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(id)
  if (!m) return id
  const name = (m[1] ?? '').charAt(0).toUpperCase() + (m[1] ?? '').slice(1).toLowerCase()
  return `${name} ${m[2] ?? ''}${m[3] !== undefined && m[3].length <= 2 ? `.${m[3]}` : ''}`
}
