// limit-band: band above the input with two lines.
// 1) Context fill up to the handover threshold (taken over from the older context-guard, same
//    behaviour): from 250k tokens Claude gets, with the next input, the brief to write a
//    handover; after /clear Claude gets, with the first input, the brief to read it.
// 2) The usage limits the account reports in `$.session.usage().rateLimits` — only these,
//    no window built in. Notice when 80% and 90% are crossed, once per window and
//    threshold (remembered in $.store, so a restart does not report again).
// Reads only; writes only to its own store, and Claude writes the handover itself.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import type { LimitBandFill, LimitBandWindow } from '../types'
import {
  THRESHOLD, cleanUp, colorFor, handoverPath, k, legacyHandover, newThresholds,
  timeLeft, windowName,
} from './logic'
import type { Open } from './logic'

const TICK = 60 * 1000

const fill = atom({ plugin: 'limit-band', key: 'fill' } as const, null)
const reported = atom({ plugin: 'limit-band', key: 'reported' } as const, false)
const windowsAtom = atom({ plugin: 'limit-band', key: 'windows' } as const, [] as LimitBandWindow[])
const nowAtom = atom({ plugin: 'limit-band', key: 'now' } as const, 0)

const key = (dir: string) => `handover:${dir}`
const legacyMark = (dir: string) => `legacy-adopted:${dir}`

const convert = (limits: readonly SessionRateLimit[]): LimitBandWindow[] =>
  limits.map(l => (l.resetsAt ? { kind: l.kind, percent: l.percentUsed, resetsAt: l.resetsAt } : { kind: l.kind, percent: l.percentUsed }))


// Open handover of this directory. If it is missing from our own store, the store of the
// older context-guard is checked once (file under ~/.claude/plugins/store/) and a handover
// open there is taken over. The mark records which old state we have already taken over;
// only a changed old entry is taken over again.
async function readOpen($: EngineInterface, home: string, dir: string): Promise<Open | undefined> {
  const own = (await $.store.get(key(dir))) as Open | undefined
  const legacy = await readLegacy($, home, dir)
  if (legacy === undefined) return own
  const mark = JSON.stringify(legacy)
  if ((await $.store.get(legacyMark(dir))) === mark) return own
  await $.store.set(legacyMark(dir), mark)
  if (own !== undefined) return own
  await $.store.set(key(dir), legacy)
  return legacy
}

async function readLegacy($: EngineInterface, home: string, dir: string): Promise<Open | undefined> {
  if (!home) return undefined
  try {
    const folder = `${home}/.claude/plugins/store`
    const files = await $.fs.list(folder)
    const file = files.find(d => d.kind === 'file' && /^context-guard_.*\.json$/.test(d.name))
    if (!file) return undefined
    const text = await $.fs.read(`${folder}/${file.name}`)
    return typeof text === 'string' ? legacyHandover(text, dir) : undefined
  } catch {
    return undefined
  }
}

async function checkLimits($: EngineInterface, limits: readonly SessionRateLimit[]) {
  const windows = convert(limits)
  await update($, windowsAtom, () => windows)
  if (windows.length === 0) return
  const now = await $.clock.now()
  const remembered = cleanUp(((await $.store.get('thresholds')) as string[] | undefined) ?? [], now)
  const { report, remember } = newThresholds(windows, new Set(remembered))
  if (remember.length > 0 || remembered.length > 0) await $.store.set('thresholds', [...remembered, ...remember])
  for (const { window: w, threshold } of report) {
    const rest = timeLeft(w.resetsAt, now)
    $.ui.toast(`Usage limit ${windowName(w.kind)}: ${w.percent}% used (over ${threshold}%)${rest ? ` · resets in ${rest}` : ''}`)
  }
}

async function setFill($: EngineInterface, tokens: number | undefined, window: number) {
  if (tokens === undefined) return
  const next: LimitBandFill = { tokens, window }
  await update($, fill, () => next)
  if (tokens >= THRESHOLD && !(await read($, reported))) {
    await update($, reported, () => true)
    $.ui.toast(`Context ${k(tokens)}: handover due — the next input triggers it`)
  }
}

