// Pipeline board 0.5.0: progress of the session's own agents (builder, reviewer). Read only.
//
// Second shell query on the same tick as the first (every 20 s, only while the panel is open). Input
// on standard input, one line per request:
//   P  id                      read the prompt (first user line of the transcript) and the brief file
//                              it names from the main directory; only once per agent (assignment is kept)
//   G  id                      transcript: last change, tool calls, last call
//   H  id type branch tree report   git findings for the branch
// Output, fields separated by tab:
//   K  n                       compactions of the main session (compact_boundary in its own transcript)
//   Q  id prompt brief         (line breaks turned into spaces)
//   G  id last calls tool open text
//   H  id branch tree branchExists treeExists start commits report reportLine changed
//   L  run tree alive          entry of the test-slot queue
//   C  cwd                     running test process (vitest, test-slot, playwright)
//
// Git read only: rev-parse, reflog, rev-list, diff --name-only between commits, show, and status
// with --no-optional-locks (takes no index.lock, so it never disturbs a builder while committing).
// The script contains no dollar-curly-brace anywhere: String.raw would read it as a placeholder.
// Call: bash -c AGENTS_QUERY board-agents <own session id>

import type {
  PipelineAgentState,
  PipelineAssignment,
  PipelineFacts,
  PipelineQueueEntry,
  PipelineSlot,
  PipelineTranscript,
} from '../types'
import { PROJECT_NAME, PROJECT_REL, TEST_SLOT_REL } from './config'

