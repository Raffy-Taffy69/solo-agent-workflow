// Test cases for the section "Mac" (0.4.0). The shell does not run under `claude plugin test`;
// its output comes from the fake (mail headers, git lines); the shell itself was checked
// against fake folders and real data.
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'

import {
  briefs,
  resultColor,
  resultWord,
  remoteDone,
  remoteOpen,
  shortSubject,
  parseMac,
  macBranches,
  markClock,
  openQuestions,
} from '../hooks/mac'
import type { PipelineMacState } from '../types'
import { macOut, sha } from './mac-fake'
import type { MacFake } from './mac-fake'

const T = '\t'
const NOW = 1763809030 // 2025-11-22 11:57:10 +0100, as in board.test.tsx
const MAIN = ['Z', String(NOW), '+0100'].join(T)

type Call = { net: string; stdin: string }
type World = { mac: () => string; calls: Call[] }

const setup = (on: On, world: World) => {
  on('command.register', () => ({ value: { command: 'board' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'session-me' }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'pipeline', title: 'Pipeline', isShown: true, isFocused: false, isPlaced: true }] }))
  on('agent.list', () => ({ value: [] }))
  on('process.run', (_, e) => {
    const script = e.argv[2] ?? ''
    let stdout = MAIN
    if (script.includes('# board: mac')) {
      world.calls.push({ net: e.argv[4] ?? '', stdin: e.init?.stdin ?? '' })
      stdout = world.mac()
    } else if (script.includes('# board: durations')) stdout = ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

const pane = (bodyColumns: number) =>
  ({
    plugin: 'pipeline-board',
    component: 'Pane',
    requestId: 'pipeline',
    props: { title: 'Pipeline', isFocused: false, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 200 }, view: {} },
  }) as const

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] } | string | null | undefined
const text = (k: Node): string =>
  typeof k === 'string' ? k : k && Array.isArray(k.children) ? k.children.map(c => text(c as Node)).join('') : ''
type Line = { t: string; table: boolean }
const linesFrom = (k: Node, inTable = false): Line[] => {
  if (!k || typeof k === 'string') return []
  if (k.type === 'Text') return [{ t: text(k), table: inTable }]
  if (k.type === 'Progress') return [{ t: String(k.props?.label ?? ''), table: inTable }]
  const tab = inTable || k.props?.overflowX === 'scroll'
  return (k.children ?? []).flatMap(c => linesFrom(c as Node, tab))
}
/** Texts (nested cells too) with their color, or grey */
const colored = (k: Node, check: (p: Record<string, unknown>) => boolean): string[] =>
  !k || typeof k === 'string'
    ? []
    : [...(k.type === 'Text' && check(k.props ?? {}) ? [text(k)] : []), ...(k.children ?? []).flatMap(x => colored(x as Node, check))]
const color = (k: Node, f: string) => colored(k, p => p.color === f).map(t => t.trim())
const grey = (k: Node) => colored(k, p => p.dimColor === true).map(t => t.trim())
const len = (s: string) => [...s].length

const board = async ($: Parameters<TestBody>[0], on: On, mac: () => string) => {
  const world: World = { mac, calls: [] }
  const clock = mock.clock(on, { now: NOW * 1000 })
  setup(on, world)
  await $.session.start({ cwd: '/srv/user/code/project', surface: 'terminal', isInteractive: true })
  await clock.settle()
  return { world, clock }
}

const draw = async ($: Parameters<TestBody>[0], w: number, surface: 'terminal' | 'desktop' | 'vscode' | 'mobile' = 'terminal') => {
  const ui = await $.ui.mount({ ...pane(w), surface })
  const tree = (await ui.drawn()) as Node
  const zs = linesFrom(tree)
  return { ui, tree, zs, all: zs.map(z => z.t).join('\n') }
}

