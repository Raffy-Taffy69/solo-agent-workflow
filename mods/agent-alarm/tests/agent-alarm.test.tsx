import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'

import { newClosings, readSituation, shortFrom, stuckText, verdict } from '../hooks/logic'
import type { Situation } from '../hooks/logic'

const MIN = 60_000
const NOW = Date.parse('2025-11-22T12:00:00.000Z')
const S = (ms: number) => String(Math.floor(ms / 1000))

const output = (lineV12b: string, extra = '') =>
  [
    'D\t2025-11-22',
    `R\tbuilder\t2025-11-22-v12b.md\t${S(NOW - 60 * MIN)}\t${lineV12b}`,
    `R\treviewer\t2025-11-22-v14-15.md\t${S(NOW - 90 * MIN)}\tVERDICT: APPROVE WITH CONDITIONS`,
    `R\tarchitect\t2025-11-22-v12-cut.md\t${S(NOW - 90 * MIN)}\tCUT: buildable`,
    'W\tlead-k8\t/srv/user/code/wt-lead-k7/app',
    'N\t4711\t/srv/user/code/wt-lead-k7/app',
    'T\t/srv/user/code/project\tmain',
    'T\t/srv/user/code/project-wt-v12b\tbuilder/v12b',
    'T\t/srv/user/code/project-wt-a2-05\tbuilder/v13',
    extra,
  ].join('\n')

test('script output is read', () => {
  const s = readSituation(output('RESULT: PARTIAL'))
  expect(s.today).toBe('2025-11-22')
  expect(s.reports.length).toBe(3)
  expect(s.slots).toEqual([{ run: 'lead-k8', tree: '/srv/user/code/wt-lead-k7/app' }])
  expect(s.trees.length).toBe(3)
})

test('first look only remembers; afterwards a new or changed first line with RESULT/VERDICT is reported', () => {
  const before = readSituation(output('RESULT: PARTIAL · run open'))
  const first = newClosings(null, before.reports)
  expect(first.notices).toEqual([])
  const after = readSituation(output('RESULT: DONE · run green'))
  expect(newClosings(first.seen, after.reports).notices).toEqual(['builder v12b: RESULT: DONE · run green'])
  // Other beginnings (interim status) report nothing; CUT: stayed the same here, so it reports nothing either.
  const interim = readSituation(output('**Interim status**'))
  expect(newClosings(first.seen, interim.reports).notices).toEqual([])
})

test('short name from the description', () => {
  expect(shortFrom('Build V-12b')).toBe('v12b')
  expect(shortFrom('Check B1.01b')).toBe('b1-01b')
  expect(shortFrom('Check B12.34b')).toBe('b12-34b')
  expect(shortFrom('Follow-up A2.01c, then V-07')).toBe('a2-01c')
  expect(shortFrom('Batch run K-8')).toBeUndefined()
})

const agent = (description: string, startedAgo: number, type = 'builder') => ({
  id: 'a1', type, description, startTime: NOW - startedAgo,
})

test('stuck rule: each condition on its own', () => {
  const s: Situation = readSituation(output('RESULT: PARTIAL'))
  // report 60 min old, no slot, no node in the tree → stuck
  const v = verdict(agent('Build V-12b', 120 * MIN), s, NOW)
  expect(v.kind).toBe('stuck')
  if (v.kind === 'stuck') expect(v.silentMin).toBe(60)
  // younger than 45 min → alive
  expect(verdict(agent('Build V-12b', 120 * MIN), s, NOW - 20 * MIN).kind).toBe('alive')
  // test slot with its id → alive
  const withSlot = readSituation(output('RESULT: PARTIAL', 'W\tbuilder-v12b\t/srv/user/code/project-wt-v12b/app'))
  expect(verdict(agent('Build V-12b', 120 * MIN), withSlot, NOW).kind).toBe('alive')
  // waiting in the test-slot queue → alive
  const inQueue = readSituation(output('RESULT: PARTIAL', 'W\tbuilder-v12b\t'))
  expect(verdict(agent('Build V-12b', 120 * MIN), inQueue, NOW).kind).toBe('alive')
  // node process in its tree → alive
  const withNode = readSituation(output('RESULT: PARTIAL', 'N\t99\t/srv/user/code/project-wt-v12b/app'))
  expect(verdict(agent('Build V-12b', 120 * MIN), withNode, NOW).kind).toBe('alive')
  // a similar tree name does not count
  const other = readSituation(output('RESULT: PARTIAL', 'N\t99\t/srv/user/code/project-wt-v12bx/app'))
  expect(verdict(agent('Build V-12b', 120 * MIN), other, NOW).kind).toBe('stuck')
  // without a report the start counts
  expect(verdict(agent('Build V-13', 30 * MIN), s, NOW).kind).toBe('alive')
  expect(verdict(agent('Build V-13', 50 * MIN), s, NOW).kind).toBe('stuck')
  // no short name or no tree → no verdict
  expect(verdict(agent('Main buttons', 300 * MIN, 'consultant'), s, NOW).kind).toBe('unclear')
  expect(verdict(agent('Build V-99', 300 * MIN), s, NOW).kind).toBe('unclear')
})

