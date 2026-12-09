import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'

import { share, result, slice, parse, parseDurations, modelName, remaining, remainingShort, remainingLong, quantile, range, verdict, statusOf } from '../hooks/read'
import { widths } from '../hooks/table'
import { macOut } from './mac-fake'

// Lines as from a manual run of the query, shortened.
// Plus another live session with an open reviewer (N/A lines as from ~/.claude/sessions).
const T = '\t'
const NOW = 1763809030
const QUERY_OUT = [
  ['Z', String(NOW), '+0100'],
  ['W', 'slot-1', 'lead-k7', '/srv/user/code/wt-lead-k8/app', '1763808042', '1'],
  ['W', 'slot-2', 'builder-v12b', '/srv/user/code/project-wt-v12b/app', '1763806112', '0'],
  ['S', '2025-11-22-k7-batch.log', 'lead-k7', '11:40:42', '/srv/user/code/wt-lead-k8', 'candidate/7', '746', '29', '3', '2/93', ''],
  ['P', 'prelane', '0', '130', '0', '', 'Lane prelane green after 2 min'],
  ['P', 's1', '', '', '8', '', ''],
  ['P', 's2', '', '', '7', '', ''],
  ['P', 's3', '', '', '9', '', ''],
  ['P', 'vp', '', '', '0', '', ''],
  ['P', 'sldb', '0', '28', '0', '', ''],
  ['F', '73'], ['F', '74'], ['F', '62'], ['F', '63'], ['F', '56'],
  ['Y', 'builder/a2-02', '/srv/user/code/project-wt-a2-02'],
  ['B', 'builder/a2-02', '/srv/user/code/project-wt-a2-02', 'builder', '2025-11-19-a2-02.md', '1763597917', 'RESULT: DONE · commit abc1234'],
  ['B', 'builder/a2-02', '/srv/user/code/project-wt-a2-02', 'reviewer', '2025-11-19-a2-02.md', '1763545820', 'VERDICT: APPROVE WITH CONDITIONS · commit def5678 · holds candidate: yes'],
  ['Y', 'builder/v12b', '/srv/user/code/project-wt-v12b'],
  ['B', 'builder/v12b', '/srv/user/code/project-wt-v12b', 'builder', '2025-11-22-v12b.md', '1763804763', 'RESULT: PARTIAL · commit 0a1b2c3 · run open'],
  ['Y', 'builder/v14-15', '/srv/user/code/project-wt-v14-15'],
  ['B', 'builder/v14-15', '/srv/user/code/project-wt-v14-15', 'builder', '2025-11-22-v14-15.md', '1763808001', 'RESULT: DONE · commit abc1234'],
  ['B', 'builder/v14-15', '/srv/user/code/project-wt-v14-15', 'reviewer', '2025-11-22-v14-15.md', '1763802420', 'VERDICT: APPROVE WITH CONDITIONS · commit def5678 · holds candidate: no'],
  ['Y', 'builder/v11-check-deadline', '/srv/user/code/project-wt-v11'],
  ['Y', 'builder/v16-17', '/srv/user/code/project-wt-v16-17'],
  ['M', 'builder/v16-17'],
  ['B', 'builder/v16-17', '/srv/user/code/project-wt-v16-17', 'reviewer', '2025-11-22-v16-17.md', '1763800400', 'VERDICT: APPROVE WITH CONDITIONS · holds candidate: no'],
  ['N', 'session-b', 'project-app-0c', '/srv/user/code/project'],
  ['A', 'session-b', 'af00', 'reviewer', 'reviewer V-16 + V-17', 'opus', new Date((NOW - 12 * 60) * 1000).toISOString(), String(NOW - 30)],
]
  .map(z => z.join(T))
  .join('\n')

// Five earlier builder runs: 20, 40, 80, 100, 140 min → middle half 40–100 min.
const run = (file: string, type: string, minutes: number) => [
  'D',
  file,
  type,
  '2025-11-22T08:00:00.000Z',
  new Date(Date.parse('2025-11-22T08:00:00.000Z') + minutes * 60000).toISOString(),
]
const DURATION_OUT = [
  run('agent-a.jsonl', 'builder', 20),
  run('agent-b.jsonl', 'builder', 40),
  run('agent-c.jsonl', 'builder', 80),
  run('agent-c.jsonl', 'builder', 999), // duplicate: does not count
  run('agent-d.jsonl', 'builder', 100),
  run('agent-e.jsonl', 'builder', 140),
  run('agent-f.jsonl', 'reviewer', 20),
]
  .map(z => z.join(T))
  .join('\n')

