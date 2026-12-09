// Pure rules of the decision-box, without access to $ — testable on their own.
import type { DecisionBoxItem } from '../types'
import { WAITING_ON_ME } from './config'

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

// Title from the plan without Markdown: bold, italic bracketed additions and code ticks go;
// after a dash there is usually extra detail, which is dropped.
export function cleanTitle(raw: string, max = 60): string {
  const t = raw
    .replace(/\s*\*\([^)]*\)\*/g, '')
    .replace(/[*`]/g, '')
    .split(' — ')[0]!
    .replace(/\s+/g, ' ')
    .trim()
  return truncate(t, max)
}

type Raw = {
  nr?: unknown
  title?: unknown
  status?: unknown
  waiting?: { kind?: unknown; short?: unknown } | null
  signoff?: { state?: unknown; title?: unknown } | null
}

// Counting rule: `waiting.kind == WAITING_ON_ME` (default "owner", hooks/config.ts) or `signoff.state == "open"`.
// The status of the task is not evaluated (it is shown in the list).
export function waitingItems(data: unknown): DecisionBoxItem[] {
  const tasks = (data as { tasks?: unknown })?.tasks
  if (!Array.isArray(tasks)) return []
  const items: DecisionBoxItem[] = []
  for (const a of tasks as Raw[]) {
    const waitsForOwner = a?.waiting?.kind === WAITING_ON_ME
    const signoff = a?.signoff?.state === 'open'
    if (!waitsForOwner && !signoff) continue
    const short = waitsForOwner && typeof a.waiting?.short === 'string' ? a.waiting.short : signoff ? 'for sign-off' : ''
    items.push({
      nr: String(a.nr ?? '?'),
      title: cleanTitle(String(a.title ?? '')),
      short: truncate(short, 90),
      status: String(a.status ?? ''),
      signoff,
    })
  }
  return items
}

export const bandLine = (n: number) => `◆ ${n} waiting for you · /signoff`

export function list(items: readonly DecisionBoxItem[]): string {
  const lines = items.map(p => `${p.nr} · ${p.title} · ${p.short}${p.status === 'done' ? ` (status: ${p.status})` : ''}`)
  return [`${items.length} ${items.length === 1 ? 'item is' : 'items are'} waiting for you (plan/tasks.json):`, ...lines].join('\n')
}

// Brief for Claude: present the items as a choice menu, pictures only as JPEG.
export function brief(items: readonly DecisionBoxItem[]): string {
  return [
    `The owner called /signoff. These ${items.length} tasks from plan/tasks.json wait for their decision (waiting.kind = ${WAITING_ON_ME} or signoff.state = open):`,
    '',
    list(items),
    '',
    'Please present them as a choice menu (tool AskUserQuestion), at most four questions per call, in rounds until all are done.',
    'Before that, read only the necessary excerpt per item (jq on plan/tasks.json, the note in plan/ or work/), so the options are right.',
    'Per question: recommendation first and marked as such, every option with one line on its consequence and what makes it irreversible; "later" is always an option.',
    'If a question needs a picture, send it as a JPEG file, never as HTML.',
    'Record the answers following the project rules (skill /project-plan), not on the side.',
  ].join('\n')
}
