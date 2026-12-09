// decision-box: counts the tasks in the project plan that wait for the owner
// (`waiting.kind == "owner"` or `signoff.state == "open"`) and shows above the input
// "◆ n waiting for you · /signoff" (no line at 0). /signoff lists them and asks
// Claude to present them as a choice menu. Reads only plan/tasks.json, changes nothing.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { DecisionBoxItem } from '../types'
import { PROJECT_REL } from './config'
import { bandLine, brief, list, waitingItems } from './logic'

const TICK = 60 * 1000

const itemsAtom = atom({ plugin: 'decision-box', key: 'items' } as const, null as DecisionBoxItem[] | null)

// Re-reads the plan only if it changed since the last read (modification time);
// a large plan file is therefore not parsed on every tick. On error the old state stays.
async function readPlan($: EngineInterface, path: string, last: number, force: boolean): Promise<number> {
  try {
    const { mtimeMs } = await $.fs.stat(path)
    if (!force && mtimeMs === last) return last
    const text = await $.fs.read(path)
    if (typeof text !== 'string') return last
    const items = waitingItems(JSON.parse(text))
    await update($, itemsAtom, () => items)
    return mtimeMs
  } catch {
    return last
  }
}

export const register: Register = on => {
  let plan = ''
  let last = -1

  on('session.start', async ($, e, next) => {
    const home = (await $.env.get('HOME')) ?? ''
    plan = `${home}/${PROJECT_REL}/plan/tasks.json`
    await $.command.register({
      name: 'signoff',
      description: 'Shows what waits for your decision and lets Claude present it as a choice menu',
    })
    last = await readPlan($, plan, last, false)
    $.clock.every(TICK, async () => {
      last = await readPlan($, plan, last, false)
    })
    return next(e)
  })

  on('command.run', { command: 'signoff' }, async $ => {
    last = await readPlan($, plan, last, true)
    const items = await read($, itemsAtom)
    if (items === null) return { text: `Plan not readable: ${plan}` }
    if (items.length === 0) return { text: 'Nothing is waiting for you.' }
    // Submitting directly from the command is refused by the host (it would wait for the turn
    // the command holds); a timer afterwards queues the brief as soon as the session is free.
    const text = brief(items)
    $.clock.after(100, () => void $.prompt.submit({ text }))
    return { text: list(items) }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const items = await read($, itemsAtom)
    if (e.props.hasSurvey || items === null || items.length === 0) return next(e)
    // Whatever is drawn below goes under our own line, never pushed out.
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Text color="warning">{bandLine(items.length)}</Text>
        {below}
      </Box>
    )
  })
}