function world(on: On, texts: string[], agents: Partial<AgentInfo>[]) {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/srv/user' })
  const toasts: string[] = []
  const sounds: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    if (e.argv[0]?.endsWith('sound.sh')) {
      sounds.push(e.argv[1] ?? '')
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const stdout = texts.length > 1 ? texts.shift()! : texts[0]!
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('agent.list', () => ({ value: agents as AgentInfo[] }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { clock, toasts, sounds }
}

test('a finished report: notice and sound, not on the first look', async ($, on) => {
  const { clock, toasts, sounds } = world(on, [output('RESULT: PARTIAL'), output('RESULT: DONE')], [])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(toasts).toEqual([])
  await clock.advance(30_000)
  expect(toasts).toEqual(['builder v12b: RESULT: DONE'])
  expect(sounds).toEqual(['Windows Notify System Generic.wav'])
})

test('stuck: one notice per agent and hour', async ($, on) => {
  const running = { id: 'a1', type: 'builder', description: 'Build V-12b', status: 'running' as const, startTime: NOW - 120 * MIN }
  const { clock, toasts } = world(on, [output('RESULT: PARTIAL')], [running])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('builder v12b is probably stuck')
  await clock.advance(30 * MIN)
  expect(toasts.length).toBe(1)
  await clock.advance(31 * MIN)
  expect(toasts.length).toBe(2)
})

// ---- Added later ----

test('CUT: and DECISION: count as closing lines', () => {
  const before = readSituation(output('RESULT: PARTIAL'))
  const first = newClosings(null, before.reports)
  const after = readSituation(
    output(
      'RESULT: PARTIAL',
      `R\tconsultant\t2025-11-22-main-buttons.md\t${S(NOW)}\tDECISION: two buttons`,
    ).replace('CUT: buildable', 'CUT: buildable in two parts'),
  )
  expect(newClosings(first.seen, after.reports).notices).toEqual([
    'architect v12-cut: CUT: buildable in two parts',
    'consultant main-buttons: DECISION: two buttons',
  ])
  // Only with the colon directly after it; a different word at the start reports nothing.
  const other = readSituation(output('RESULT: PARTIAL').replace('CUT: buildable', 'CUTOVER: open'))
  expect(newClosings(first.seen, other.reports).notices).toEqual([])
})

test('stuck rule: last model request (lastRequest.at) must be ≥ 45 min ago; if missing, the condition is dropped', () => {
  const s: Situation = readSituation(output('RESULT: PARTIAL'))
  const withReq = (ago: number) => ({ ...agent('Build V-12b', 120 * MIN), lastRequest: { at: NOW - ago } })
  // request 10 min ago → alive, although all other conditions say "stuck"
  const fresh = verdict(withReq(10 * MIN), s, NOW)
  expect(fresh).toEqual({ kind: 'alive', reason: 'model request younger than 45 min' })
  // request 50 min ago → stuck, the notice names the request
  const old = verdict(withReq(50 * MIN), s, NOW)
  expect(old.kind).toBe('stuck')
  if (old.kind === 'stuck') {
    expect(old.requestMin).toBe(50)
    expect(stuckText('builder', old)).toContain('last model request 50 min ago')
  }
  // without lastRequest → stuck (condition dropped), notice without request
  const without = verdict(agent('Build V-12b', 120 * MIN), s, NOW)
  expect(without.kind).toBe('stuck')
  if (without.kind === 'stuck') expect(stuckText('builder', without).includes('model request')).toBe(false)
})

test('stuck: a fresh model request according to agent.list prevents the notice', async ($, on) => {
  const running = {
    id: 'a1', type: 'builder', description: 'Build V-12b', status: 'running' as const,
    startTime: NOW - 120 * MIN, lastRequest: { at: NOW - 5 * MIN, model: 'claude-opus-5-5' },
  }
  const { clock, toasts } = world(on, [output('RESULT: PARTIAL')], [running])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(toasts).toEqual([])
})