export const register: Register = on => {
  let home = ''

  on('session.start', async ($, e, next) => {
    home = (await $.env.get('HOME')) ?? ''
    const refresh = async () => {
      try {
        const now = await $.clock.now()
        await update($, nowAtom, () => now)
        const usage = await $.session.usage()
        await checkLimits($, usage.rateLimits)
      } catch {
        // the next tick tries again
      }
    }
    await refresh()
    $.clock.every(TICK, () => void refresh())
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await setFill($, e.context.tokens, e.context.window)
    if (e.changed.includes('rateLimits')) await checkLimits($, e.rateLimits)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)
    const dir = await $.session.cwd()
    const open = await readOpen($, home, dir)
    const state = await read($, fill)

    // New conversation (after /clear or a restart) with a written handover:
    // have it read first, then release it.
    if (open?.written && (state === null || state.tokens < THRESHOLD / 2)) {
      await $.store.delete(key(dir))
      const notice =
        `Context guard: The previous conversation was ended because the context was full. ` +
        `First read the handover ${open.path} completely and continue exactly ` +
        `where it ends. Confirm to the owner in one sentence at which point you continue.`
      return next({ ...e, context: [...(e.context ?? []), notice] })
    }

    // Threshold crossed: request a handover.
    if (state !== null && state.tokens >= THRESHOLD && !open?.written) {
      const path = open?.path ?? handoverPath(home, dir, await $.clock.now())
      await $.store.set(key(dir), { path, written: false } satisfies Open)
      const brief =
        `Context guard: The context has reached ${k(state.tokens)} tokens (threshold ${k(THRESHOLD)}). ` +
        `First finish the input above if it is short; otherwise put it on hold. ` +
        `Then use the Write tool to write a handover to ${path}: goal of the session, ` +
        `what is done (with evidence: commits, files), what is open, the next concrete step, ` +
        `important decisions and questions from the owner, running background processes and relevant paths. ` +
        `Afterwards tell the owner in one sentence that they can now run /clear.`
      return next({ ...e, context: [...(e.context ?? []), brief] })
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // Notices when Claude has written the requested handover.
  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const r = await next(e)
    if (e.agentId) return r
    const dir = await $.session.cwd()
    const open = (await $.store.get(key(dir))) as Open | undefined
    if (open && !open.written && e.file_path === open.path) {
      await $.store.set(key(dir), { ...open, written: true } satisfies Open)
      $.ui.toast('Handover written — now /clear, then simply carry on')
    }
    return r
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await update($, fill, () => null)
      await update($, reported, () => false)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const state = await read($, fill)
    const windows = await read($, windowsAtom)
    if (e.props.hasSurvey || (state === null && windows.length === 0)) return next(e)
    const now = await read($, nowAtom)
    // Whatever is drawn below goes under our own lines, never pushed out.
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)

    let context = null
    if (state !== null) {
      const share = Math.min(1, state.tokens / THRESHOLD)
      const full = Math.round(share * 20)
      const bar = '█'.repeat(full) + '░'.repeat(20 - full)
      const color = share >= 1 ? 'error' : share >= 0.8 ? 'warning' : 'success'
      const percent = state.window ? Math.round((state.tokens / state.window) * 100) : 0
      context = (
        <Box>
          <Text dimColor>Context </Text>
          <Text color={color}>{bar}</Text>
          <Text dimColor>
            {' '}{k(state.tokens)} / {k(THRESHOLD)} to handover · {percent}% of {k(state.window)}
          </Text>
          {share >= 1 ? <Text color="error" bold> · handover due</Text> : null}
        </Box>
      )
    }

    const limits = windows.length === 0 ? null : (
      <Box>
        <Text dimColor>Usage </Text>
        {windows.map((w, i) => {
          const rest = now > 0 ? timeLeft(w.resetsAt, now) : ''
          const color = colorFor(w.percent)
          return (
            <Text>
              {i > 0 ? <Text dimColor> · </Text> : null}
              <Text dimColor>{windowName(w.kind)} </Text>
              {color ? <Text color={color} bold>{w.percent}%</Text> : <Text>{w.percent}%</Text>}
              {rest ? <Text dimColor> (resets in {rest})</Text> : null}
            </Text>
          )
        })}
      </Box>
    )

    return (
      <Box flexDirection="column">
        {context}
        {limits}
        {below}
      </Box>
    )
  })
}
