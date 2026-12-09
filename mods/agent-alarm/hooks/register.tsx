// agent-alarm: notice and Windows sound as soon as a report in work/<agent>/<today>-*.md
// appears or its first line changes and starts with RESULT:, VERDICT:, CUT: or
// DECISION:.
// Plus "stuck" by a fixed rule (see logic.ts, verdict): at most one notice per agent
// and hour. Reads only (files, /proc, git worktree list), changes and stops nothing.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentAlarmSeen } from '../types'
import { PROJECT_REL, TEST_SLOT_REL } from './config'
import { AGENTS, STUCK_INTERVAL_MS, newClosings, readSituation, script, stuckText, verdict } from './logic'

const TICK = 30 * 1000
const SOUND = 'Windows Notify System Generic.wav'

// Kept in the session state so that reloading the mod does not report everything again.
const seenAtom = atom({ plugin: 'agent-alarm', key: 'seen' } as const, null as AgentAlarmSeen | null)
const stuckAtom = atom({ plugin: 'agent-alarm', key: 'stuckReported' } as const, {} as Record<string, number>)

function ring($: EngineInterface, home: string) {
  if (home) void $.process.run([`${home}/.claude/sound.sh`, SOUND]).catch(() => undefined)
}

async function look($: EngineInterface, home: string) {
  const project = `${home}/${PROJECT_REL}`
  const out = await $.process.run(['bash', '-c', script(project, `${home}/${TEST_SLOT_REL}`)], { timeoutMs: 15_000 })
  const s = readSituation(out.stdout ?? '')
  if (s.today === '') return

  // 1) Finished reports
  const before = await read($, seenAtom)
  const { notices, seen } = newClosings(before, s.reports)
  await update($, seenAtom, () => seen)
  for (const n of notices) $.ui.toast(n, { timeoutMs: 10_000 })
  if (notices.length > 0) ring($, home)

  // 2) Is a running agent stuck?
  const agents = (await $.agent.list()).filter(
    a => (a.status === 'running' || a.status === 'waiting') && (AGENTS as readonly string[]).includes(a.type),
  )
  if (agents.length === 0) return
  const now = await $.clock.now()
  const reported = { ...(await read($, stuckAtom)) }
  let changed = false
  for (const a of agents) {
    const v = verdict(a, s, now)
    if (v.kind !== 'stuck') continue
    if (now - (reported[a.id] ?? 0) < STUCK_INTERVAL_MS) continue
    reported[a.id] = now
    changed = true
    $.ui.toast(stuckText(a.type, v), { timeoutMs: 15_000 })
  }
  if (changed) {
    await update($, stuckAtom, () => reported)
    ring($, home)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const home = (await $.env.get('HOME')) ?? ''
    let running = false
    const tick = async () => {
      if (running || !home) return
      running = true
      try {
        await look($, home)
      } catch {
        // Look failed: leave the old state, the next tick tries again.
      } finally {
        running = false
      }
    }
    void tick()
    $.clock.every(TICK, () => void tick())
    return next(e)
  })
}