export const AGENTS_QUERY = String.raw`
# board: agents
H="$HOME/${PROJECT_REL}"
O="$HOME/${TEST_SLOT_REL}"
P=""
for d in "$HOME"/.claude/projects/*/"$1"; do [ -d "$d" ] && P="$d"; done
if [ -n "$P" ] && [ -f "$P.jsonl" ]; then
  n=$(grep -F '"subtype":"compact_boundary"' "$P.jsonl" | jq -c 'select(.type=="system" and .subtype=="compact_boundary")' 2>/dev/null | wc -l)
  printf 'K\t%s\n' "$n"
fi
WT=""
while IFS=$'\t' read -r kind id type branch tree report; do
  j="$P/subagents/agent-$id.jsonl"
  case "$kind" in
  P)
    [ -n "$P" ] && [ -f "$j" ] || continue
    pr=$(jq -n -r 'first(inputs | select(.type=="user" and (.message.content|type)=="string") | .message.content)' "$j" 2>/dev/null | head -c 6000 | tr '\t\n\r' '   ')
    a=$(printf '%s' "$pr" | grep -oE 'work/lead/[A-Za-z0-9._-]*-brief-[A-Za-z0-9._-]*\.md' | head -1)
    at=""
    [ -n "$a" ] && [ -f "$H/$a" ] && at=$(head -c 6000 "$H/$a" | tr '\t\n\r' '   ')
    printf 'Q\t%s\t%s\t%s\n' "$id" "$pr" "$at"
    ;;
  G)
    [ -n "$P" ] && [ -f "$j" ] || continue
    n=$(grep -c '"type":"tool_use"' "$j")
    z=$(grep '"type":"tool_use"' "$j" | tail -1 | jq -r '.message.content[]? | select(.type=="tool_use") | [.id, .name, ((.input.command // "") | tostring | .[0:200] | gsub("[\t\n\r]"; " ")), ((.input.description // .input.command // .input.file_path // .input.pattern // .input.url // .input.prompt // "") | tostring | .[0:200] | gsub("[\t\n\r]"; " "))] | @tsv' 2>/dev/null | tail -1)
    tid=$(printf '%s' "$z" | cut -f1); tl=$(printf '%s' "$z" | cut -f2); cm=$(printf '%s' "$z" | cut -f3); tx=$(printf '%s' "$z" | cut -f4)
    open=0
    [ -n "$tid" ] && ! grep -qF "\"tool_use_id\":\"$tid\"" "$j" && open=1
    printf 'G\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$(stat -c %Y "$j")" "$n" "$tl" "$open" "$cm" "$tx"
    ;;
  H)
    [ -n "$WT" ] || WT=$(git -C "$H" worktree list --porcelain 2>/dev/null)
    case "$tree" in "~/"*) tree="$HOME/$(printf '%s' "$tree" | cut -c3-)" ;; esac
    if [ -z "$tree" ] && [ -n "$branch" ]; then
      tree=$(printf '%s\n' "$WT" | awk -v b="refs/heads/$branch" '$1=="worktree"{w=$2} $1=="branch" && $2==b {print w; exit}')
    fi
    bex=0; tex=0; start=""; commits=-1; line=""; changed=-1
    [ -n "$branch" ] && git -C "$H" rev-parse -q --verify "refs/heads/$branch" >/dev/null 2>&1 && bex=1
    [ -n "$tree" ] && [ -d "$tree" ] && tex=1
    if [ "$bex" = 1 ]; then
      start=$(git -C "$H" reflog show --format=%H "refs/heads/$branch" 2>/dev/null | tail -1)
      [ -n "$start" ] && commits=$(git -C "$H" rev-list --count "$start..refs/heads/$branch" 2>/dev/null || echo -1)
      if [ -z "$report" ] && [ -n "$start" ]; then
        report=$(git -C "$H" diff --name-only "$start" "refs/heads/$branch" -- "work/$type/" 2>/dev/null | grep -E '^work/(builder|reviewer)/[0-9]{4}-[0-9]{2}-[0-9]{2}-[^/]*\.md$' | head -1)
      fi
      [ -n "$report" ] && line=$(git -C "$H" show "refs/heads/$branch:$report" 2>/dev/null | head -1 | tr -d '\t\r' | cut -c1-300)
    fi
    if [ "$type" = reviewer ] && [ "$tex" = 1 ]; then
      changed=$(git --no-optional-locks -C "$tree" status --porcelain 2>/dev/null | awk '{print $NF}' | grep -v -E '^work/|\.test\.|/tests?/|__tests__|/probes' | wc -l)
    fi
    printf 'H\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$branch" "$tree" "$bex" "$tex" "$start" "$commits" "$report" "$line" "$changed"
    ;;
  esac
done

for f in "$O"/queue/* "$O"/queue-k/*; do
  [ -f "$f" ] || continue
  run=$(sed -n 's/^run=//p' "$f" | head -1); tree=$(sed -n 's/^tree=//p' "$f" | head -1); pid=$(sed -n 's/^pid=//p' "$f" | head -1)
  alive=0; [ -n "$pid" ] && [ -d "/proc/$pid" ] && alive=1
  printf 'L\t%s\t%s\t%s\n' "$run" "$tree" "$alive"
done
# Brackets in the pattern: that way it does not match its own command line (grep and this script).
grep -l -a -E 'vites[t]|test-slo[t]|playwrigh[t]' /proc/[0-9]*/cmdline 2>/dev/null | while read -r c; do
  # Shells of the Bash tool (…shell-snapshots…) often name vitest only in the command; real runs have children of their own.
  grep -q -a 'shell-snapshots' "$c" 2>/dev/null && continue
  d=$(readlink "$(dirname "$c")/cwd" 2>/dev/null)
  [ -n "$d" ] && printf 'C\t%s\n' "$d"
done | sort -u
exit 0
`

const num = (s: string | undefined, otherwise = 0): number => {
  const n = Number(s)
  return s !== undefined && s !== '' && Number.isFinite(n) ? n : otherwise
}