test('Mac: service, remote runs green/red/rejected/aborted, briefs without/with receipt/with result, open question yellow', async ($, on) => {
  await board($, on, () => macOut(NOW))
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const { ui, tree, zs, all } = await draw($, 60, surface)
    const lineWith = (r: RegExp) => zs.find(z => r.test(z.t))?.t
    const yellow = color(tree, 'warning')
    const green = color(tree, 'success')
    const red = color(tree, 'error')

    // Layout: Mac in NOW (before WAITING), finished remote runs in DONE; no fourth divider
    const now = all.indexOf('▶ NOW')
    const waiting = all.indexOf('◆ WAITING')
    const done = all.indexOf('✓ DONE')
    const service = all.indexOf('MAC · TEST-SLOT SERVICE')
    expect(service).toBeGreaterThan(now)
    expect(service).toBeLessThan(waiting)
    expect(all.indexOf('MAC · LAST REMOTE RUNS (5)')).toBeGreaterThan(done)
    expect(zs.filter(z => /^─+$/.test(z.t))).toHaveLength(3)
    // something is running on the Mac: no "nothing running"
    expect(all).not.toContain('nothing running')

    // (1) Service: slot.md (date shortened), last 3 lines of message.md
    expect(all).toContain('● service alive since 11-22 10:00 · pid 4242 · tick 30 s')
    expect(all).toContain('message.md, last 3 lines:')
    expect(all).toContain('  - 2025-11-22 10:35:00 · ready again (before: Docker off)')
    expect(all).toContain('GitHub 11:57 · mac/result as of 11:52')

    // (2) Remote runs open: acceptance, result, since (commit time, otherwise short hash)
    expect(all).toContain('MAC · REMOTE RUNS OPEN (6)')
    expect(lineWith(/^Run\s+Since\s+Acc\.\s+Result$/)).toBeDefined()
    expect(lineWith(/^green-1\s+11:27\s+11:28\s+GREEN · targeted 3\/3/)).toBeDefined()
    expect(lineWith(/^red-1\s+11:37\s+no\s+RED · targeted 2\/3/)).toBeDefined()
    expect(lineWith(/^rej-1\s+ccccccc\s+no\s+REJECTED · step not/)).toBeDefined()
    expect(lineWith(/^abort-1\s+10:57\s+no\s+ABORTED · Mac service re/)).toBeDefined()
    expect(lineWith(/^busy-1\s+11:47\s+11:48\s+● running$/)).toBeDefined()
    expect(lineWith(/^wait-1\s+11:49\s+no\s+● not accepted, 8 min$/)).toBeDefined()
    // Colors: GREEN green, RED red, REJECTED/ABORTED yellow, 8 min without acceptance yellow
    expect(green.some(t => t.startsWith('GREEN · targeted 3/3'))).toBe(true)
    expect(red.some(t => t.startsWith('RED · targeted 2/3'))).toBe(true)
    expect(yellow.some(t => t.startsWith('REJECTED'))).toBe(true)
    expect(yellow.some(t => t.startsWith('ABORTED'))).toBe(true)
    expect(yellow.some(t => t.startsWith('● not accepted'))).toBe(true)

    // (3) Briefs: without receipt (yellow from 20 min), fresh without receipt (not yellow), with receipt, with result
    expect(all).toContain('MAC · BRIEFS, LAST 48 H (5)')
    expect(lineWith(/^Brief\s+Acc\.\s+Result$/)).toBeDefined()
    expect(lineWith(/^5 A2\.03 without.*?\s+no\s+waiting since 11:27 \(30 min\)$/)).toBeDefined()
    expect(lineWith(/^6 freshly sent\s+no\s+waiting since 11:47 \(10 min\)$/)).toBeDefined()
    expect(lineWith(/^4 V-19 stage 1a.*?\s+11:09\s+waiting since 11:07 \(50 min\)$/)).toBeDefined()
    expect(lineWith(/^3 A2\.04 started.*?\s+09:59\s+DONE$/)).toBeDefined()
    expect(lineWith(/^2 A2\.05 via the.*?\s+no\s+withdrawn 09:27$/)).toBeDefined()
    expect(all).not.toContain('far too old')
    expect(all).not.toContain('2 withdrawn (A2.05')
    expect(yellow).toContain('waiting since 11:27 (30 min)')
    expect(yellow).not.toContain('waiting since 11:47 (10 min)')
    expect(yellow).not.toContain('waiting since 11:07 (50 min)')
    expect(all).toContain('Mailbox local, as of 11:47 (fetched by the lead)')

    // (3b) Questions from the Mac: open ones yellow, answered ones not
    expect(all).toContain('MAC · QUESTIONS WITHOUT ANSWER (1)')
    expect(yellow).toContain('● 11:17 4: please sign off — manual start')
    expect(all).not.toContain('4: format points')

    // (4) Branches: not fetched at the top, named and missing, service branches not
    expect(all).toContain('MAC · BRANCHES (5)')
    expect(lineWith(/^Branch\s+Commit$/)).toBeDefined()
    const branches = zs.slice(zs.findIndex(z => /^Branch\s+Commit$/.test(z.t)) + 1, zs.findIndex(z => /^Branch\s+Commit$/.test(z.t)) + 6).map(z => z.t)
    expect(branches.map(z => z.split(/\s{2,}/)[0])).toEqual(['mac/new-x', 'mac/v19-1a', 'builder/k8b', 'builder/a2-04', 'mac/b1-01'])
    expect(branches[0]).toMatch(/6666666 · not fetched$/)
    expect(branches[3]).toMatch(/not on GitHub$/)
    expect(branches[4]).toMatch(/11-20 09:57$/)
    expect(all).not.toMatch(/^mac\/(result|post)\s/m)

    // DONE: the last 5 finished, newest first
    const end = zs.slice(zs.findIndex(z => z.t.startsWith('MAC · LAST REMOTE RUNS')))
    expect(end.slice(2, 7).map(z => z.t.split(/\s+/)[0])).toEqual(['rej-1', 'red-1', 'green-1', 'abort-1', 'old-1'])
    expect(all).not.toContain('old-2')
    await ui.unmount()
  }
})

