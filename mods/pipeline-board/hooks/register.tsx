// Pipeline board: side panel "Pipeline" for the project. Opens by itself at session start; if the
// owner closes it, it stays closed for this session; /board opens it.
// Layout: context at the top, then NOW (what is running), WAITING (ready to
// merge / holds) and DONE (last batch run, branches already in main, free slots).
// As tables with a header line, "left" as the
// range of earlier runs, plus agents of other live sessions according to their transcript.
// If the transcript of such an agent has not changed for at least 45 min,
// it shows in yellow as "quiet since HH:MM (n min)" instead of "running (according to transcript)". Nothing is stopped.
// Read only: logs, reports, test-slot files, git worktree list, ~/.claude/sessions,
// subagent transcripts, $.agent.list(). Changes nothing. Query every 20 s, only while the panel is open.
// Plus the section "Mac" for the second machine (hooks/mac.ts, hooks/mac-board.tsx): Mac test-slot
// service, remote runs check/*, briefs to the Mac from the local mailbox, Mac branches. Single
// exception to read-only: `git fetch origin mac/result`, at most every 90 s.
// In the look of the mods Flightdeck and plan-progress (rebuilt, no third-party code): head card of the lead with context until handover,
// compactions, cost (the engine's estimate) and subscription limits with time until reset, as far as
// the engine reports them. Each own agent as a card: ticking clock, current tool (event
// tool.call, otherwise subagent transcript), calls, tokens, and for builder/reviewer a phase bar
// (builder: brief → tree → built → test run → report; reviewer: reading → probing → counter-check →
// report), read from branch, reflog, test slot, queue, test processes and the report in the branch
// (hooks/agents.ts). Not determinable → grey bar "unknown". Own state "waiting for
// own test run" (yellow). Finished agents as swimlanes under "Done". The hooks on
// tool.call and turn.start/turn.complete only observe (always next(e), nothing rewritten).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderNode } from 'claude-code'

import type {
  PipelineAgent,
  PipelineAgentState,
  PipelineFinished,
  PipelineLead,
  PipelineTool,
  PipelineForeign,
  PipelineContext,
  PipelineRun,
  PipelineMacNet,
  PipelineMacState,
  PipelineLane,
  PipelineState,
  PipelineBranch,
} from '../types'
import { QUERY, DURATION_QUERY, slice, parse, parseDurations, modelName, remaining, remainingShort, remainingLong, range, statusOf } from './read'
import { AGENTS_QUERY, ownRun, cardState, parseAgents, phaseOf, toolCommand, toolText, assign } from './agents'
import type { Phase } from './agents'
import { CLOCK_WIDTH, agentCard, swimlanes, headCard, clockText, line as partLine } from './cards'
import type { Swimlane, CardData, Tone } from './cards'
import { MAC_QUERY, parseMac } from './mac'
import { macSection } from './mac-board'
import { APP, PROJECT_NAME } from './config'
import { cut, grid, table } from './table'
import type { Color, Column, Cell } from './table'

const PANE = 'pipeline'
const TITLE = 'Pipeline'
const TICK = 20 * 1000
const DURATION_TICK = 30 * 60
const RUNNING = new Set(['running', 'pending', 'waiting'])
/** After this many minutes without a change to its transcript, an agent of another session counts as quiet. */
const QUIET_MIN = 45

// Change the tag when the structure of PipelineState changes: then an old state is discarded.
const state = atom({ plugin: 'pipeline-board', key: 'state' } as const, null as PipelineState | null, {
  shape: 'state-5', // 0.5.2: fastlane
})

// Section "Mac": its own state, so a slow network query does not hold up the rest of the board.
const mac = atom({ plugin: 'pipeline-board', key: 'mac' } as const, null as PipelineMacState | null, {
  shape: 'mac-1',
})
/** GitHub (ls-remote, fetch mac/result) at most this often, measured by attempt, not by success. */
const NET_TICK = 90 * 1000
const EMPTY_NET: PipelineMacNet = { attempt: 0, time: 0, refs: [], error: '', fetch: '', fetchText: '', fetchTime: 0 }

const context = atom({ plugin: 'pipeline-board', key: 'context' } as const, null as PipelineContext | null, {
  shape: 'context-2',
})
// 0.5.0: what each agent loop is doing right now (from tool.call), whether the lead is working, and the
// findings of the agent query (the assignment agent → branch is kept per agent).
const tool = atom({ plugin: 'pipeline-board', key: 'tool' } as const, {} as Record<string, PipelineTool>, {
  shape: 'tool-1',
})
const lead = atom({ plugin: 'pipeline-board', key: 'lead' } as const, { working: false, since: 0 } as PipelineLead, {
  shape: 'lead-1',
})
const agentState = atom({ plugin: 'pipeline-board', key: 'agentState' } as const, null as PipelineAgentState | null, {
  shape: 'agents-1',
})
/** This many finished agents of this session show as swimlanes under "Done". */
const FINISHED_MAX = 6
const ENDED = new Set(['completed', 'failed', 'killed'])
const closed = atom({ plugin: 'pipeline-board', key: 'closed' } as const, false)