const AGENT = {
  id: 'a1',
  description: 'builder V-12b subpages',
  type: 'builder',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'builder V-12b subpages',
  startTime: (NOW - 45 * 60) * 1000,
  cwd: '/srv/user/code/project-wt-v12b',
  model: 'claude-opus-5-5',
  tokenCount: 0,
  tokenSamples: [],
} as unknown as AgentInfo

const FINISHER = { ...AGENT, id: 'a2', status: 'completed', description: 'reviewer V-07' } as unknown as AgentInfo

const pane = (bodyColumns: number) =>
  ({
    plugin: 'pipeline-board',
    component: 'Pane',
    requestId: 'pipeline',
    props: {
      title: 'Pipeline',
      isFocused: false,
      bodyColumns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 120 },
      view: {},
    },
  }) as const

// mac: output of the Mac query (0.4.0); it does not count towards `queries` (own test cases in mac.test.tsx)
// agents: output of the agent query (0.5.0) per input; does not count towards `queries` either
type World = {
  open: boolean
  queries: number
  broken?: boolean
  opened?: number
  argv?: readonly string[]
  out?: string
  mac?: string
  agents?: (stdin: string) => string
  agentInputs?: string[]
  list?: AgentInfo[]
}

// Agent query for a1 (builder V-12b): prompt like a real one, three commits in the branch.
export const AGENTS_OUT = (stdin: string): string =>
  stdin.includes('P\t')
    ? [
        'Q',
        'a1',
        'Brief 7. Read and carry out: `/srv/user/code/project/work/lead/2025-11-22-brief-7-v12b.md`. Create the tree `~/code/project-wt-v12b` with branch `builder/v12b` from `abc1234` yourself. Result: report `work/builder/2025-11-22-v12b.md` committed in the branch.',
        '',
      ].join(T)
    : [
        ['K', '2'],
        ['G', 'a1', String(NOW - 60), '37', 'Bash', '0', 'pnpm vitest run tests/subpages.test.ts', 'Run subpage test cases'],
        ['H', 'a1', 'builder/v12b', '/srv/user/code/project-wt-v12b', '1', '1', 'abc1234', '3', 'work/builder/2025-11-22-v12b.md', '', '-1'],
      ]
        .map(z => z.join(T))
        .join('\n')

