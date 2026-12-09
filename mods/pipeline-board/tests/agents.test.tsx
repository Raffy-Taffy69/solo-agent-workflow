// Pipeline board 0.5.0: assignment agent → branch, phases (builder, reviewer), state "waiting for own
// test run", phase bar, head card with subscription limits and cost, tool from tool.call, old state.
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'

import type { PipelineFacts, PipelineSlot, PipelineAssignment } from '../types'
import { ownRun, cardState, phaseBuilder, phaseReviewer, percent, justWaiting, toolCommand, toolText, assign } from '../hooks/agents'
import { swimlaneGeometry, untilThen, phaseBar } from '../hooks/cards'

const T = '\t'
const NOW = 1763809030

// Four example briefs (shortened, wording of the passages that matter).
const P7 =
  'Brief 7. Read and carry out: `/srv/user/code/project/work/lead/2025-12-03-brief-7-a2-01c.md` (committed on main @ abc1234). Ground rules: `docs/agent-ground-rules.md` (§7 parallel, §9 brief). Create the tree `~/code/project-wt-a2-01c` with branch `builder/a2-01c` from `def5678` yourself (`git worktree add`). Result: report `work/builder/2025-12-03-a2-01c.md` committed in the branch, first line as in the brief.'
const A7 =
  '# Brief 7 — builder: A2.01c … - **Base:** tree `~/code/project-wt-a2-01c`, branch `builder/a2-01c` from **`main` @ `def5678`**. - **Evidence:** targeted via `docs/test-slot.sh builder-a2-01c`, throwaway DB `project_builder_a2_01c` … the test slot is shared with batch run K-8, reviewer 9 and builder 8'
const P8 =
  'You are the builder for the project (main directory ~/code/project). Your brief is entirely in `work/lead/2025-12-03-brief-8-a2-04.md` (on main, commit def5678) — read all of it first. Create the tree yourself: `git -C ~/code/project worktree add ~/code/project-wt-a2-04 -b builder/a2-04 origin/builder/a2-03`, then continue as in the brief. Result: report `work/builder/2025-12-03-a2-04.md` in the branch, committed.'
const P9 =
  'You are the reviewer for the project (directory ~/code/project). Your brief is entirely in `work/lead/2025-12-03-brief-9-reviewer-form-share.md` (on main, commit 0a1b2c3). Result: report `work/reviewer/2025-12-03-share.md` on branch `reviewer/share`, committed, do not push; first line `VERDICT: … · commit abc1234 · holds: yes/no · conditions …`.'
const P6 =
  'You are a helper of the lead. Your brief is entirely in `work/lead/2025-12-03-brief-6-candidate-k7.md`. Result in `work/lead/2025-12-03-candidate-8.md` (do not commit).'

test('assignment from the brief text: branch, tree, report, run id; ambiguous = empty', () => {
  expect(assign(P7, A7, 'builder')).toEqual({
    brief: 'work/lead/2025-12-03-brief-7-a2-01c.md',
    branch: 'builder/a2-01c',
    tree: '~/code/project-wt-a2-01c',
    report: 'work/builder/2025-12-03-a2-01c.md',
    runId: 'builder-a2-01c',
  })
  // -b names the own branch; origin/builder/a2-03 is only the base
  const z8 = assign(P8, '', 'builder')
  expect(z8.branch).toBe('builder/a2-04')
  expect(z8.tree).toBe('~/code/project-wt-a2-04')
  expect(z8.report).toBe('work/builder/2025-12-03-a2-04.md')
  // reviewer: branch without tree (the tree comes from git worktree list)
  const z9 = assign(P9, '', 'reviewer')
  expect(z9.branch).toBe('reviewer/share')
  expect(z9.tree).toBe('')
  expect(z9.report).toBe('work/reviewer/2025-12-03-share.md')
  // without branch and tree: nothing assigned
  const z6 = assign(P6, '', 'general-purpose')
  expect([z6.branch, z6.tree]).toEqual(['', ''])
  // two branches without an anchor: do not guess
  expect(assign('compare builder/a1 with builder/a2', '', 'builder').branch).toBe('')
  // a branch that matches the report counts
  expect(assign('first read builder/x1, then builder/x2; report work/builder/2025-12-03-x2.md', '', 'builder').branch).toBe('builder/x2')
})

