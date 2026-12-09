// Pure rules of the agent-alarm, without access to $ — testable on their own.

export const AGENTS = ['builder', 'reviewer', 'architect', 'consultant', 'product', 'legal'] as const

// After this much silence a running agent counts as "stuck" (if the other conditions hold).
export const SILENCE_MS = 45 * 60 * 1000
// At most one stuck notice per agent within this time.
export const STUCK_INTERVAL_MS = 60 * 60 * 1000

export type Report = { agent: string; file: string; mtimeMs: number; line: string }
export type Slot = { run: string; tree: string }
export type Proc = { pid: string; cwd: string }
export type Tree = { path: string; branch: string }
export type Situation = {
  today: string
  reports: Report[]
  slots: Slot[]
  procs: Proc[]
  trees: Tree[]
}

// One shell call per tick; output line by line, fields separated by tab.
//   D <today>
//   R <agent> <file> <mtime s> <first line>
//   W <run> <tree>       (test-slot who file; waiting entries of the queue have no tree)
//   N <pid> <cwd>        (node processes)
//   T <path> <branch>
export function script(project: string, testSlots: string): string {
  return String.raw`
P=${quote(project)}; O=${quote(testSlots)}
today=$(date +%F)
printf 'D\t%s\n' "$today"
for a in ${AGENTS.join(' ')}; do
  for f in "$P/work/$a/$today"-*.md; do
    [ -f "$f" ] || continue
    z=$(head -n 1 "$f" 2>/dev/null | tr '\t\r' '  ' | cut -c1-300)
    printf 'R\t%s\t%s\t%s\t%s\n' "$a" "$(basename "$f")" "$(stat -c %Y "$f")" "$z"
  done
done
for w in "$O"/slot-*/who; do
  [ -f "$w" ] || continue
  printf 'W\t%s\t%s\n' "$(sed -n 's/^run=//p' "$w" | head -1)" "$(sed -n 's/^tree=//p' "$w" | head -1)"
done
# Entries waiting in the test-slot queue (queue/<epoch>-<run>) count like a busy slot.
for q in "$O"/queue/*; do
  [ -e "$q" ] && printf 'W\t%s\t\n' "$(basename "$q" | sed 's/^[0-9]*-//')"
done
# Recognise node processes by their executable: their name often differs
# (MainThread, "npm run check:", "next-server (v1…"), so pgrep -x node would not find them.
ls -l /proc/[0-9]*/exe 2>/dev/null | awk '$NF ~ /\/node$/ {split($(NF-2),a,"/"); print a[3]}' | while read -r p; do
  c=$(readlink "/proc/$p/cwd" 2>/dev/null) && printf 'N\t%s\t%s\n' "$p" "$c"
done
git -C "$P" worktree list --porcelain 2>/dev/null | awk '/^worktree /{w=substr($0,10)} /^branch /{b=substr($0,8); sub("^refs/heads/","",b); printf "T\t%s\t%s\n", w, b}'
`
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export function readSituation(output: string): Situation {
  const s: Situation = { today: '', reports: [], slots: [], procs: [], trees: [] }
  for (const line of output.split('\n')) {
    const t = line.split('\t')
    const f = (i: number) => t[i] ?? ''
    if (f(0) === 'D') s.today = f(1)
    else if (f(0) === 'R' && t.length >= 5) s.reports.push({ agent: f(1), file: f(2), mtimeMs: (Number(f(3)) || 0) * 1000, line: t.slice(4).join(' ') })
    else if (f(0) === 'W') s.slots.push({ run: f(1), tree: f(2) })
    else if (f(0) === 'N') s.procs.push({ pid: f(1), cwd: f(2) })
    else if (f(0) === 'T') s.trees.push({ path: f(1), branch: f(2) })
  }
  return s
}

export const shortName = (file: string) => file.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '')

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

// Closing lines: RESULT: (builder and others), VERDICT: (reviewer), CUT: (architect), DECISION: (consultant).
export const isClosing = (line: string) => /^(RESULT|VERDICT|CUT|DECISION):/.test(line)