test('Mac: no table line wider than the panel, "waiting since … (n min)" fully readable from 52 characters', async ($, on) => {
  await board($, on, () => macOut(NOW))
  for (const w of [45, 52, 60] as const) {
    const { ui, zs } = await draw($, w)
    expect(zs.filter(z => z.table && len(z.t) > w).map(z => z.t)).toEqual([])
    if (w >= 52) {
      expect(zs.some(z => z.table && z.t.endsWith('waiting since 11:07 (50 min)'))).toBe(true)
      expect(zs.some(z => z.table && z.t.endsWith('● not accepted, 8 min'))).toBe(true)
    }
    await ui.unmount()
  }
})

test('Mac: service missing → grey "service not set up"', async ($, on) => {
  let kind: MacFake = { net: 'ok', fetch: 'same', noResult: true }
  const { clock } = await board($, on, () => macOut(NOW, kind))
  let z = await draw($, 60)
  expect(grey(z.tree)).toContain('● service not set up (no mac/result here)')
  expect(z.all).not.toContain('service alive')
  expect(z.all).not.toContain('MAC · LAST REMOTE RUNS')
  await z.ui.unmount()

  // mac/result present, but no slot.md
  kind = { net: 'ok', fetch: 'same', noSlot: true }
  await clock.advance(20000)
  z = await draw($, 60)
  expect(grey(z.tree)).toContain('● service not set up (no slot.md)')
  await z.ui.unmount()
})

test('Mac: GitHub at most every 90 s, errors yellow, next attempt only on the next network tick', async ($, on) => {
  let kind: MacFake = { net: 'error' }
  const { world, clock } = await board($, on, () => macOut(NOW, kind))
  // first tick: network due, fails
  expect(world.calls.map(a => a.net)).toEqual(['1'])
  let z = await draw($, 60)
  expect(color(z.tree, 'warning').some(t => t.startsWith('GitHub unreachable: fatal: unable to access'))).toBe(true)
  expect(z.all).toContain('next attempt in at most 90 s · branches as of never')
  await z.ui.unmount()

  // 20 s, 40 s, 60 s, 80 s: local only (no retrying in a loop)
  for (let i = 0; i < 4; i++) await clock.advance(20000)
  expect(world.calls.map(a => a.net)).toEqual(['1', '0', '0', '0', '0'])
  // 100 s: network again, this time it works; afterwards the query gets the branches on standard input
  kind = { net: 'ok', fetch: 'error' }
  await clock.advance(20000)
  expect(world.calls.map(a => a.net)).toEqual(['1', '0', '0', '0', '0', '1'])
  z = await draw($, 60)
  expect(z.all).not.toContain('GitHub unreachable')
  // Fetch failed (lock): yellow, the board keeps showing the local state
  expect(color(z.tree, 'warning').some(t => t.startsWith('mac/result not fetched (11:57): error: cannot lock ref'))).toBe(true)
  await z.ui.unmount()
  kind = {}
  await clock.advance(20000)
  const last = world.calls[world.calls.length - 1]
  expect(last?.net).toBe('0')
  expect(last?.stdin).toContain(`${sha('a')}\tcheck/green-1\n`)
  // without network lines the branches read last stay
  z = await draw($, 60)
  expect(z.all).toContain('MAC · REMOTE RUNS OPEN (6)')
  await z.ui.unmount()
})