const Z: PipelineAssignment = { brief: '', branch: 'builder/a2-01c', tree: '~/code/project-wt-a2-01c', report: '', runId: 'builder-a2-01c' }
const TREE = '/srv/user/code/project-wt-a2-01c'
const F: PipelineFacts = {
  branch: 'builder/a2-01c',
  tree: TREE,
  branchExists: false,
  treeExists: false,
  start: '',
  commits: -1,
  report: '',
  reportLine: '',
  changed: -1,
}
const slot = (run: string, tree: string, alive = true): PipelineSlot => ({ slot: 'slot-2', run, tree, start: NOW - 600, alive })

test('builder phases: brief → tree → built → test run → report, otherwise unknown', () => {
  expect(phaseBuilder(undefined, F, null).reached).toBe(0)
  expect(phaseBuilder({ ...Z, branch: '', tree: '' }, F, null)).toMatchObject({ reached: 0, evidence: 'no assignment' })
  expect(phaseBuilder(Z, undefined, null)).toMatchObject({ reached: 0, evidence: 'no findings yet' })
  expect(phaseBuilder(Z, F, null)).toMatchObject({ reached: 1, evidence: 'tree not there yet' })
  const created = { ...F, branchExists: true, treeExists: true, start: 'abc1234', commits: 0 }
  expect(phaseBuilder(Z, created, null).reached).toBe(2)
  // branch there, but no reflog: commits not countable → unknown, not "tree"
  expect(phaseBuilder(Z, { ...created, start: '', commits: -1 }, null)).toMatchObject({ reached: 0, evidence: 'branch without reflog' })
  const built = { ...created, commits: 3 }
  expect(phaseBuilder(Z, built, null)).toMatchObject({ reached: 3, evidence: '3 commits' })
  const run = ownRun(Z, built, 'builder', [slot('builder-a2-01c', `${TREE}/app`)], [], [])
  expect(phaseBuilder(Z, built, run)).toMatchObject({ reached: 4, evidence: 'slot-2' })
  // after the run: "built" again (only what can be seen now)
  expect(phaseBuilder(Z, built, null).reached).toBe(3)
  const done = { ...built, report: 'work/builder/2025-12-03-a2-01c.md', reportLine: 'RESULT: DONE · commit abc1234' }
  expect(phaseBuilder(Z, done, run)).toMatchObject({ reached: 5, evidence: '2025-12-03-a2-01c.md' })
  // a report without a RESULT line does not count as a report
  expect(phaseBuilder(Z, { ...done, reportLine: '# Report' }, null).reached).toBe(3)
  expect(percent(phaseBuilder(Z, built, null))).toBe(60)
  expect(percent(phaseBuilder(Z, done, null))).toBe(100)
  expect(percent(phaseBuilder(undefined, F, null))).toBeNull()
})

test('reviewer phases: reading → probing → counter-check → report', () => {
  const zp: PipelineAssignment = { brief: '', branch: 'reviewer/share', tree: '', report: '', runId: '' }
  const fp: PipelineFacts = { ...F, branch: 'reviewer/share', tree: '/srv/user/code/project-wt-reviewer-share', branchExists: true, treeExists: true, changed: 0 }
  expect(phaseReviewer(zp, fp, null)).toMatchObject({ reached: 1, evidence: 'no test run' })
  const run = ownRun(zp, fp, 'reviewer', [slot('reviewer-share', '/elsewhere')], [], [])
  expect(run?.kind).toBe('slot')
  expect(phaseReviewer(zp, fp, run).reached).toBe(2)
  // code changed in its own tree (except work/, test cases) = a safeguard has been removed
  expect(phaseReviewer(zp, { ...fp, changed: 2 }, run)).toMatchObject({ reached: 3, evidence: '2 files altered' })
  expect(phaseReviewer(zp, { ...fp, reportLine: 'VERDICT: APPROVE · holds: no', report: 'work/reviewer/2025-12-03-share.md' }, null).reached).toBe(4)
  expect(phaseReviewer({ ...zp, branch: '' }, fp, null).reached).toBe(0)
})