const setup = (on: On, world: World) => {
  on('command.register', () => ({ value: { command: 'board' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'session-me' }))
  on('ui.open', () => {
    world.opened = (world.opened ?? 0) + 1
    return { value: world.open ? { isPlaced: true } : { isPlaced: false, reason: 'too narrow' } }
  })
  on('ui.panes', () => ({
    value: world.open ? [{ id: 'pipeline', title: 'Pipeline', isShown: true, isFocused: false, isPlaced: true }] : [],
  }))
  on('agent.list', () => ({ value: world.list ?? [AGENT, FINISHER] }))
  on('session.measure', () => ({ changed: ['context'] }))
  on('process.run', (_, e) => {
    if (world.broken) throw new Error('bash missing')
    const script = e.argv[2] ?? ''
    const durations = script.includes('# board: durations of earlier agent runs')
    if (script.includes('# board: agents')) {
      const input = e.init?.stdin ?? ''
      world.agentInputs = [...(world.agentInputs ?? []), input]
      return { value: { exitCode: 0, stdout: (world.agents ?? AGENTS_OUT)(input), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (script.includes('# board: mac')) {
      return { value: { exitCode: 0, stdout: world.mac ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (!durations) {
      world.queries += 1
      world.argv = e.argv
    }
    return {
      value: {
        exitCode: 0,
        stdout: durations ? DURATION_OUT : (world.out ?? QUERY_OUT),
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
}

// The drawn tree as lines, as the panel shows them: one Text = one line, cut at the edge.
type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] } | string | null | undefined
const text = (k: Node): string =>
  typeof k === 'string' ? k : k && Array.isArray(k.children) ? k.children.map(c => text(c as Node)).join('') : ''
type Line = { t: string; table: boolean }
const linesFrom = (k: Node, inTable = false): Line[] => {
  if (!k || typeof k === 'string') return []
  if (k.type === 'Text') return [{ t: text(k), table: inTable }]
  // mobile keeps Progress as its own element (the other surfaces draw Box and Text)
  if (k.type === 'Progress') return [{ t: `${String(k.props?.label ?? '')} ${String(k.props?.valueText ?? '')}`, table: inTable }]
  // 0.5.0: the ticking clock of a card is its own element; in the test its start value counts
  if (k.type === 'Client') {
    const p = (k.props?.props ?? {}) as { since?: number; now?: number }
    const ms = (p.now ?? 0) - (p.since ?? 0)
    const m = Math.floor(ms / 60000)
    return [{ t: `CLOCK ${m < 60 ? `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`}`, table: inTable }]
  }
  const tab = inTable || k.props?.overflowX === 'scroll'
  return (k.children ?? []).flatMap(c => linesFrom(c as Node, tab))
}
const len = (s: string) => [...s].length
const panel = (zs: Line[], w: number) => zs.map(z => (len(z.t) > w ? `${[...z.t].slice(0, w - 1).join('')}…` : z.t))

const openBoard = async ($: Parameters<TestBody>[0], on: On) => {
  // since 0.4.0 with Mac data, so the width checks also cover the Mac tables
  const world: World = { open: true, queries: 0, mac: macOut(NOW) }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)
  await $.session.start({ cwd: '/srv/user/code/project', surface: 'terminal', isInteractive: true })
  await $.session.measure({ context: { tokens: 180_000, window: 1_000_000 }, rateLimits: [], changed: ['context'] } as never)
  await clock.settle()
  return { world, clock }
}

test('/board opens the board: tables with header lines, on every surface', async ($, on) => {
  const { world, clock } = await openBoard($, on)
  world.queries = 0
  const answer = await $.command.run({
    command: 'board',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 200 },
  })
  expect(answer.text).toContain('Pipeline board is open')
  await clock.settle()
  // Agent query: first the prompt (once per agent), then the transcript for running and finished ones,
  // git findings for the assigned builder. After the assignment no more prompt.
  expect(world.agentInputs?.[0]).toBe('P\ta1\n')
  expect(world.agentInputs?.[1]).toBe('G\ta1\nG\ta2\nH\ta1\tbuilder\tbuilder/v12b\t~/code/project-wt-v12b\twork/builder/2025-11-22-v12b.md\n')
  expect(world.agentInputs?.filter(x => x.startsWith('P'))).toHaveLength(1)
  expect(world.queries).toBe(1)
  // The own session goes to the query as $1 (excludes it from "other session").
  expect(world.argv?.slice(3)).toEqual(['board', 'session-me'])

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...pane(60), surface })
    const zs = linesFrom((await ui.drawn()) as Node)
    const all = zs.map(z => z.t).join('\n')
    const lineWith = (...parts: (string | RegExp)[]) =>
      zs.find(z => parts.every(t => (typeof t === 'string' ? z.t.includes(t) : t.test(z.t))))?.t

    // Header lines of the tables
    expect(lineWith(/^Lane\s+State\s+Progress$/)).toBeDefined()
    expect(lineWith(/^Who\s+What\s+Since\s+Model\s+Left$/)).toBeDefined()
    expect(lineWith(/^Slot\s+Run\s+Since\s+Tree$/)).toBeDefined()
    expect(lineWith(/^State\s+Branch\s+builder\s+reviewer$/)).toBeDefined()
    // Tables of the same kind line up: same header for all branch and all agent tables
    const heads = (start: string) => new Set(zs.filter(z => z.t.startsWith(start)).map(z => z.t))
    expect(heads('State  ').size).toBe(1)
    expect(heads('Who  ').size).toBe(1)

    // (1) Batch run: candidate, start, range, lanes with total from the split (717 / 3 = 239)
    expect(all).toContain('candidate/7')
    expect(all).toContain('running since 11:40')
    expect(all).toContain('Expected skipped 2/93 · 746 files, 3 batches')
    // earlier runs 56, 62, 63, 73, 74 → middle half 62–73; after 16 min that leaves 46–57 min
    expect(all).toContain('46–57 min left (estimate, 5 runs)')
    expect(lineWith(/^s1\s+● running\s+[█░]+ 8\/239$/)).toBeDefined()
    expect(lineWith(/^prelane\s+● green\s+2 min$/)).toBeDefined()
    expect(all).not.toMatch(/prelane[^\n]*\d+\/\d+/)

    // (2) Branches: state as a word in the first column, branch without "builder/"
    expect(lineWith(/^● holds\s+a2-02\s/)).toBeDefined()
    expect(lineWith(/^● partial\s+v12b\s+PARTIAL/)).toBeDefined()
    expect(lineWith(/^● approved\s+v14-15\s+DONE\s+APPROVE WITH/)).toBeDefined()
    expect(lineWith(/^● not reported\s+v11-check-/)).toBeDefined()

    // (3) Test slots, with an orphaned entry
    expect(lineWith(/^slot-1\s+lead-k7\s+16m\s+wt-lead-k8$/)).toBeDefined()
    expect(all).toContain('yellow = process ended, entry still there')
    // Fast lane: without switch and without small run a grey line
    expect(lineWith(/^Fast lane: off$/)).toBeDefined()

    // (4) Agents of this session: only running ones, since 0.5.0 as a card (before: table line
    // "builder  V-12b  45m  Opus 5.5  ≤55m"): type · slice, clock 45 min, model, left (range 40–100, after 45 min ≤55m)
    expect(all).toContain('AGENTS · this session (1)')
    expect(lineWith(/^builder · V-12b\s+◐ running$/)).toBeDefined()
    // Clock: on terminal and desktop the ticking element (start value 45:00), otherwise text
    expect(all).toMatch(/^(CLOCK )?\s*45:00$/m)
    expect(lineWith(/^Opus 5\.5 · left ≤55m$/)).toBeDefined()
    // Phase from branch and reflog: three commits → "built", 60 %
    expect(lineWith(/━+ built [•·]+\s+60%$/)).toBeDefined()
    expect(lineWith('✓brief ✓tree ◉built (3 commits) ○test run ○report')).toBeDefined()
    // too long for the card: cut on the left, the time on the right stays
    expect(lineWith(/^last Bash: Run subpage.*\s+1 min ago$/)).toBeDefined()
    expect(lineWith(/^37 calls/)).toBeDefined()
    expect(all).not.toContain('reviewer V-07')
    expect(all).toContain('Left = estimate (middle half)')
    expect(all).toContain('Runs: builder 5 · reviewer 1 · below 4 = ?')

    // (5) Agents of other sessions: own group, state according to transcript, below 4 runs "?"
    expect(all).toContain('AGENTS · other session project-app-0c (1)')
    expect(all).toContain('State: running (according to transcript)')
    expect(lineWith(/^reviewer\s+V-16 \+ V-17\s+12m\s+Opus\s+\?$/)).toBeDefined()

    expect(all).not.toMatch(/Images/)

    // Layout: NOW · WAITING · DONE, context at the top, dividers
    const now = all.indexOf('▶ NOW')
    const waiting = all.indexOf('◆ WAITING')
    const done = all.indexOf('✓ DONE')
    expect(now).toBeGreaterThan(-1)
    expect(waiting).toBeGreaterThan(now)
    expect(done).toBeGreaterThan(waiting)
    expect(zs.filter(z => /^─+$/.test(z.t))).toHaveLength(3)
    expect(all.indexOf('candidate/7')).toBeLessThan(waiting)
    expect(all.indexOf('v12b')).toBeLessThan(waiting)
    expect(all.indexOf('v14-15')).toBeGreaterThan(waiting)
    expect(all.indexOf('v14-15')).toBeLessThan(done)
    expect(all).toContain('READY TO MERGE (1)')
    expect(all).toContain('HOLDS, NEEDS A FOLLOW-UP (1)')
    expect(all).toContain('ALREADY IN MAIN (1)')
    expect(all.lastIndexOf('v16-17')).toBeGreaterThan(done)
    expect(all).toContain('Context until handover')
    expect(all).toContain('180k / 250k')
    await ui.unmount()
  }
})

test('narrow panel: no table line wider than the panel, columns drop out instead of wrapping', async ($, on) => {
  await openBoard($, on)
  for (const w of [45, 52, 60] as const) {
    const ui = await $.ui.mount({ ...pane(w), surface: 'terminal' })
    const zs = linesFrom((await ui.drawn()) as Node)
    const tooWide = zs.filter(z => z.table && len(z.t) > w).map(z => z.t)
    expect(tooWide).toEqual([])
    // divider exactly as wide as the panel
    expect(zs.some(z => z.t === '─'.repeat(w))).toBe(true)
    await ui.unmount()
  }
  // Narrow: Model drops first (36 columns), then Since (28 columns); Who, What, Left stay.
  // At 52 columns "builder" drops from the branch tables, so "reviewer" stays readable.
  for (const [w, expected] of [
    [36, /^Who\s+What\s+Since\s+Left$/],
    [28, /^Who\s+What\s+Left$/],
    [52, /^State\s+Branch\s+reviewer$/],
    [60, /^State\s+Branch\s+builder\s+reviewer$/],
  ] as const) {
    const ui = await $.ui.mount({ ...pane(w), surface: 'terminal' })
    const head = linesFrom((await ui.drawn()) as Node).find(z => z.t.startsWith(w >= 52 ? 'State  ' : 'Who'))?.t ?? ''
    expect(head).toMatch(expected)
    await ui.unmount()
  }
})

test('table widths: content decides the width, the last column takes the rest', () => {
  const sp = [
    { head: 'A', max: 5 },
    { head: 'B', max: 10, drop: 1 },
    { head: 'C', max: 20, min: 4 },
  ]
  const z = [[{ t: 'xxx' }, { t: 'yyyyyyyyyy' }, { t: 'zzzzzzzzzzzz' }]]
  expect(widths(sp, z, 40)).toEqual([3, 10, 12])
  expect(widths(sp, z, 20)).toEqual([3, null, 12])
  expect(widths(sp, z, 10)).toEqual([3, null, 5])
})

test('the tick only queries while the board is open', async ($, on) => {
  const world: World = { open: false, queries: 0 }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(20000)
  expect(world.queries).toBe(0)

  world.open = true
  await clock.advance(20000)
  expect(world.queries).toBe(1)
})

test('before the first query the board only shows a note', async $ => {
  const ui = await $.ui.mount({ ...pane(60), surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toContain('Reading')
  await ui.unmount()
})

test('parsing: split, verdicts, slices, model', () => {
  // vitest 5 calculateShardRange: 717 files over 3 batches → 239 each; 10 over 3 → 4, 3, 3
  expect([1, 2, 3].map(i => share(717, i, 3))).toEqual([239, 239, 239])
  expect([1, 2, 3].map(i => share(10, i, 3))).toEqual([4, 3, 3])

  expect(verdict('VERDICT: APPROVE WITH CONDITIONS · holds candidate: no')?.word).toBe('approved')
  expect(verdict('Verdict: **APPROVE WITH CONDITIONS**')?.word).toBe('approved')
  expect(verdict('VERDICT builder/b1-01: APPROVE WITH CONDITIONS · holds candidate: yes')?.word).toBe('holds')
  expect(verdict('VERDICT: BLOCK')?.word).toBe('holds')
  expect(verdict('# Review A1.01 "Nothing gets lost" — reviewer')).toBeNull()
  expect(result('RESULT: ABORTED · x')?.word).toBe('aborted')

  // builder report changed later on the same day: the verdict still applies
  const b = { file: '2025-11-22-x.md', line: 'RESULT: DONE', date: '2025-11-22', mtime: 200 }
  const p = { file: '2025-11-22-x.md', line: 'VERDICT: APPROVE WITH CONDITIONS', date: '2025-11-22', mtime: 100 }
  expect(statusOf({ branch: 'builder/x', tree: '', inMain: false, builder: b, reviewer: p }).word).toBe('approved')
  expect(statusOf({ branch: 'builder/x', tree: '', inMain: false, builder: { ...b, date: '2025-11-23' }, reviewer: p }).word).toBe('done')

  expect(slice('builder V-16 + V-17', '')).toBe('V-16 + V-17')
  expect(slice('reviewer B1.01', '')).toBe('B1.01')
  expect(slice('Follow-up', '/srv/user/code/project-wt-a2-05')).toBe('a2-05')
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-sonnet-4-20250514')).toBe('Sonnet 4')
  expect(modelName('opus')).toBe('Opus')
  expect(modelName('sonnet')).toBe('Sonnet')
  expect(modelName(undefined)).toBe('')
})

test('range: middle half, unknown below 4 runs', () => {
  // linear interpolation: [20, 40, 80, 100, 140] → 25 % = 40, 75 % = 100
  expect(quantile([140, 20, 100, 40, 80], 0.25)).toBe(40)
  expect(quantile([140, 20, 100, 40, 80], 0.75)).toBe(100)
  expect(quantile([10, 20, 30, 40], 0.25)).toBe(17.5)
  expect(parseDurations(DURATION_OUT)).toEqual({ builder: { from: 40, to: 100, n: 5 }, reviewer: { from: 0, to: 0, n: 1 } })

  const three = range([10, 20, 30])
  const four = range([10, 20, 30, 40])
  expect(three.n).toBe(3)
  expect(remaining(three, 5).kind).toBe('unknown')
  expect(remainingLong(remaining(three, 5), three)).toBe('time left: unknown (3 earlier runs, fewer than 4)')
  expect(four).toEqual({ from: 18, to: 33, n: 4 })

  const sp = { from: 40, to: 100, n: 8 }
  expect(remainingLong(remaining(sp, 20), sp)).toBe('20–80 min left (estimate, 8 runs)')
  expect(remainingShort(remaining(sp, 20))).toBe('20–80m')
  expect(remainingLong(remaining(sp, 60), sp)).toBe('up to ~40 min left (estimate, 8 runs)')
  expect(remainingShort(remaining(sp, 60))).toBe('≤40m')
  expect(remainingLong(remaining(sp, 120), sp)).toBe('longer than usual (middle half 40–100 min, 8 runs)')
  expect(remainingShort(remaining(sp, 120))).toBe('longer')
  expect(remainingShort(remaining(undefined, 10))).toBe('?')
})

test('if the very first query fails, the reason shows on the board', async ($, on) => {
  const world: World = { open: true, queries: 0, broken: true }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({
    command: 'board',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 200 },
  })
  await clock.settle()
  const ui = await $.ui.mount({ ...pane(60), surface: 'terminal' })
  expect(linesFrom((await ui.drawn()) as Node).map(z => z.t).join('\n')).toContain('Query failed')
  await ui.unmount()
})

test('at start the board opens by itself and reads at once', async ($, on) => {
  const world: World = { open: true, queries: 0 }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(world.opened).toBe(1)
  expect(world.queries).toBe(1)
})

test('if the panel is too narrow, the board waits without querying', async ($, on) => {
  const world: World = { open: false, queries: 0 }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(world.opened).toBe(1)
  expect(world.queries).toBe(0)
})

// For the report: text snapshot at 52 columns, only printed with BOARD_SNAPSHOT=1.
// Transcript unchanged for at least 45 min = "quiet", yellow, instead of "running".
test('other session: transcript quiet for 45 min → yellow "quiet since HH:MM (n min)"', async ($, on) => {
  const world: World = { open: true, queries: 0 }
  const ago = (min: number) => String(NOW - min * 60)
  const start = new Date((NOW - 90 * 60) * 1000).toISOString()
  world.out = [
    QUERY_OUT,
    // Session B: af00 is writing (30 s ago), af01 quiet for 50 min, af02 for 44 min (not quiet yet)
    ['A', 'session-b', 'af01', 'builder', 'builder V-12b follow-up', 'opus', start, ago(50)].join(T),
    ['A', 'session-b', 'af02', 'product', 'product A1.02 template', 'opus', start, ago(44)].join(T),
    // Session C: its only agent quiet for exactly 45 min → no "running" line for this group
    ['N', 'session-c', 'project-app-wt', '/srv/user/code/project-wt-x'].join(T),
    ['A', 'session-c', 'ac01', 'reviewer', 'reviewer V-13c', 'opus', start, ago(45)].join(T),
  ].join('\n')
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)
  await $.session.start({ cwd: '/srv/user/code/project', surface: 'terminal', isInteractive: true })
  await clock.settle()

  for (const w of [60, 45] as const) {
    const ui = await $.ui.mount({ ...pane(w), surface: 'terminal' })
    const tree = (await ui.drawn()) as Node
    const zs = linesFrom(tree)
    const all = zs.map(z => z.t).join('\n')

    // Group B: mixed → state line with note, one yellow quiet line for af01
    expect(all).toContain('AGENTS · other session project-app-0c (3)')
    expect(all).toContain('State: running (according to transcript), yellow = quiet')
    expect(zs.find(z => z.t.startsWith('● quiet since 11:07 (50 min) · builder'))).toBeDefined()
    expect(zs.find(z => /^builder\s+V-12b\s.*quiet$/.test(z.t))).toBeDefined()
    // 44 min: keeps running, no quiet line, "Left" stays the estimate
    expect(all).not.toContain('11:13')
    expect(zs.find(z => /^product\s+A1\.02\s/.test(z.t) && !z.t.endsWith('quiet'))).toBeDefined()
    // af00 (30 s ago) stays running
    expect(zs.find(z => /^reviewer\s+V-16 \+ V-17\s.*\?$/.test(z.t))).toBeDefined()

    // Group C: all quiet → no "running" line, exactly 45 min counts as quiet
    const c = all.slice(all.indexOf('AGENTS · other session project-app-wt (1)'))
    expect(c.length).toBeGreaterThan(0)
    expect(c.split('\n').slice(0, 4).join('\n')).not.toContain('running (according to transcript)')
    expect(zs.find(z => z.t.startsWith('● quiet since 11:12 (45 min) · reviewer'))).toBeDefined()
    expect(all.match(/● quiet since/g) ?? []).toHaveLength(2)

    // Yellow: the quiet line and the cells Who/Left carry the warning color
    const colored = (k: Node, color: string): string[] =>
      !k || typeof k === 'string'
        ? []
        : [
            ...(k.type === 'Text' && k.props?.color === color ? [text(k)] : []),
            ...(k.children ?? []).flatMap(x => colored(x as Node, color)),
          ]
    const yellow = colored(tree, 'warning')
    expect(yellow.some(t => t.startsWith('● quiet since 11:07'))).toBe(true)
    expect(yellow.some(t => t.trim() === 'quiet')).toBe(true)
    expect(yellow.some(t => t.trim() === 'builder')).toBe(true)

    // Column rule still holds: no table line wider than the panel
    expect(zs.filter(z => z.table && len(z.t) > w)).toEqual([])
    await ui.unmount()
  }
})

test('text snapshot', async ($, on) => {
  await openBoard($, on)
  const ui = await $.ui.mount({ ...pane(52), surface: 'terminal' })
  const z = panel(linesFrom((await ui.drawn()) as Node), 52)
  const g = globalThis as { process?: { env?: Record<string, string | undefined> }; console?: { log: (s: string) => void } }
  if (g.process?.env?.BOARD_SNAPSHOT === '1') g.console?.log(`SNAPSHOT\n${z.join('\n')}\nEND`)
  expect(z.length).toBeGreaterThan(20)
  await ui.unmount()
})

test('fast lane: switch, slot-k, waiting entries from the query', () => {
  const out = parse([['Z', String(NOW), '+0100'], ['K', '1', '2'], ['W', 'slot-k', 'builder-v18-g2', '/x/app', String(NOW - 60), '1']].map(z => z.join(T)).join('\n'))
  expect(out.fastlane).toEqual({ on: true, waiting: 2 })
  expect(out.slots.find(p => p.slot === 'slot-k')?.run).toBe('builder-v18-g2')
  expect(parse(['Z', String(NOW), '+0100'].join(T)).fastlane).toEqual({ on: false, waiting: 0 })
})
