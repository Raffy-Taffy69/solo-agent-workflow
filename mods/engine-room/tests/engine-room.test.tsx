// Engine room: status line from a simulated status, /engine in detail, warning above
// 85%, /engine cleanup only when the owner types it and only for listed orphans.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

const T = '\t'
const STATUS_CALM = [
  `W${T}48065296${T}23781324`,
  `M${T}9808500${T}16380000`,
  `P${T}200`,
  `N${T}2`,
  `S${T}slot-1${T}lead-k8${T}52001${T}1${T}/srv/user/code/wt-lead-k7/app${T}1763808042`,
  `X${T}31001${T}/srv/user/code/project/app${T}${T}8131${T}31000`,
  `Z${T}1763809260`,
].join('\n')

const STATUS_TIGHT = [
  `W${T}48065296${T}4000000`,
  `P${T}000`,
  `N${T}2`,
  `S${T}slot-1${T}lead-k8${T}52001${T}1${T}/srv/user/code/wt-lead-k7/app${T}1763808042`,
  `S${T}slot-2${T}builder-v12b${T}52002${T}0${T}/srv/user/code/project-wt-v12b/app${T}1763806112`,
  `X${T}31001${T}/srv/user/code/project/app${T}${T}8131${T}31000`,
  `X${T}4100001${T}/srv/user/code/project-wt-v10/app (deleted)${T}deleted${T}9000${T}1`,
  `X${T}4100002${T}/srv/user/code/project-wt-v11/app${T}missing${T}600${T}1`,
  `Z${T}1763809260`,
].join('\n')

const world = async ($: Engine, on: On, status: string) => {
  const statusLines: (string | undefined)[] = []
  const toasts: string[] = []
  const calls: string[][] = []
  const clock = mock.clock(on, { now: 1763809260000 })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', (_, e) => {
    statusLines.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    calls.push([...e.argv.slice(3)])
    const stdout =
      e.argv[3] === 'engine-room-cleanup'
        ? e.argv.slice(4).map(p => (p === '4100001' ? `KILLED ${p} /srv/user/code/project-wt-v10/app (deleted)` : `ALIVE ${p} /x`)).join('\n')
        : status
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/srv/user/code/project', surface: 'terminal', isInteractive: true })
  return { statusLines, toasts, calls, clock }
}

const DISPLAY = { isFullscreen: false, columns: 120 }
const OWNER = { kind: 'composer' } as const
const PROGRAM = { kind: 'plugin', name: 'other-mod' } as const

const engine = async ($: Engine, args: string, origin: typeof OWNER | typeof PROGRAM = OWNER) =>
  (await $.command.run({ command: 'engine', args, origin, presentation: DISPLAY })).text ?? ''

test('status line shows only fields with a source', async ($, on) => {
  const w = await world($, on, STATUS_CALM)
  await engine($, '')
  const z = w.statusLines.at(-1) ?? ''
  // (48065296 − 23781324) kB = 23.2 GB of 45.8 GB, 51%
  expect(z).toBe('Engine · Windows 23.2/45.8 GB (51%) · WSL free 9.4 GB · 3100 up · test slots 1/2 · orphans 0')
  expect(w.toasts).toEqual([])
})

test('without PowerShell and meminfo answers the fields are left out', async ($, on) => {
  const w = await world($, on, `P${T}000\nN${T}2\nZ${T}1`)
  await engine($, '')
  expect(w.statusLines.at(-1)).toBe('Engine · 3100 down · test slots 0/2 · orphans 0')
})

test('above 85% of the limit a warning comes once', async ($, on) => {
  const w = await world($, on, STATUS_TIGHT)
  await engine($, '')
  await engine($, '')
  expect(w.toasts).toHaveLength(1)
  expect(w.toasts[0]).toContain('92%')
  expect(w.statusLines.at(-1)).toContain('orphans 2 · /engine')
})

test('/engine shows PIDs, tree and orphans in detail', async ($, on) => {
  await world($, on, STATUS_TIGHT)
  const text = await engine($, '')
  expect(text).toContain('Windows commit charge: 42.0 of 45.8 GB (92% of the limit)')
  expect(text).toContain('Dev server 3100: not reachable')
  expect(text).toContain('Test slots: 2 of 2 busy')
  expect(text).toContain('slot-2 · builder-v12b')
  expect(text).toContain('NOT running any more')
  expect(text).toContain('pid 4100001')
  expect(text).toContain('ORPHAN (tree deleted)')
  expect(text).toContain('ORPHAN (tree missing)')
  expect(text).toContain('kill 4100001 4100002')
})

test('/engine cleanup stops only listed orphans and reports the result', async ($, on) => {
  const w = await world($, on, STATUS_TIGHT)
  await engine($, '')
  const text = await engine($, 'cleanup')
  const kill = w.calls.find(a => a[0] === 'engine-room-cleanup')
  expect(kill).toEqual(['engine-room-cleanup', '4100001', '4100002'])
  expect(text).toContain('Stopped (kill): 1')
  expect(text).toContain('pid 4100001')
  expect(text).toContain('pid 4100002: no longer an orphan')
  expect(text).not.toContain('31001')
})

test('/engine cleanup from a program stops nothing', async ($, on) => {
  const w = await world($, on, STATUS_TIGHT)
  await engine($, '')
  expect(await engine($, 'cleanup', PROGRAM)).toContain('only works when the owner')
  expect(w.calls.some(a => a[0] === 'engine-room-cleanup')).toBe(false)
})

test('/engine cleanup without orphans stops nothing', async ($, on) => {
  const w = await world($, on, STATUS_CALM)
  await engine($, '')
  expect(await engine($, 'cleanup')).toContain('nothing stopped')
  expect(w.calls.some(a => a[0] === 'engine-room-cleanup')).toBe(false)
})

test('the status line is queried every 60 s, not more often', async ($, on) => {
  const w = await world($, on, STATUS_CALM)
  await w.clock.settle()
  const status = () => w.calls.filter(a => a[0] === 'engine-room-status').length
  expect(status()).toBe(1)
  await w.clock.advance(59_000)
  expect(status()).toBe(1)
  await w.clock.advance(1_000)
  expect(status()).toBe(2)
  expect(w.statusLines.at(-1)).toContain('3100 up')
})