test('own test run: slot (tree or run id), queue, test process; a dead slot does not count', () => {
  const g = { ...F, branchExists: true, treeExists: true }
  expect(ownRun(Z, g, 'builder', [slot('anything', `${TREE}/app`)], [], [])?.kind).toBe('slot')
  expect(ownRun(Z, g, 'builder', [slot('builder-a2-01c', '/x')], [], [])?.kind).toBe('slot')
  expect(ownRun(Z, g, 'builder', [slot('builder-a2-01c', `${TREE}/app`, false)], [], [])).toBeNull()
  // a prefix without a slash is a different tree (a2-01 ≠ a2-01c)
  expect(ownRun({ ...Z, runId: '', branch: 'builder/a2-01' }, { ...g, branch: 'builder/a2-01', tree: '/srv/user/code/project-wt-a2-01' }, 'builder', [slot('k', `${TREE}/app`)], [], [])).toBeNull()
  expect(ownRun(Z, g, 'builder', [], [{ run: 'builder-a2-01c', tree: `${TREE}/app`, alive: true }], [])?.kind).toBe('queue')
  expect(ownRun(Z, g, 'builder', [], [], [{ cwd: `${TREE}/app` }])?.kind).toBe('process')
  expect(ownRun(undefined, g, 'builder', [slot('builder-a2-01c', `${TREE}/app`)], [], [])).toBeNull()
})

test('state: "waiting for own test run" instead of "running", yellow', () => {
  const g = { ...F, branchExists: true, treeExists: true, start: 'c', commits: 2 }
  const run = ownRun(Z, g, 'builder', [slot('builder-a2-01c', `${TREE}/app`)], [], [])
  const ph = phaseBuilder(Z, g, run)
  // engine says waiting (waiting for own background work) and the slot belongs to it
  expect(cardState('waiting', ph, run, null)).toEqual({ kind: 'waiting', word: 'waiting', note: 'waiting for own test run (slot-2)' })
  // waiting, but no own test run in sight: the card says so (the "hangs silently" case)
  expect(cardState('waiting', phaseBuilder(Z, g, null), null, null).note).toBe('waiting for background · no own test run')
  // without an assignment no statement about a test run
  expect(cardState('waiting', null, null, null).note).toBe('waiting for own background work')
  // running, but the open call only waits (Monitor) for the own test run
  expect(cardState('running', ph, run, { tool: 'Monitor', text: 'Run 2: steps' }).kind).toBe('waiting')
  expect(cardState('running', ph, run, { tool: 'Bash', text: 'timeout 600 bash -c "until grep -q rc= run.log; do sleep 5; done"' }).kind).toBe('waiting')
  // running and really working
  expect(cardState('running', ph, run, { tool: 'Edit', text: 'app/src/x.ts' }).kind).toBe('running')
  // display is the description, detection uses the command
  expect(cardState('running', ph, run, { tool: 'Bash', text: 'Wait for run 2', command: 'until grep -q rc= l; do sleep 5; done' }).kind).toBe('waiting')
  expect(cardState('running', ph, run, { tool: 'Bash', text: 'Wait until done', command: 'git status' }).kind).toBe('running')
  expect(cardState('running', phaseBuilder(Z, g, null), null, { tool: 'Monitor', text: '' }).kind).toBe('running')
  expect(cardState('running', phaseBuilder(Z, { ...g, reportLine: 'RESULT: DONE' }, null), null, null).kind).toBe('done')
  expect(cardState('pending', null, null, null).kind).toBe('starting')
  expect(justWaiting('Bash', 'pnpm vitest run')).toBe(false)
  expect(toolText({ file_path: '/srv/user/code/project/app/x.ts' })).toBe('project/app/x.ts')
  expect(toolText({ command: 'pnpm  vitest\nrun' })).toBe('pnpm vitest run')
  // Bash shows the description instead of the raw command
  expect(toolText({ command: 'N=/tmp/x && ls $N', description: 'Look at the test-slot queue' })).toBe('Look at the test-slot queue')
  expect(toolCommand({ command: 'until  grep -q rc= l; do sleep 5; done', description: 'Wait for run 2' })).toBe('until grep -q rc= l; do sleep 5; done')
  expect(toolCommand({ file_path: '/x' })).toBe('')
})