/** Parses the output of AGENTS_QUERY; assignments come from `Q` via `assign`. */
export const parseAgents = (
  out: string,
): Omit<PipelineAgentState, 'assignment' | 'error'> & { prompts: Record<string, { prompt: string; brief: string }> } => {
  const transcript: Record<string, PipelineTranscript> = {}
  const facts: Record<string, PipelineFacts> = {}
  const queue: PipelineQueueEntry[] = []
  const processes: { cwd: string }[] = []
  const prompts: Record<string, { prompt: string; brief: string }> = {}
  let compactions: number | null = null
  for (const line of out.split('\n')) {
    const f = line.split('\t')
    const kind = f[0]
    if (kind === 'K') compactions = num(f[1])
    else if (kind === 'Q' && f.length >= 3) prompts[f[1] ?? ''] = { prompt: f[2] ?? '', brief: f[3] ?? '' }
    else if (kind === 'G' && f.length >= 7) {
      transcript[f[1] ?? ''] = {
        last: num(f[2]),
        calls: num(f[3]),
        tool: f[4] ?? '',
        open: f[5] === '1',
        command: (f[6] ?? '').trim(),
        text: f.slice(7).join(' ').trim(),
      }
    } else if (kind === 'H' && f.length >= 11) {
      facts[f[1] ?? ''] = {
        branch: f[2] ?? '',
        tree: f[3] ?? '',
        branchExists: f[4] === '1',
        treeExists: f[5] === '1',
        start: f[6] ?? '',
        commits: num(f[7], -1),
        report: f[8] ?? '',
        reportLine: f[9] ?? '',
        changed: num(f[10], -1),
      }
    } else if (kind === 'L' && f.length >= 4) queue.push({ run: f[1] ?? '', tree: f[2] ?? '', alive: f[3] === '1' })
    else if (kind === 'C' && (f[1] ?? '') !== '') processes.push({ cwd: f[1] ?? '' })
  }
  return { transcript, facts, queue, processes, compactions, prompts }
}

// ---------------------------------------------------------------- assignment from the brief text

const NAME = '[A-Za-z0-9._-]+'
const BRANCH_FREE = new RegExp(`(?<![\\w/.-])((?:builder|reviewer)/${NAME})`, 'g')
const REPORT = /work\/(builder|reviewer)\/(\d{4}-\d{2}-\d{2})-([A-Za-z0-9._-]+?)\.md/
const BRIEF = /work\/lead\/[A-Za-z0-9._-]*-brief-[A-Za-z0-9._-]*\.md/
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Parent directory of the project relative to $HOME (with PROJECT_REL = 'code/project' that is 'code/').
const PARENT_REL = PROJECT_REL.includes('/') ? PROJECT_REL.replace(/[^/]*$/, '') : ''
// Worktree <parent>/<project>-wt-<short>, written with ~ or with the absolute home directory.
const TREE = new RegExp(`(?:~|\\/(?:home|Users)\\/[^/\\s\`]+)\\/${esc(PARENT_REL)}(${esc(PROJECT_NAME)}-wt-[A-Za-z0-9._-]+)`)
const RUN_ID = /test-slot\.sh\s+`?([A-Za-z0-9._-]+)/

const withoutMd = (z: string) => z.replace(/\.md$/, '').replace(/[.,;:]+$/, '')

/**
 * Branch, tree, report and test-run id from prompt and brief file. The report is the anchor:
 * `work/builder/YYYY-MM-DD-<short>.md` gives kind and short name. A branch counts if it is named
 * explicitly (`-b <branch>`, "branch `<branch>`") or matches the short name of the report, otherwise
 * only if the text names exactly one branch. Several without an anchor = '' (never guess).
 */
export const assign = (prompt: string, brief: string, type: string): PipelineAssignment => {
  const texts = [prompt, brief]
  const find = (r: RegExp): string => {
    for (const t of texts) {
      const m = r.exec(t)
      if (m) return m[1] ?? m[0]
    }
    return ''
  }
  const reportM = (() => {
    for (const t of texts) {
      const m = REPORT.exec(t)
      if (m && (type !== 'builder' && type !== 'reviewer' ? true : m[1] === type)) return m
    }
    return null
  })()
  const report = reportM?.[0] ?? ''
  const short = reportM?.[3] ?? ''
  // "~/code/…" stays as it is; the query inserts $HOME and reports the resolved path back.
  const treeM = (() => {
    for (const t of texts) {
      const m = TREE.exec(t)
      if (m) return m
    }
    return null
  })()
  const tree = treeM ? treeM[0].replace(/[.,;:]+$/, '') : ''

  let branch = ''
  for (const t of texts) {
    const explicit = new RegExp(`(?:-b\\s+|branch\\s+\\**\`?)((?:builder|reviewer)/${NAME})`).exec(t)
    if (explicit?.[1]) {
      branch = withoutMd(explicit[1])
      break
    }
  }
  if (branch === '') {
    const all = [...new Set(texts.flatMap(t => [...t.matchAll(BRANCH_FREE)].map(m => withoutMd(m[1] ?? ''))))].filter(
      z => z !== '' && !/^\w+\/\d{4}-\d{2}-\d{2}/.test(z),
    )
    const matching = short ? all.filter(z => z === `${type}/${short}`) : []
    if (matching.length === 1) branch = matching[0] ?? ''
    else if (all.length === 1) branch = all[0] ?? ''
  }
  return { brief: find(BRIEF), branch, tree, report, runId: find(RUN_ID) }
}