/** Handover threshold of the context guard (limit-band). */
const THRESHOLD = 250_000

const twoDigits = (n: number) => String(n).padStart(2, '0')

/** Epoch (s) → HH:MM in local time, with the offset from `date +%z`. */
const clock = (epoch: number, offset: number) => {
  const t = (((epoch + offset) % 86400) + 86400) % 86400
  return `${twoDigits(Math.floor(t / 3600))}:${twoDigits(Math.floor((t % 3600) / 60))}`
}

const duration = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${twoDigits(m % 60)} min`
}

/** Short for table cells: 45m, 1h26m. */
const durationShort = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes))
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${twoDigits(m % 60)}m`
}

const shortTree = (path: string) =>
  path.replace(new RegExp(`\\/${APP}\\/?$`), '').replace(/^.*\//, '').replace(new RegExp(`^${PROJECT_NAME}-`), '')

/** First line of a report, without "RESULT:"/"VERDICT:", up to the first " · ". */
const shortLine = (l: string) =>
  l
    .replace(/\*/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^(RESULT|VERDICT|Verdict)\b[^:]*:\s*/, '')
    .split(' · ')[0]
    ?.trim() ?? ''

/** Display word per status; shorter, so the column stays narrow. */
const statusWord = (w: string) =>
  w === 'no report yet' ? 'not reported' : w === 'verdict unclear' || w === 'result unclear' ? 'unclear' : w

async function agentsFrom($: EngineInterface): Promise<{ agents: PipelineAgent[]; finished: PipelineFinished[] }> {
  const list = await $.agent.list()
  const finished: PipelineFinished[] = list
    .filter(a => ENDED.has(a.status) && a.kind === 'local_agent')
    .sort((a, b) => a.startTime - b.startTime)
    .slice(-FINISHED_MAX)
    .map(a => ({
      id: a.id,
      type: a.type,
      description: a.description,
      status: a.status as PipelineFinished['status'],
      start: a.startTime,
    }))
  const agents = list
    .filter(a => RUNNING.has(a.status))
    .map(a => {
      const firstLine = (a.label ?? '').split('\n')[0]?.trim() ?? ''
      return {
        id: a.id,
        type: a.type,
        description: a.description,
        status: a.status,
        start: a.startTime,
        model: modelName(a.model),
        cwd: a.cwd,
        label: firstLine === a.description ? '' : firstLine,
        context: a.tokenCount ?? 0,
        window: a.contextWindowSize ?? 0,
        output: a.usage ? a.usage.reduce((n, u) => n + (u.output_tokens ?? 0), 0) : -1,
      }
    })
  return { agents, finished }
}

// Module variables only for the tick (a reload resets them and stops the old tick);
// everything that is drawn lives in $.state.
let busy = false
let ticker: { cancel: () => void } | undefined

async function query($: EngineInterface): Promise<void> {
  if (busy) return
  busy = true
  try {
    const old = await read($, state)
    // Own session as $1: its agents come from $.agent.list(), not from the transcript.
    const me = await $.session.id().catch(() => '')
    const out = await $.process.run(['bash', '-c', QUERY, 'board', me], { timeoutMs: 15000 })
    const part = parse(out.stdout ?? '')
    let agents: PipelineAgent[] = []
    let finished: PipelineFinished[] = []
    let error = ''
    try {
      ;({ agents, finished } = await agentsFrom($))
    } catch (err) {
      error = `Agent list not readable: ${String(err)}`
    }
    const own = new Set(agents.map(a => a.id))
    const foreign = part.foreign.filter(a => !own.has(a.id))
    let estimate = old?.estimate ?? {}
    let estimateTime = old?.estimateTime ?? 0
    if (part.time - estimateTime >= DURATION_TICK) {
      try {
        const d = await $.process.run(['bash', '-c', DURATION_QUERY], { timeoutMs: 60000 })
        estimate = parseDurations(d.stdout ?? '')
        estimateTime = part.time
      } catch {
        // Measurement failed: keep the old estimate, try again on the next tick.
      }
    }
    if (out.exitCode !== 0 && error === '') error = `Query ended with ${out.exitCode}: ${(out.stderr ?? '').slice(0, 200)}`
    const next: PipelineState = { ...part, foreign, agents, finished, estimate, estimateTime, error }
    await update($, state, () => next)
    // then the own agents (transcripts, branches), catches its own errors
    await queryAgents($, me, agents, finished)
    // let the rest of the board draw first, then the Mac (catches its own errors)
    await queryMac($)
  } catch (err) {
    const error = `Query failed: ${String(err).slice(0, 200)}`
    // Make it visible the very first time too, instead of showing "Reading …" forever.
    await update($, state, s =>
      s
        ? { ...s, error }
        : { time: 0, offset: 0, run: null, branches: [], slots: [], agents: [], finished: [], foreign: [], estimate: {}, estimateTime: 0, error },
    )
  } finally {
    busy = false
  }
}

const PHASE_TYPES = new Set(['builder', 'reviewer'])

/**
 * Agent query (0.5.0). First, if a builder/reviewer has no assignment yet, its prompt (once
 * per agent); then transcript findings for all own agents and git findings for the assigned ones.
 * Cleanup: assignments and tool entries of agents that are gone are dropped.
 */
async function queryAgents(
  $: EngineInterface,
  me: string,
  agents: readonly PipelineAgent[],
  finished: readonly PipelineFinished[],
): Promise<void> {
  try {
    const old = await read($, agentState).catch(() => null)
    const ids = new Set([...agents.map(a => a.id), ...finished.map(a => a.id)])
    const asg = Object.fromEntries(Object.entries(old?.assignment ?? {}).filter(([id]) => ids.has(id)))
    const run = (input: string) =>
      $.process.run(['bash', '-c', AGENTS_QUERY, 'board-agents', me], { stdin: input, timeoutMs: 20000 })
    const without = agents.filter(a => PHASE_TYPES.has(a.type) && asg[a.id] === undefined)
    if (without.length > 0 && me !== '') {
      const q = parseAgents((await run(without.map(a => `P\t${a.id}\n`).join(''))).stdout ?? '')
      for (const a of without) {
        const p = q.prompts[a.id]
        if (p) asg[a.id] = assign(p.prompt, p.brief, a.type)
      }
    }
    const lines = [
      ...[...agents, ...finished].map(a => `G\t${a.id}\n`),
      ...agents
        .filter(a => PHASE_TYPES.has(a.type))
        .flatMap(a => {
          const z = asg[a.id]
          return z && (z.branch !== '' || z.tree !== '') ? [`H\t${a.id}\t${a.type}\t${z.branch}\t${z.tree}\t${z.report}\n`] : []
        }),
    ]
    const out = await run(lines.join(''))
    const { prompts: _p, ...part } = parseAgents(out.stdout ?? '')
    const error = out.exitCode !== 0 ? `Agent query ended with ${out.exitCode}: ${(out.stderr ?? '').slice(0, 200)}` : ''
    await update($, agentState, () => ({ ...part, assignment: asg, error }))
    await update($, tool, w => Object.fromEntries(Object.entries(w).filter(([id]) => ids.has(id))))
  } catch (err) {
    const error = `Agent query failed: ${String(err).slice(0, 200)}`
    await update($, agentState, s => (s ? { ...s, error } : { assignment: {}, transcript: {}, facts: {}, queue: [], processes: [], compactions: null, error })).catch(
      () => undefined,
    )
  }
}

/**
 * Mac query. Network (ls-remote, on a new state fetch mac/result) only if the last attempt
 * is at least 90 s ago; otherwise the query gets the branches read last on standard
 * input. An error shows in yellow on the board and is only retried on the next network
 * tick.
 */
async function queryMac($: EngineInterface): Promise<void> {
  const old = await read($, mac).catch(() => null)
  const oldNet = old?.net ?? EMPTY_NET
  const now = await $.clock.now().catch(() => Date.now())
  const due = oldNet.attempt === 0 || now - oldNet.attempt >= NET_TICK
  const net: PipelineMacNet = { ...oldNet, attempt: due ? now : oldNet.attempt }
  try {
    const cached = oldNet.refs.map(r => `${r.sha}\t${r.name}\n`).join('')
    const out = await $.process.run(['bash', '-c', MAC_QUERY, 'board-mac', due ? '1' : '0', '', ''], {
      stdin: cached,
      timeoutMs: 70000,
    })
    const { lsRemote, refs, fetch, ...part } = parseMac(out.stdout ?? '')
    if (lsRemote?.ok) {
      net.time = part.time
      net.refs = refs
      net.error = ''
    } else if (lsRemote) {
      net.error = lsRemote.text || 'git ls-remote failed without a message'
    } else if (due) {
      net.error = 'GitHub not queried (query aborted before that)'
    }
    if (fetch) {
      net.fetch = fetch.kind
      net.fetchText = fetch.text
      net.fetchTime = part.time
    }
    const error = out.exitCode !== 0 ? `Mac query ended with ${out.exitCode}: ${(out.stderr ?? '').slice(0, 200)}` : ''
    const next: PipelineMacState = { ...part, net, error }
    await update($, mac, () => next)
  } catch (err) {
    const error = `Mac query failed: ${String(err).slice(0, 200)}`
    if (due) net.error = net.error || 'GitHub not queried (query failed)'
    await update($, mac, s =>
      s
        ? { ...s, net, error }
        : {
            time: 0,
            offset: 0,
            resultSha: '',
            resultTime: 0,
            slot: '',
            message: [],
            runs: [],
            commitTime: {},
            post: [],
            postExists: true,
            named: {},
            net,
            error,
          },
    ).catch(() => undefined)
  }
}

async function isOpen($: EngineInterface): Promise<boolean> {
  const panes = await $.ui.panes()
  return panes.some(p => p.id === PANE && p.isPlaced)
}

async function tick($: EngineInterface): Promise<void> {
  if (await isOpen($)) await query($)
}

function startTicker($: EngineInterface): void {
  if (ticker) return
  ticker = $.clock.every(TICK, () => void tick($).catch(() => undefined))
}

const laneColor = (sp: PipelineLane, runRunning: boolean): Color =>
  sp.state === 'green' ? 'success' : sp.state === 'red' ? 'error' : runRunning ? 'claude' : 'warning'

const laneWord = (sp: PipelineLane, runRunning: boolean) =>
  sp.state === 'running' ? (runRunning ? 'running' : 'no end') : sp.state

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'board',
      description: 'Open the pipeline board: batch run, agents, test slots, builder branches, Mac as tables',
      immediate: true,
    })
    startTicker($)
    const r = await next(e)
    // Open by itself unless the owner closed it in this session. Do not wait:
    // unrequested it is only placed from 110–144 columns and otherwise waits silently.
    if (e.isInteractive && !(await read($, closed))) {
      void $.ui
        .open({ id: PANE, title: TITLE })
        .then(o => (o.isPlaced ? query($) : undefined))
        .catch(() => undefined)
    }
    return r
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE && e.origin.kind === 'person') await update($, closed, () => true).catch(() => undefined)
    return next(e)
  })

  // Context, subscription limits and cost, only what the engine reports (if something is missing, it stays out).
  on('session.measure', async ($, e, next) => {
    const tokens = e.context.tokens ?? null
    const limits = (e.rateLimits ?? []).map(r => {
      const t = r.resetsAt ? Date.parse(r.resetsAt) : NaN
      return { kind: r.kind, percent: r.percentUsed, reset: Number.isFinite(t) ? t : 0 }
    })
    const next2: PipelineContext = { tokens, window: e.context.window, limits, cost: e.cost ? e.cost.usd : null }
    await update($, context, old => ({ ...next2, tokens: next2.tokens ?? old?.tokens ?? null }))
    return next(e)
  })

  // What the agents are doing right now: only observe, always next(e), rewrite nothing. If the hook
  // fails, the call still goes through (.catch passes it on).
  on('tool.call', async ($, e, next) => {
    const id = e.agentId
    if (id === undefined) return next(e)
    const name = String(e.tool)
    const text = toolText(e as unknown as Record<string, unknown>)
    const command = toolCommand(e as unknown as Record<string, unknown>)
    const since = await $.clock.now().catch(() => 0)
    void update($, tool, w => ({ ...w, [id]: { tool: name, text, command, since, open: true, calls: (w[id]?.calls ?? 0) + 1 } })).catch(
      () => undefined,
    )
    try {
      return await next(e)
    } finally {
      void update($, tool, w => {
        const x = w[id]
        return x && x.since === since && x.tool === name ? { ...w, [id]: { ...x, open: false } } : w
      }).catch(() => undefined)
    }
  }).catch(($, e, next) => next(e))

  // Is the lead (main loop) working right now? Subagent turns do not count here.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const since = await $.clock.now().catch(() => 0)
      void update($, lead, () => ({ working: true, since })).catch(() => undefined)
    }
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const since = await $.clock.now().catch(() => 0)
      void update($, lead, () => ({ working: false, since })).catch(() => undefined)
    }
    return next(e)
  })

  on('command.run', { command: 'board' }, async $ => {
    startTicker($)
    await update($, closed, () => false)
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    // Do not wait: the first query with run-time measurement takes a few seconds. Until then the
    // panel shows "Reading …".
    void query($).catch(() => undefined)
    return opened.isPlaced
      ? { text: 'Pipeline board is open (on the right, refreshed every 20 s).', isTextDisplayOnly: true as const }
      : { text: `Pipeline board is waiting for room: ${opened.reason ?? 'unknown'}`, isTextDisplayOnly: true as const }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const parts = $.ui.resolve(e)
    const { Box, Text } = parts
    const s = await read($, state)
    const W = Math.max(20, e.props.bodyColumns)

    if (s === null) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Reading … (refreshed every 20 s)</Text>
        </Box>
      )
    }

    const line = (t: string, dim = false) => (
      <Text dimColor={dim} wrap="truncate-end">
        {t}
      </Text>
    )
    const blank = () => <Text> </Text>
    const tab = (columns: Column[], rows: Cell[][], measure?: Cell[][]) => table(parts, columns, rows, W, measure)

    // Layout: blank line, divider, title
    const section = (t: string, color: Color) => (
      <Box flexDirection="column">
        <Text> </Text>
        <Text dimColor>{'─'.repeat(W)}</Text>
        <Text bold color={color}>
          {t}
        </Text>
      </Box>
    )
    const sub = (t: string) => (
      <Box flexDirection="column">
        <Text> </Text>
        <Text bold wrap="truncate-end">
          {t}
        </Text>
      </Box>
    )

    // Batch run: lanes as a table Lane · State · Progress
    const laneTable = (l: PipelineRun, lanes: PipelineLane[]) => {
      const runRunning = l.state === 'running'
      return tab(
        [
          { head: 'Lane', max: 11 },
          { head: 'State', max: 11 },
          { head: 'Progress', max: 40, min: 8 },
        ],
        lanes.map(sp => {
          const color = laneColor(sp, runRunning)
          const rc = sp.rc !== null && sp.rc !== 0 ? ` · exit code ${sp.rc}` : ''
          const min = sp.minutes !== null ? `${sp.minutes} min` : ''
          const progress: Cell =
            sp.total > 0
              ? sp.state === 'running'
                ? { t: `${sp.done}/${sp.total}`, bar: { value: sp.done, max: sp.total }, color }
                : { t: `${sp.done}/${sp.total}${min ? ` · ${min}` : ''}${rc}` }
              : { t: `${min || '–'}${rc}`, dim: !rc }
          return [{ t: sp.name }, { t: `● ${laneWord(sp, runRunning)}`, color }, progress]
        }),
      )
    }

    const runPart = (l: PipelineRun | null) => {
      if (l === null) return [line('No batch-run log in work/lead/.', true)]
      const runRunning = l.state === 'running'
      const runMin = runRunning && l.startEpoch > 0 ? (s.time - l.startEpoch) / 60 : -1
      const head = runRunning
        ? `running since ${clock(l.startEpoch, s.offset)} (${duration(runMin)})`
        : l.state === 'finished'
          ? `finished, exit code ${l.rc ?? '?'}`
          : 'no longer running (no end in the log, no slot occupied)'
      const headColor: Color = runRunning ? 'claude' : l.rc === 0 ? 'success' : l.state === 'finished' ? 'error' : 'warning'
      const out: RenderNode[] = [
        <Text wrap="truncate-end">
          <Text bold>{l.id || l.log}</Text>
          {l.candidate ? ` · ${l.candidate}` : ''}
        </Text>,
        <Text wrap="truncate-end" color={headColor}>
          {head}
        </Text>,
      ]
      if (runRunning) {
        const sp = range(l.previous)
        const n = remaining(sp, runMin)
        out.push(line(remainingLong(n, sp), n.kind === 'unknown'))
      }
      out.push(line(`Expected skipped ${l.expectedSkipped || '–'} · ${l.files} files, ${l.batches} batches`, true))
      if (runRunning) {
        out.push(laneTable(l, l.lanes))
        if (l.lanes.some(sp => sp.source === 'split' && sp.state === 'running')) {
          out.push(line('Total per batch computed from the split', true))
        }
      } else {
        const green = l.lanes.filter(sp => sp.state === 'green')
        const rest = l.lanes.filter(sp => sp.state !== 'green')
        if (green.length > 0) {
          out.push(
            <Text wrap="truncate-end">
              <Text color="success">{`● green (${green.length})  `}</Text>
              <Text dimColor>{green.map(sp => `${sp.name} ${sp.minutes ?? '?'}m`).join(' · ')}</Text>
            </Text>,
          )
        }
        if (rest.length > 0) out.push(laneTable(l, rest))
      }
      for (const t of l.result) {
        const color = /GREEN/.test(t) ? 'success' : /RED/.test(t) ? 'error' : undefined
        out.push(
          <Text color={color} dimColor={color === undefined} wrap="truncate-end">
            {t}
          </Text>,
        )
      }
      return out
    }

    // Agents: Who · What · Since · Model · Left (Model drops first on a narrow panel, then Since)
    const AGENT_COLUMNS: Column[] = [
      { head: 'Who', max: 10 },
      { head: 'What', max: 16 },
      { head: 'Since', max: 6, drop: 2 },
      { head: 'Model', max: 9, drop: 1 },
      { head: 'Left', max: 8, min: 6 },
    ]
    const agentRow = (type: string, what: string, startMs: number, model: string, status = 'running'): Cell[] => {
      const runMin = startMs > 0 ? (s.time * 1000 - startMs) / 60000 : -1
      const n = remaining(s.estimate[type], runMin)
      const extra = status === 'waiting' ? ' (waiting)' : status === 'pending' ? ' (starting)' : ''
      return [
        { t: type, color: 'claude', bold: true },
        { t: `${what}${extra}` },
        { t: runMin >= 0 ? durationShort(runMin) : '?' },
        { t: model || '–', dim: true },
        { t: remainingShort(n), dim: n.kind === 'unknown', color: n.kind === 'longer' ? 'warning' : undefined },
      ]
    }
    const types = [...new Set([...s.agents.map(a => a.type), ...s.foreign.map(a => a.type)])]
    const remainingFooter = () => {
      const counts = types.map(t => `${t} ${s.estimate[t]?.n ?? 0}`).join(' · ')
      return [
        line('Left = estimate (middle half)', true),
        line(`Runs: ${counts} · below 4 = ?`, true),
      ]
    }
    const foreignGroups = [...new Set(s.foreign.map(a => a.session))].map(id => s.foreign.filter(a => a.session === id))

    // ---- own agents as cards (0.5.0)
    const as = await read($, agentState).catch(() => null)
    const wz = await read($, tool).catch(() => ({}) as Record<string, PipelineTool>)
    const now = await $.clock.now().catch(() => s.time * 1000)
    const ago = (ms: number) => `${duration(ms / 60000)} ago`
    const clockEl = (key: string, since: number, tone: Tone) =>
      // Ticking only where the surface draws the element (vscode and mobile show it empty).
      (e.surface === 'terminal' || e.surface === 'desktop') && 'Client' in parts && since > 0 ? (
        <parts.Client key={key} module="./clock.tsx" width={CLOCK_WIDTH} props={{ since, now, tone, width: CLOCK_WIDTH }} />
      ) : (
        <Text color={tone}>{(since > 0 ? clockText(now - since) : '–').padStart(CLOCK_WIDTH)}</Text>
      )
    const unknown = (type: string): Phase | null =>
      type === 'builder' || type === 'reviewer' ? (phaseOf(type, undefined, undefined, null) as Phase) : null
    const cards = s.agents.map(a => {
      const z = as?.assignment[a.id]
      const f = as?.facts[a.id]
      const run = ownRun(z, f, a.type, s.slots, as?.queue ?? [], as?.processes ?? [])
      const phase = as ? phaseOf(a.type, z, f, run) : unknown(a.type)
      const ev = wz[a.id]
      const pr = as?.transcript[a.id]
      // The event is fresher than the transcript (20 s tick); the transcript covers agents from before the load.
      const tl: CardData['tool'] =
        ev && (!pr || ev.since >= pr.last * 1000 - 5000)
          ? { tool: ev.tool, text: ev.text, command: ev.command ?? '', open: ev.open, ageText: ev.open ? clockText(now - ev.since) : ago(now - ev.since) }
          : pr && pr.tool
            ? { tool: pr.tool, text: pr.text, command: pr.command, open: pr.open, ageText: pr.open ? `since ${clock(pr.last, s.offset)}` : ago(now - pr.last * 1000) }
            : null
      const st = cardState(a.status, phase, run, tl?.open ? tl : null)
      const runMin = a.start > 0 ? (now - a.start) / 60000 : -1
      const n = remaining(s.estimate[a.type], runMin)
      const extra =
        st.kind !== 'waiting'
          ? ''
          : run && run.since > 0
            ? `since ${clock(run.since, s.offset)} (${duration((s.time - run.since) / 60)})`
            : !run && pr && pr.last > 0
              ? `quiet since ${clock(pr.last, s.offset)} (${duration((s.time - pr.last) / 60)})`
              : ''
      const calls = Math.max(pr?.calls ?? -1, ev?.calls ?? -1)
      const d: CardData = {
        type: a.type,
        what: slice(a.description, a.cwd) || a.description,
        tone: a.type === 'reviewer' ? 'merged' : a.type === 'builder' ? 'suggestion' : 'claude',
        state: st,
        clock: clockEl(`clock-${a.id}`, a.start, 'inactive'),
        clockText: a.start > 0 ? clockText(now - a.start) : '–',
        phase,
        noteExtra: extra,
        tool: tl,
        calls: calls >= 0 ? calls : null,
        context: a.context ?? 0,
        window: a.window ?? 0,
        output: a.output ?? -1,
        model: a.model,
        remaining: { t: remainingShort(n), dim: n.kind === 'unknown', tone: n.kind === 'longer' ? 'warning' : undefined },
      }
      return { d, card: agentCard(parts, W, d) }
    })
    const countRunning = cards.filter(k => k.d.state.kind === 'running' || k.d.state.kind === 'starting').length
    const countWaiting = cards.filter(k => k.d.state.kind === 'waiting').length

    // ---- finished agents of this session as swimlanes (Flightdeck)
    const doneLanes: Swimlane[] = (s.finished ?? []).map(a => {
      const end = (as?.transcript[a.id]?.last ?? 0) * 1000
      const ok = a.status === 'completed'
      const what = slice(a.description, '') || a.description
      return {
        symbol: ok ? '✓' : '✗',
        tone: ok ? 'success' : 'error',
        name: `${a.type} ${what}`,
        start: a.start,
        end: end > a.start ? end : a.start,
        duration: end > a.start ? clockText(end - a.start) : '?',
      }
    })
    // Quiet: transcript unchanged for at least QUIET_MIN minutes (modification time of the file, `stat`,
    // against `date +%s` of the same query). Then Who and Left in yellow, "Left" reads "quiet".
    const quietMin = (a: PipelineForeign) => (a.last > 0 && s.time > 0 ? (s.time - a.last) / 60 : -1)
    const isQuiet = (a: PipelineForeign) => quietMin(a) >= QUIET_MIN
    const foreignWhat = (a: PipelineForeign) => slice(a.description, '') || a.description
    const foreignRows = foreignGroups.map(g =>
      g.map(a => {
        const z = agentRow(a.type, foreignWhat(a), a.start, a.model)
        if (!isQuiet(a)) return z
        // Columns: 0 Who · 1 What · 2 Since · 3 Model · 4 Left
        return z.map((c, j): Cell => (j === 0 ? { ...c, color: 'warning' } : j === 4 ? { t: 'quiet', color: 'warning' } : c))
      }),
    )
    const agentMeasure = foreignRows.flat()

    // Fast lane: on/off, slot-k free or busy, waiting entries in queue-k. A busy slot-k
    // also shows in the table "Test slots busy" (comes in via slot-*).
    const fastlaneLine = () => {
      const fl = s.fastlane
      const k = s.slots.find(p => p.slot === 'slot-k' && p.run !== '')
      if (!fl || (!fl.on && !k && fl.waiting === 0)) {
        return fl ? (
          <Text wrap="truncate-end">
            <Text dimColor>Fast lane: off</Text>
          </Text>
        ) : null
      }
      const slotText = k ? `slot-k ${k.run}` : 'slot-k free'
      const waitText = fl.waiting > 0 ? ` · ${fl.waiting} waiting` : ''
      return (
        <Text wrap="truncate-end">
          <Text dimColor>Fast lane: </Text>
          <Text color={fl.on ? 'success' : 'warning'}>{fl.on ? 'on' : 'off'}</Text>
          <Text dimColor>{' · '}</Text>
          <Text color={k ? 'claude' : 'success'}>{slotText}</Text>
          <Text dimColor>{waitText}</Text>
        </Text>
      )
    }

    // Test slots: Slot · Run · Since · Tree
    const busySlots = s.slots.filter(p => p.run !== '')
    const freeSlots = s.slots.filter(p => p.run === '')
    const slotTable = () =>
      tab(
        [
          { head: 'Slot', max: 8 },
          { head: 'Run', max: 16 },
          { head: 'Since', max: 6, drop: 1 },
          { head: 'Tree', max: 24, min: 6, drop: 2 },
        ],
        busySlots.map(p => [
          { t: p.slot },
          { t: p.run, color: p.alive ? 'claude' : 'warning', bold: p.alive },
          { t: p.start > 0 ? durationShort((s.time - p.start) / 60) : '?' },
          { t: shortTree(p.tree), dim: true },
        ]),
      )

    // Branches: State · Branch · builder · reviewer (builder drops first on a narrow panel)
    const BRANCH_COLUMNS: Column[] = [
      { head: 'State', max: 14 },
      { head: 'Branch', max: 14 },
      { head: 'builder', max: 12, drop: 1 },
      { head: 'reviewer', max: 26, min: 14 },
    ]
    const branchRow = (z: PipelineBranch): Cell[] => {
      const st = statusOf(z)
      return [
        { t: `● ${statusWord(st.word)}`, color: st.color || undefined, dim: st.color === '', bold: true },
        { t: z.branch.replace(/^builder\//, '') },
        { t: z.builder ? shortLine(z.builder.line) : '–', dim: st.source !== 'builder' },
        { t: z.reviewer ? shortLine(z.reviewer.line) : '–', dim: st.source !== 'reviewer' },
      ]
    }
    // All open branches size the columns together (in progress, ready, holds line up).
    const branchTable = (bs: PipelineBranch[]) => tab(BRANCH_COLUMNS, bs.map(branchRow), openBranches.map(branchRow))

    // Done only with a report: a branch without a report counts as just started.
    const finishedBranch = (z: PipelineBranch) => z.inMain && (z.builder !== null || z.reviewer !== null)
    const openBranches = s.branches.filter(z => !finishedBranch(z))
    const word = (z: PipelineBranch) => statusOf(z).word
    const inProgress = openBranches.filter(z => word(z) !== 'approved' && word(z) !== 'holds')
    const ready = openBranches.filter(z => word(z) === 'approved')
    const holds = openBranches.filter(z => word(z) === 'holds')
    const inMain = s.branches.filter(finishedBranch)
    const runNow = s.run !== null && s.run.state === 'running'
    const agentsThere = s.agents.length + s.foreign.length > 0
    const macPart = macSection(parts, await read($, mac), W)
    const nothingNow = !runNow && !agentsThere && busySlots.length === 0 && inProgress.length === 0 && !macPart.active

    // Head (Flightdeck "main"): context until the handover threshold of the context guard, compactions,
    // cost and subscription limits, only as far as reported.
    const kx = await read($, context).catch(() => null)
    const lt = await read($, lead).catch(() => null)
    const head = headCard(parts, W, {
      working: lt && lt.since > 0 ? lt.working : null,
      context: kx && kx.tokens !== null ? { tokens: kx.tokens, threshold: THRESHOLD, window: kx.window } : null,
      compactions: as?.compactions ?? null,
      cost: kx?.cost ?? null,
      limits: (kx?.limits ?? []).map(g => ({ kind: g.kind, percent: g.percent, untilMs: g.reset > 0 ? g.reset - now : null })),
    })
    const title = partLine(parts, [
      { t: 'PIPELINE', bold: true },
      { t: ' · ', dim: true },
      { t: `${countRunning} RUNNING`, color: 'claude', bold: true },
      { t: ' · ', dim: true },
      { t: `${countWaiting} WAITING`, color: countWaiting > 0 ? 'warning' : 'inactive', bold: true },
    ])
    const legend = partLine(parts, [
      { t: '■', color: 'claude' },
      { t: ' running  ' },
      { t: '■', color: 'warning' },
      { t: ' waiting  ' },
      { t: '■', color: 'success' },
      { t: ' done  ' },
      { t: '■', color: 'error' },
      { t: ' error  ' },
      { t: '■', color: 'inactive' },
      { t: ' unknown' },
    ])

    return (
      <Box flexDirection="column" width={W}>
        <Text dimColor wrap="truncate-end">
          {s.time > 0 ? `As of ${clock(s.time, s.offset)} · refreshed every 20 s while open` : 'No state read yet'}
        </Text>
        {s.error ? <Text color="warning">{s.error}</Text> : null}
        {as?.error ? <Text color="warning">{as.error}</Text> : null}
        {title}
        {legend}
        {head}

        {section('▶ NOW', 'claude')}
        {nothingNow ? line('nothing running', true) : null}
        {runNow ? sub('BATCH RUN') : null}
        {runNow ? runPart(s.run) : null}
        {s.agents.length > 0 ? sub(`AGENTS · this session (${s.agents.length})`) : null}
        {cards.map(k => k.card)}
        {foreignGroups.map((g, i) => {
          const quiet = g.filter(isQuiet)
          return (
            <Box flexDirection="column">
              {sub(`AGENTS · other session ${g[0]?.sessionName ?? ''} (${g.length})`)}
              {quiet.length < g.length
                ? line(`State: running (according to transcript)${quiet.length > 0 ? ', yellow = quiet' : ''}`, true)
                : null}
              {tab(AGENT_COLUMNS, foreignRows[i] ?? [], agentMeasure)}
              {quiet.map(a => (
                <Text color="warning" wrap="truncate-end">
                  {`● quiet since ${clock(a.last, s.offset)} (${duration(quietMin(a))}) · ${a.type} ${foreignWhat(a)}`}
                </Text>
              ))}
            </Box>
          )
        })}
        {agentsThere ? remainingFooter() : null}
        {busySlots.length > 0 ? sub(`TEST SLOTS BUSY (${busySlots.length})`) : null}
        {busySlots.length > 0 ? slotTable() : null}
        {busySlots.some(p => !p.alive) ? line('yellow = process ended, entry still there', true) : null}
        {fastlaneLine()}
        {inProgress.length > 0 ? sub(`BRANCHES IN PROGRESS OR BEFORE REVIEW (${inProgress.length})`) : null}
        {inProgress.length > 0 ? branchTable(inProgress) : null}
        {macPart.now}

        {section(`◆ WAITING (${ready.length + holds.length})`, 'warning')}
        {ready.length + holds.length === 0 ? line('nothing', true) : null}
        {ready.length > 0 ? sub(`READY TO MERGE (${ready.length})`) : null}
        {ready.length > 0 ? branchTable(ready) : null}
        {holds.length > 0 ? sub(`HOLDS, NEEDS A FOLLOW-UP (${holds.length})`) : null}
        {holds.length > 0 ? branchTable(holds) : null}

        {section('✓ DONE', 'success')}
        {!runNow ? sub('LAST BATCH RUN') : null}
        {!runNow ? runPart(s.run) : null}
        {doneLanes.length > 0 ? sub(`AGENTS · finished, this session (${doneLanes.length})`) : null}
        {swimlanes(parts, W, doneLanes, now)}
        {inMain.length > 0 ? sub(`ALREADY IN MAIN (${inMain.length})`) : null}
        {inMain.length > 0 ? grid(parts, inMain.map(z => z.branch.replace(/^builder\//, '')), W) : null}
        {freeSlots.length > 0 ? blank() : null}
        {freeSlots.length > 0 ? (
          <Text wrap="truncate-end">
            <Text dimColor>Test slots free: </Text>
            <Text color="success">{cut(freeSlots.map(p => p.slot).join(', '), W)}</Text>
          </Text>
        ) : null}
        {s.slots.length === 0 ? line('no test slots found', true) : null}
        {macPart.done}
      </Box>
    )
  })
}