// Compares the first lines with the state seen last. A file is reported if it is new
// or its first line changed — and it starts with a closing line.
// `seen === null` means first look: only remember, report nothing.
export function newClosings(
  seen: Readonly<Record<string, string>> | null,
  reports: readonly Report[],
): { notices: string[]; seen: Record<string, string> } {
  const next: Record<string, string> = {}
  const notices: string[] = []
  for (const r of reports) {
    const key = `${r.agent}/${r.file}`
    next[key] = r.line
    if (seen === null) continue
    if (seen[key] === r.line) continue
    if (!isClosing(r.line)) continue
    notices.push(`${r.agent} ${shortName(r.file)}: ${truncate(r.line, 160)}`)
  }
  return { notices, seen: next }
}

// Short name of the slice from the description of the agent call, by a fixed rule:
// "V-12b" → v12b, "A2.03b" → a2-03b (that is how branches, trees and reports are named). First match wins.
export function shortFrom(text: string): string | undefined {
  const v = /\bV-?(\d{2,4}[a-z]?)\b/i.exec(text)
  const a = /\b([A-C]\d{1,2})\.(\d{1,2}[a-z]?)\b/i.exec(text)
  const hit = [v && { i: v.index, k: `v${v[1]}` }, a && { i: a.index, k: `${a[1]}-${a[2]}` }]
    .filter((x): x is { i: number; k: string } => Boolean(x))
    .sort((x, y) => x.i - y.i)[0]
  return hit?.k.toLowerCase()
}

const under = (path: string, tree: string) => path === tree || path.startsWith(`${tree}/`)
const containsShort = (text: string, short: string) => new RegExp(`(^|[-/_])${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[-/_])`).test(text)

export type AgentBrief = {
  id: string
  type: string
  description: string
  name?: string
  startTime: number
  /** last model request of the agent (AgentInfo.lastRequest); missing before the first */
  lastRequest?: { at: number }
}

export type Verdict =
  | { kind: 'unclear'; reason: string }
  | { kind: 'alive'; reason: string }
  | { kind: 'stuck'; short: string; tree: string; silentMin: number; report?: string; requestMin?: number }

// Fixed rule "stuck": the agent is running (checked before), its report (if any) unchanged for
// ≥ 45 min — without a report the start counts —, no test-slot `who` with its id or in its tree
// (an entry in the test-slot queue counts too), no node process with its working directory in its tree,
// last model request (`lastRequest.at`) ≥ 45 min ago — if it is missing, this condition is dropped.
// If the short name or the tree cannot be determined, no verdict is given (no false alarms).
export function verdict(agent: AgentBrief, s: Situation, now: number): Verdict {
  const short = shortFrom(`${agent.description} ${agent.name ?? ''}`)
  if (!short) return { kind: 'unclear', reason: 'no short name in the description' }
  const tree = s.trees.find(t => t.branch.endsWith(`/${short}`) || t.branch === short || t.path.endsWith(`-wt-${short}`))?.path
  if (!tree) return { kind: 'unclear', reason: `no tree for ${short}` }
  const report = s.reports
    .filter(r => r.agent === agent.type && containsShort(shortName(r.file), short))
    .sort((x, y) => y.mtimeMs - x.mtimeMs)[0]
  const last = Math.max(agent.startTime, report?.mtimeMs ?? 0)
  if (now - last < SILENCE_MS) return { kind: 'alive', reason: 'report or start younger than 45 min' }
  const request = agent.lastRequest?.at
  const withRequest = typeof request === 'number' && Number.isFinite(request)
  if (withRequest && now - request < SILENCE_MS) return { kind: 'alive', reason: 'model request younger than 45 min' }
  if (s.slots.some(p => containsShort(p.run, short) || (p.tree !== '' && under(p.tree, tree)))) {
    return { kind: 'alive', reason: 'test slot busy' }
  }
  if (s.procs.some(p => under(p.cwd, tree))) return { kind: 'alive', reason: 'node process in the tree' }
  return {
    kind: 'stuck',
    short,
    tree,
    silentMin: Math.floor((now - last) / 60_000),
    ...(report ? { report: report.file } : {}),
    ...(withRequest ? { requestMin: Math.floor((now - request) / 60_000) } : {}),
  }
}

export function stuckText(type: string, v: Extract<Verdict, { kind: 'stuck' }>): string {
  const since = v.report ? `report ${v.report} unchanged for ${v.silentMin} min` : `no report since the start ${v.silentMin} min ago`
  const request = v.requestMin !== undefined ? `, last model request ${v.requestMin} min ago` : ''
  return `${type} ${v.short} is probably stuck: ${since}${request}, no test run, no node process in ${v.tree.replace(/^.*\//, '')}`
}