test('phase bar: exactly as wide as requested, capsule at the tip, unknown only dots', () => {
  const ph = ['brief', 'tree', 'built', 'test run', 'report']
  const text = (e: number, b: number) => phaseBar(ph, e, b).map(s => s.t).join('')
  for (const b of [5, 12, 30, 51]) for (const e of [0, 1, 3, 5]) expect([...text(e, b)].length).toBe(b)
  expect(text(3, 50)).toMatch(/^━+ built •·+•·+$/)
  expect(text(0, 20)).toBe('·'.repeat(20))
  expect(text(5, 30)).toMatch(/^━+ ✓ report $/)
  expect(phaseBar(ph, 3, 50).filter(s => s.kind === 'capsule').map(s => s.t)).toEqual([' built '])
  expect(swimlaneGeometry(0, 50, 0, 100, 20)).toEqual({ before: 0, bar: 10, after: 10 })
  expect(untilThen(133 * 60000)).toBe('2 h 13 min')
  expect(untilThen(76 * 3600000)).toBe('3 d 4 h')
})

// ---------------------------------------------------------------- drawn

const AGENT = {
  id: 'a1',
  description: 'builder 7 A2.01c collection branch',
  type: 'builder',
  status: 'waiting',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'builder 7 A2.01c collection branch',
  startTime: (NOW - 75 * 60) * 1000,
  cwd: '/srv/user/code/project',
  model: 'claude-opus-5-5',
  contextWindowSize: 1_000_000,
  tokenCount: 82_000,
  tokenSamples: [],
  usage: [{ input_tokens: 10, output_tokens: 12_400, model: 'claude-opus-5-5' }],
  hasRow: true,
} as unknown as AgentInfo

const lines = (world: { slot: boolean }) =>
  [
    ['Z', String(NOW), '+0100'],
    ['W', 'slot-2', world.slot ? 'builder-a2-01c' : '', world.slot ? `${TREE}/app` : '', world.slot ? String(NOW - 12 * 60) : '', world.slot ? '1' : '0'],
  ]
    .map(z => z.join(T))
    .join('\n')

const agentsOut = (stdin: string) =>
  stdin.startsWith('P')
    ? ['Q', 'a1', P7, A7].join(T)
    : [
        ['K', '0'],
        ['G', 'a1', String(NOW - 50 * 60), '161', 'Monitor', '1', 'f=run.log; until grep -q rc= $f; do sleep 5; done', 'End of run 2'],
        ['H', 'a1', 'builder/a2-01c', TREE, '1', '1', 'abc1234', '3', 'work/builder/2025-12-03-a2-01c.md', '', '-1'],
      ]
        .map(z => z.join(T))
        .join('\n')

