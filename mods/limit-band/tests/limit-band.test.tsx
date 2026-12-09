import { expect, mock, test } from 'claude-code/testing'
import type { On, PromptSubmitInput, SessionRateLimit } from 'claude-code'

import {
  cleanUp, handoverPath, legacyHandover, newThresholds, timeLeft, windowName,
} from '../hooks/logic'

const BAND = {
  plugin: 'limit-band',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const IN_THREE_DAYS = '2025-11-25T12:00:00.000Z'
const NOW = Date.parse('2025-11-22T08:00:00.000Z')

// The world under the mod: clock, store, environment, working directory, usage, notices.
function world(on: On, rateLimits: SessionRateLimit[] = [], legacyStore?: string) {
  mock.clock(on, { now: NOW })
  mock.store(on)
  mock.env(on, { HOME: '/srv/user' })
  const toasts: string[] = []
  const prompts: PromptSubmitInput[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/project' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000 }, rateLimits } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('fs.list', () => ({
    value: legacyStore === undefined ? [] : [{ name: 'context-guard_inline-abc.json', kind: 'file', size: 1, mtimeMs: 0, isLink: false }],
  }))
  on('fs.read', () => ({ value: legacyStore ?? '' }))
  on('prompt.submit', (_, e) => {
    prompts.push(e)
    return { text: e.text, ...(e.context ? { context: e.context } : {}) }
  })
  return { toasts, prompts }
}

test('window names are translated, none is built in', () => {
  expect(windowName('seven_day')).toBe('7 days')
  expect(windowName('seven_day_opus')).toBe('7 days Opus')
  expect(windowName('five_hour')).toBe('5 hours')
  expect(windowName('spend_limit')).toBe('spend limit')
  expect(windowName('new_thing')).toBe('new thing')
})

test('thresholds: report the highest, remember all, forget after the reset', () => {
  const w = { kind: 'seven_day', percent: 92, resetsAt: IN_THREE_DAYS }
  const first = newThresholds([w], new Set())
  expect(first.report.map(m => m.threshold)).toEqual([90])
  expect(first.remember.length).toBe(2)
  expect(newThresholds([w], new Set(first.remember)).report).toEqual([])
  expect(cleanUp(first.remember, Date.parse('2025-11-26T00:00:00.000Z'))).toEqual([])
  expect(cleanUp(first.remember, NOW).length).toBe(2)
})

test('time left and handover path', () => {
  expect(timeLeft(IN_THREE_DAYS, NOW)).toBe('3 d 4 h')
  expect(timeLeft(undefined, NOW)).toBe('')
  expect(handoverPath('/srv/user', '/srv/user/code/X', NOW)).toBe('/srv/user/.claude/handovers/srv-user-code-X-202511220800.md')
})

test('read an old handover from the store of the context-guard', () => {
  const text = JSON.stringify({ 'handover:/p': { path: '/u.md', written: true } })
  expect(legacyHandover(text, '/p')).toEqual({ path: '/u.md', written: true })
  expect(legacyHandover(text, '/other')).toBeUndefined()
  expect(legacyHandover('broken', '/p')).toBeUndefined()
})

test('only reported windows in the band, notice at 80% exactly once', async ($, on) => {
  const limits = [{ kind: 'seven_day', percentUsed: 81, resetsAt: IN_THREE_DAYS }]
  const { toasts } = world(on)
  await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
  await $.session.measure({ context: { tokens: 120_000, window: 1_000_000 }, rateLimits: limits, changed: ['context', 'rateLimits'] })
  await $.session.measure({ context: { tokens: 121_000, window: 1_000_000 }, rateLimits: [{ ...limits[0]!, percentUsed: 82 }], changed: ['rateLimits'] })
  expect(toasts.filter(t => t.includes('Usage limit')).length).toBe(1)
  expect(toasts[0]).toContain('7 days: 81%')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Text', text: /7 days/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /hours/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /121k \/ 250k to handover/ })).toBeDefined()
    await ui.unmount()
  }
})

test('from 250k the next input gets the handover brief', async ($, on) => {
  const { prompts, toasts } = world(on)
  await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
  await $.session.measure({ context: { tokens: 260_000, window: 1_000_000 }, rateLimits: [], changed: ['context'] })
  expect(toasts.some(t => t.includes('handover due'))).toBe(true)
  await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } })
  const ctx = prompts.at(-1)?.context?.join('\n') ?? ''
  expect(ctx).toContain('Then use the Write tool to write a handover to /srv/user/.claude/handovers/project-')
})

test('an open handover from the older context-guard is taken over', async ($, on) => {
  const legacy = JSON.stringify({ 'handover:/project': { path: '/srv/user/.claude/handovers/x.md', written: true } })
  const { prompts } = world(on, [], legacy)
  await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'hello', wait: false, origin: { kind: 'composer' } })
  expect(prompts.at(-1)?.context?.join('\n') ?? '').toContain('First read the handover /srv/user/.claude/handovers/x.md')
  // Once read, it is done: the next input stays without a notice.
  await $.prompt.submit({ text: 'and on', wait: false, origin: { kind: 'composer' } })
  expect(prompts.at(-1)?.context ?? []).toEqual([])
})