// ---------------------------------------------------------------- phases

export const BUILDER_PHASES = ['brief', 'tree', 'built', 'test run', 'report'] as const
export const REVIEWER_PHASES = ['reading', 'probing', 'counter-check', 'report'] as const

/** An agent's own test run: occupied test slot, place in the queue or running test process. */
export type OwnRun = { kind: 'slot' | 'queue' | 'process'; name: string; since: number } | null

export type Phase = {
  phases: readonly string[]
  /** 0 = unknown; otherwise 1 … phases.length (phase reached last) */
  reached: number
  /** what the phase is read from (short, for the card) */
  evidence: string
}

const under = (path: string, tree: string) => tree !== '' && (path === tree || path.startsWith(`${tree}/`))
const shortName = (branch: string) => branch.replace(/^(builder|reviewer)\//, '')

/** Test slot, queue entry or test process that belongs to this agent's tree or run id. */
export const ownRun = (
  z: PipelineAssignment | undefined,
  facts: PipelineFacts | undefined,
  type: string,
  slots: readonly PipelineSlot[],
  queue: readonly PipelineQueueEntry[],
  processes: readonly { cwd: string }[],
): OwnRun => {
  if (!z) return null
  const tree = facts?.tree || z.tree
  const branch = facts?.branch || z.branch
  const ids = new Set([z.runId, branch ? `${type}-${shortName(branch)}` : ''].filter(k => k !== ''))
  const mine = (run: string, t: string) => ids.has(run) || under(t, tree)
  const slot = slots.find(p => p.run !== '' && p.alive && mine(p.run, p.tree))
  if (slot) return { kind: 'slot', name: slot.slot, since: slot.start }
  const waiting = queue.find(s => s.alive && mine(s.run, s.tree))
  if (waiting) return { kind: 'queue', name: waiting.run, since: 0 }
  const proc = processes.find(p => under(p.cwd, tree))
  if (proc) return { kind: 'process', name: 'test process in tree', since: 0 }
  return null
}

const isResult = (line: string) => /^\**\s*RESULT\b[^:]*:/.test(line.trim())
const isVerdict = (line: string) => /^\**\s*VERDICT\b[^:]*:/i.test(line.trim())

/**
 * Phase of a builder: brief → tree (branch and tree exist) → built (commits on top of the point where
 * the branch was created) → test run (own slot, queue entry or test process right now) → report
 * (report file in the branch, first line RESULT:). Only from what can be seen now; without an
 * assignment or without git findings: unknown.
 */
export const phaseBuilder = (z: PipelineAssignment | undefined, f: PipelineFacts | undefined, run: OwnRun): Phase => {
  const phases = BUILDER_PHASES
  if (!z || (z.branch === '' && z.tree === '') || !f) return { phases, reached: 0, evidence: !z || (z.branch === '' && z.tree === '') ? 'no assignment' : 'no findings yet' }
  if (f.branchExists && isResult(f.reportLine)) return { phases, reached: 5, evidence: f.report.replace(/^.*\//, '') }
  if (run) return { phases, reached: 4, evidence: run.kind === 'queue' ? 'in the queue' : run.name }
  if (f.branchExists && f.commits > 0) return { phases, reached: 3, evidence: `${f.commits} commit${f.commits === 1 ? '' : 's'}` }
  if (f.branchExists && f.commits < 0) return { phases, reached: 0, evidence: 'branch without reflog' }
  if (f.branchExists && f.treeExists) return { phases, reached: 2, evidence: 'tree created' }
  return { phases, reached: 1, evidence: 'tree not there yet' }
}

/**
 * Phase of a reviewer: reading → probing (own test run) → counter-check (code in its own tree changed,
 * outside work/ and test cases: a safeguard has been removed) → report (first line VERDICT:).
 */
export const phaseReviewer = (z: PipelineAssignment | undefined, f: PipelineFacts | undefined, run: OwnRun): Phase => {
  const phases = REVIEWER_PHASES
  if (!z || (z.branch === '' && z.tree === '') || !f) return { phases, reached: 0, evidence: !z || (z.branch === '' && z.tree === '') ? 'no assignment' : 'no findings yet' }
  if (f.branchExists && isVerdict(f.reportLine)) return { phases, reached: 4, evidence: f.report.replace(/^.*\//, '') }
  if (f.changed > 0) return { phases, reached: 3, evidence: `${f.changed} file${f.changed === 1 ? '' : 's'} altered` }
  if (run) return { phases, reached: 2, evidence: run.kind === 'queue' ? 'in the queue' : run.name }
  return { phases, reached: 1, evidence: 'no test run' }
}

export const phaseOf = (type: string, z: PipelineAssignment | undefined, f: PipelineFacts | undefined, run: OwnRun): Phase | null =>
  type === 'builder' ? phaseBuilder(z, f, run) : type === 'reviewer' ? phaseReviewer(z, f, run) : null

/** Percent for the bar: phases reached divided by all; null = unknown. */
export const percent = (p: Phase): number | null => (p.reached === 0 ? null : Math.round((p.reached / p.phases.length) * 100))

// ---------------------------------------------------------------- state of a card

export type CardState = {
  kind: 'running' | 'waiting' | 'done' | 'starting' | 'error'
  /** word next to the symbol in the title line */
  word: string
  /** yellow line in the card; '' = none */
  note: string
}

/** A call that only waits for something else (Monitor, TaskOutput, Bash with sleep/until/tail -f). */
export const justWaiting = (tool: string, text: string): boolean =>
  tool === 'Monitor' || tool === 'TaskOutput' || (tool === 'Bash' && /\b(sleep|until)\b|\btail\s+-f\b/.test(text))

/**
 * State of the card. `waiting` means, according to the engine: waiting for its own background work.
 * If a test run (slot, queue, process) belongs to the agent, the card says "waiting for own test run";
 * likewise if it is running but its open call only waits for that test run. If it waits and no
 * test run of its own can be seen, the card says so (the "hangs silently" case).
 */
export const cardState = (
  status: string,
  phase: Phase | null,
  run: OwnRun,
  openTool: { tool: string; text: string; command?: string } | null,
): CardState => {
  const runText = (l: NonNullable<OwnRun>) =>
    l.kind === 'slot' ? `waiting for own test run (${l.name})` : l.kind === 'queue' ? 'waiting for own test run (in the queue)' : 'waiting for own test run (test process in tree)'
  if (status === 'pending') return { kind: 'starting', word: 'starting', note: '' }
  if (status === 'failed' || status === 'killed') return { kind: 'error', word: status === 'killed' ? 'aborted' : 'error', note: '' }
  if (status === 'waiting') {
    if (run) return { kind: 'waiting', word: 'waiting', note: runText(run) }
    if (phase && phase.reached > 0) return { kind: 'waiting', word: 'waiting', note: 'waiting for background · no own test run' }
    return { kind: 'waiting', word: 'waiting', note: 'waiting for own background work' }
  }
  if (run && openTool && justWaiting(openTool.tool, openTool.command || openTool.text)) {
    return { kind: 'waiting', word: 'waiting', note: runText(run) }
  }
  if (phase && phase.reached === phase.phases.length) return { kind: 'done', word: 'report in', note: '' }
  return { kind: 'running', word: 'running', note: '' }
}

// ---------------------------------------------------------------- tool

/**
 * Display text of a tool call: first the description (for Bash the sentence saying what the command
 * does), otherwise command, file, pattern.
 */
export const toolText = (input: Record<string, unknown>): string => {
  for (const k of ['description', 'command', 'file_path', 'pattern', 'url', 'query', 'prompt']) {
    const v = input[k]
    if (typeof v === 'string' && v.trim() !== '') {
      const t = v.replace(/\s+/g, ' ').trim()
      return k === 'file_path' ? t.replace(new RegExp(`^.*?\\/${esc(PARENT_REL)}`), '') : t.slice(0, 200)
    }
  }
  return ''
}

/** Raw command of a Bash call (shortened), only for detecting "just waiting"; otherwise ''. */
export const toolCommand = (input: Record<string, unknown>): string => {
  const v = input.command
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}