test('Mac parsing: mail assignment, result words, branches', () => {
  const t = parseMac(macOut(NOW))
  const m: PipelineMacState = {
    ...t,
    net: { attempt: 1, time: NOW, refs: t.refs, error: '', fetch: 'same', fetchText: '', fetchTime: NOW },
    error: '',
  }
  expect(t.lsRemote).toEqual({ ok: true, text: '' })
  expect(t.fetch?.kind).toBe('same')
  expect(t.message).toHaveLength(3)
  expect(t.named).toEqual({ b3: ['builder/k8b', 'builder/a2-04'] })

  const a = briefs(m)
  expect(a.map(x => x.id)).toEqual(['b6', 'b5', 'b4', 'b3', 'b2'])
  expect(a.find(x => x.id === 'b4')?.accepted).toBe(NOW - 48 * 60)
  expect(a.find(x => x.id === 'b3')?.result).toBe('RESULT: DONE · commit abc1234 · run green')
  expect(a.find(x => x.id === 'b2')?.withdrawn).toBe(NOW - 150 * 60)
  // Addendum (kind brief, Reply-to ≠ -, without "withdrawn") stays a line of its own; the newest answer counts
  const addendum = parseMac(
    [
      ['Z', String(NOW), '+0100'],
      ['PO', 'to-mac', 'b1', 'brief', '-', String(NOW - 600), 'Brief 1: x', ''],
      ['PO', 'to-mac', 'b1n', 'brief', 'b1', String(NOW - 500), 'Addendum 1: y', ''],
      ['PO', 'to-pc', 'e1', 'answer', 'b1', String(NOW - 300), 'a', 'RESULT: PARTIAL · first'],
      ['PO', 'to-pc', 'e2', 'answer', 'b1', String(NOW - 200), 'b', 'RESULT: DONE · then'],
      ['PO', 'to-pc', 'm1', 'notice', 'b1', String(NOW - 100), 'started', 'RESULT: RED · not an answer'],
      ['PO', 'to-pc', 'q9', 'question', '-', String(NOW - 90), 'only receipted', ''],
      ['PO', 'to-mac', 'r9', 'receipt', 'q9', String(NOW - 80), 'accepted', ''],
    ]
      .map(r => r.join(T))
      .join('\n'),
  )
  const an = briefs(addendum)
  expect(an.map(x => [x.id, x.result, x.answers])).toEqual([
    ['b1n', '', 0],
    ['b1', 'RESULT: DONE · then', 2],
  ])
  // a receipt from the lead does not answer a question
  expect(openQuestions(addendum).map(f => f.id)).toEqual(['q9'])
  expect(openQuestions(m).map(f => f.id)).toEqual(['q1'])

  expect(resultWord('RESULT: GREEN · targeted 3/3')).toBe('GREEN')
  expect(resultWord('RESULT: REJECTED · x')).toBe('REJECTED')
  expect(resultWord('RESULT: DONE')).toBe('')
  expect(resultColor('GREEN')).toBe('success')
  expect(resultColor('RED')).toBe('error')
  expect(resultColor('REJECTED')).toBe('warning')
  expect(resultColor('ABORTED')).toBe('warning')
  expect(markClock('accepted 2025-11-29 12:18:16 · commit 5316 · 2 files')).toBe('12:18')
  expect(markClock('accepted')).toBe('yes')
  expect(shortSubject('Brief 3: A2.04 started imports')).toBe('3 A2.04 started imports')
  expect(shortSubject('Addendum 9: build error first')).toBe('9 Addendum: build error first')

  expect(remoteOpen(m).find(f => f.id === 'rej-1')).toMatchObject({ since: 0, hasMark: false })
  expect(remoteDone(m).map(l => l.id)).toEqual(['rej-1', 'red-1', 'green-1', 'abort-1', 'old-1'])
  const z = macBranches(m, 3)
  expect(z.rows.map(r => r.name)).toEqual(['mac/new-x', 'mac/v19-1a', 'builder/k8b'])
  expect(z.more).toBe(2)
  // mailbox missing
  expect(parseMac('PF\tmissing').postExists).toBe(false)
})

test('Mac: every brief of the last 48 h is a line of its own (no upper limit)', async ($, on) => {
  // all receipted: an upper limit "newest 8 + without receipt" would hide some here
  const more = Array.from({ length: 12 }, (_, i) => [
    ['PO', 'to-mac', `x${i}`, 'brief', '-', String(NOW - (300 + i * 60) * 60), `Brief ${20 + i}: note ${i}`, ''].join(T),
    ['PO', 'to-pc', `qx${i}`, 'receipt', `x${i}`, String(NOW - (299 + i * 60) * 60), 'accepted', 'accepted'].join(T),
  ]).flat()
  await board($, on, () => [macOut(NOW), ...more].join('\n'))
  const { ui, zs, all } = await draw($, 60)
  expect(all).toContain('MAC · BRIEFS, LAST 48 H (17)')
  const head = zs.findIndex(z => /^Brief\s+Acc\.\s+Result$/.test(z.t))
  expect(zs.slice(head + 1, head + 18).filter(z => z.table).length).toBe(17)
  // receipt from the previous day: only the date in the narrow column, not "11-21 …"
  expect(zs.find(z => z.t.startsWith('31 note 11'))).toMatchObject({ t: expect.stringMatching(/^31 note 11\s+11-21\s+waiting since 11-21 /) })
  expect(all).not.toContain('hidden')
  await ui.unmount()
})
