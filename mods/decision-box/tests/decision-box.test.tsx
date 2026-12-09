import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { cleanTitle, list, waitingItems } from '../hooks/logic'

const BAND = {
  plugin: 'decision-box',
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

const PRESENTATION = { isFullscreen: false, columns: 120 }

const PLAN = {
  tasks: [
    { nr: 'A2.04', title: '**Real device**', status: 'waiting', waiting: { kind: 'owner', short: 'phone measurement' } },
    { nr: 'A2.05', title: '**External security test** *(new on 2025-10-03, S9)*', status: 'waiting', waiting: { kind: 'owner', short: 'expense, before B1.01' } },
    { nr: 'V-12', title: 'Choose base design', status: 'open', signoff: { state: 'open' } },
    { nr: 'A2.03', title: 'Import tool', status: 'done', signoff: { state: 'approved' } },
    { nr: 'A2.02', title: 'Request', status: 'waiting', waiting: { kind: 'external', short: 'questionnaire' } },
    { nr: 'A1.01', title: 'Old', status: 'open' },
  ],
}

function world(on: On, plan: unknown) {
  const clock = mock.clock(on, { now: 0 })
  mock.env(on, { HOME: '/srv/user' })
  const read: string[] = []
  const prompts: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'signoff' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 1, isLink: false } }))
  on('fs.read', (_, e) => {
    read.push(e.path)
    return { value: JSON.stringify(plan) }
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })
  return { read, prompts, clock }
}

test('counting rule literally: waiting.kind owner or signoff.state open', () => {
  const p = waitingItems(PLAN)
  expect(p.map(x => x.nr)).toEqual(['A2.04', 'A2.05', 'V-12'])
  expect(p[2]?.short).toBe('for sign-off')
  expect(waitingItems({})).toEqual([])
})

test('title without Markdown and truncated', () => {
  expect(cleanTitle('**External security test** *(new on 2025-10-03, S9)*')).toBe('External security test')
  expect(cleanTitle('**Operations overview** — server class, memory')).toBe('Operations overview')
  expect(cleanTitle('x'.repeat(80)).length).toBe(60)
})

test('band shows the number, on every surface', async ($, on) => {
  const { read } = world(on, PLAN)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(read).toEqual(['/srv/user/code/project/plan/tasks.json'])
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /waiting for you/ }))?.text).toBe('◆ 3 waiting for you · /signoff')
    await ui.unmount()
  }
})

test('no line at 0', async ($, on) => {
  world(on, { tasks: [] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /waiting for you/ })).toBeUndefined()
  await ui.unmount()
})

test('/signoff lists and gives Claude the brief for the choice menu', async ($, on) => {
  const { prompts, clock } = world(on, PLAN)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'signoff', args: '', origin: { kind: 'composer' }, presentation: PRESENTATION })
  await clock.advance(200)
  expect(r.text).toBe(list(waitingItems(PLAN)))
  expect(r.text).toContain('A2.05 · External security test · expense, before B1.01')
  expect(prompts.length).toBe(1)
  expect(prompts[0]).toContain('AskUserQuestion')
  expect(prompts[0]).toContain('as a JPEG file, never as HTML')
})

test('/signoff at 0 sends no brief', async ($, on) => {
  const { prompts, clock } = world(on, { tasks: [] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(200)
  const r = await $.command.run({ command: 'signoff', args: '', origin: { kind: 'composer' }, presentation: PRESENTATION })
  expect(r.text).toBe('Nothing is waiting for you.')
  expect(prompts.length).toBe(0)
})