const setup = (on: On, world: { slot: boolean; list?: AgentInfo[] }) => {
  on('command.register', () => ({ value: { command: 'board' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'session-me' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'pipeline', title: 'Pipeline', isShown: true, isFocused: false, isPlaced: true }] }))
  on('agent.list', () => ({ value: world.list ?? [AGENT] }))
  on('session.measure', () => ({ changed: ['context'] }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => {
    const script = e.argv[2] ?? ''
    const out = script.includes('# board: agents')
      ? agentsOut(e.init?.stdin ?? '')
      : script.includes('# board: mac') || script.includes('# board: durations')
        ? ''
        : lines(world)
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

const pane = (bodyColumns: number, surface: 'terminal' | 'desktop' | 'vscode' | 'mobile' = 'terminal') =>
  ({
    plugin: 'pipeline-board',
    component: 'Pane',
    requestId: 'pipeline',
    surface,
    props: { title: 'Pipeline', isFocused: false, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 120 }, view: {} },
  }) as const

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] } | string | null | undefined
const text = (k: Node): string =>
  typeof k === 'string' ? k : k && Array.isArray(k.children) ? k.children.map(c => text(c as Node)).join('') : ''
const texts = (k: Node): string[] =>
  !k || typeof k === 'string' ? [] : k.type === 'Text' ? [text(k)] : (k.children ?? []).flatMap(c => texts(c as Node))
const colored = (k: Node, color: string): string[] =>
  !k || typeof k === 'string'
    ? []
    : [...(k.type === 'Text' && k.props?.color === color ? [text(k)] : []), ...(k.children ?? []).flatMap(x => colored(x as Node, color))]
const inCards = (k: Node, inside = false): string[] =>
  !k || typeof k === 'string'
    ? []
    : k.type === 'Text'
      ? inside
        ? [text(k)]
        : []
      : (k.children ?? []).flatMap(c => inCards(c as Node, inside || k.props?.borderStyle === 'round'))
const borders = (k: Node): string[] =>
  !k || typeof k === 'string'
    ? []
    : [...(k.props?.borderStyle === 'round' ? [String(k.props.borderColor)] : []), ...(k.children ?? []).flatMap(x => borders(x as Node))]

const open = async ($: Parameters<TestBody>[0], on: On, world: { slot: boolean; list?: AgentInfo[] }) => {
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)
  await $.session.start({ cwd: '/srv/user/code/project', surface: 'terminal', isInteractive: true })
  await clock.settle()
  return clock
}

test('card waits for own test run: yellow, with slot and time, phase test run', async ($, on) => {
  await open($, on, { slot: true })
  for (const w of [60, 45, 36, 28] as const) {
    const ui = await $.ui.mount(pane(w))
    const tree = (await ui.drawn()) as Node
    const zs = texts(tree)
    const all = zs.join('\n')
    expect(all).toContain('PIPELINE · 0 RUNNING · 1 WAITING')
    if (w === 60) {
      expect(zs.find(z => /^builder · A2\.01c\s+◔ waiting$/.test(z))).toBeDefined()
      expect(zs.find(z => /^━+ test run •·+\s+80%$/.test(z))).toBeDefined()
      expect(all).toContain('● waiting for own test run (slot-2)\n  since 11:45 (12 min)')
      // what is happening: the open call (Monitor) from the transcript, calls, tokens
      expect(zs.find(z => /^▸ Monitor: End of run 2/.test(z) && z.endsWith('since 11:07'))).toBeDefined()
      expect(all).toContain('161 calls · ctx 82k/1.0M · out 12k')
      const yellow = colored(tree, 'warning')
      expect(yellow.some(t => t.startsWith('● waiting for own test run'))).toBe(true)
      expect(yellow.some(t => t.includes('waiting'))).toBe(true)
      expect(borders(tree)).toContain('warning')
    }
    // no card line wider than its inside (panel − border − padding), head card included
    const cards = inCards(tree)
    expect(cards.length).toBeGreaterThan(8)
    expect(cards.filter(z => [...z].length > w - 4)).toEqual([])
    await ui.unmount()
  }
})

test('card waits without own test run: says so and since when it is quiet', async ($, on) => {
  await open($, on, { slot: false })
  const ui = await $.ui.mount(pane(60))
  const all = texts((await ui.drawn()) as Node).join('\n')
  expect(all).toContain('● waiting for background · no own test run\n  quiet since 11:07 (50 min)')
  // without a test run the phase is "built" again (3 commits)
  expect(all).toContain('◉built (3 commits)')
  await ui.unmount()
})

test('what is happening: an agent tool.call shows at once, without a new query', async ($, on) => {
  const world = { slot: false, list: [{ ...AGENT, status: 'running' } as unknown as AgentInfo] }
  const clock = await open($, on, world)
  await clock.advance(5000)
  await $.tool.call({ tool: 'Read', file_path: '/srv/user/code/project/app/src/customers.ts', agentId: 'a1' })
  // main loop (without agentId) does not count
  await $.tool.call({ tool: 'Bash', command: 'git status' })
  const ui = await $.ui.mount(pane(70))
  const zs = texts((await ui.drawn()) as Node)
  expect(zs.find(z => /^last Read: project\/app\/src\/customers\.ts\s+0 min ago$/.test(z))).toBeDefined()
  expect(zs.join('\n')).not.toContain('git status')
  expect(zs.find(z => z.startsWith('builder · A2.01c') && z.includes('◐ running'))).toBeDefined()
  await ui.unmount()
})

test('head card: subscription limits with time until reset, cost as estimate, compactions', async ($, on) => {
  await open($, on, { slot: false })
  await $.session.measure({
    context: { tokens: 260_000, window: 1_000_000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23.5, resetsAt: new Date((NOW + 133 * 60) * 1000).toISOString() },
      { kind: 'seven_day', percentUsed: 81 },
    ],
    cost: { usd: 12.345 },
    changed: ['context', 'rateLimits', 'cost'],
  } as never)
  await $.turn.start({ text: 'go on', turnId: 't1' } as never)
  const ui = await $.ui.mount(pane(60, 'desktop'))
  const tree = (await ui.drawn()) as Node
  const all = texts(tree).join('\n')
  expect(all).toMatch(/^Lead · this session\s+● working$/m)
  expect(all).toMatch(/^Context · handover due\s+260k \/ 250k$/m)
  expect(all).toContain('0× compacted · ≈ $12.35 estimate')
  expect(all).toMatch(/^5h ▰▱▱▱▱ 24% ↻ in 2 h 13 min$/m)
  // without a point in time: no time given, nothing estimated
  expect(all).toMatch(/^7d ▰▰▰▰▱ 81%$/m)
  expect(colored(tree, 'error').some(t => t.startsWith('Context · handover due'))).toBe(true)
  await ui.unmount()
})

test('without measurement: no cost, no limits, nothing made up', async ($, on) => {
  await open($, on, { slot: false })
  const ui = await $.ui.mount(pane(60))
  const all = texts((await ui.drawn()) as Node).join('\n')
  expect(all).toContain('Context: no measurement yet')
  expect(all).not.toMatch(/≈ \$|^5h |^7d /m)
  await ui.unmount()
})

test('state of an earlier version is discarded, the board still draws', async ($, on) => {
  // 0.4.0 wrote context without a shape tag and state under "state-3"
  on('state.get', (_, e, next) => {
    if (e.key === 'context') return { value: { value: { tokens: 180_000, window: 1_000_000 }, version: 3 } }
    if (e.key === 'state') return { value: { value: { shape: 'state-3', value: { time: 1, agents: [{ id: 'x' }] } }, version: 3 } }
    return next(e)
  })
  const ui = await $.ui.mount(pane(60, 'desktop'))
  expect(texts((await ui.drawn()) as Node).join('\n')).toContain('Reading')
  await ui.unmount()
})
