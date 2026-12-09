// Pipeline board 0.5.0: cards in the look of Flightdeck (head card of the lead, agent cards with
// clock, tool, calls, tokens; swimlanes for finished agents) and progress bars in the look of
// plan-progress (phases as a capsule in the bar, open phases as dots, percent on the right, states
// running · waiting · error · done). Rebuilt, no third-party code. Each line is one text with
// colored parts, cut to the width so nothing wraps; the lines of a card sit, like the
// tables, in a Box with overflowX="scroll", so the desktop app does not reflow spaces and parts.
import type { ElementTable, RenderNode } from 'claude-code'

import type { Phase, CardState } from './agents'
import { percent } from './agents'
import { cut, len } from './table'

export type Tone = 'claude' | 'success' | 'warning' | 'error' | 'suggestion' | 'merged' | 'inactive' | 'subtle' | 'text' | 'inverseText'

export type Part = { t: string; color?: Tone; dim?: boolean; bold?: boolean; bg?: Tone; inverse?: boolean }

type Parts = Pick<ElementTable, 'Box' | 'Text'>

const twoDigits = (n: number) => String(n).padStart(2, '0')

/** Width of the clock in the title line of a card (up to "59:59" or "99h59"). */
export const CLOCK_WIDTH = 5

/** Running clock as in Flightdeck: 7:05, from one hour on 1h05. */
export const clockText = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}:${twoDigits(s % 60)}` : `${Math.floor(m / 60)}h${twoDigits(m % 60)}`
}

/** Tokens, short: 820, 82k, 1.0M */
export const tok = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.max(0, Math.round(n)))

/** Gauge ▰▱ (Flightdeck), `width` characters. */
export const gauge = (percentValue: number, width: number) => {
  const full = Math.max(0, Math.min(width, Math.round((percentValue / 100) * width)))
  return { on: '▰'.repeat(full), off: '▱'.repeat(Math.max(0, width - full)) }
}

/** Time until the reset: "2 h 13 min", "3 d 4 h", "12 min". */
export const untilThen = (ms: number): string => {
  const min = Math.max(0, Math.round(ms / 60000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ${twoDigits(min % 60)} min`
  return `${Math.floor(h / 24)} d ${h % 24} h`
}

/** Cut parts to `width`: what does not fit drops off the end, the last part gets "…". */
export const cutParts = (parts: readonly Part[], width: number): Part[] => {
  const out: Part[] = []
  let rest = width
  for (const t of parts) {
    if (rest <= 0) break
    const l = len(t.t)
    if (l <= rest) {
      out.push(t)
      rest -= l
    } else {
      out.push({ ...t, t: cut(t.t, rest) })
      rest = 0
    }
  }
  return out
}

/** One line of parts, flush left and right; if there is not enough room, the left side is cut. */
export const lineParts = (left: readonly Part[], right: readonly Part[], width: number): Part[] => {
  const rl = right.reduce((n, t) => n + len(t.t), 0)
  if (right.length === 0 || rl + 2 > width) return cutParts([...left], width)
  const l = cutParts(left, width - rl - 1)
  const ll = l.reduce((n, t) => n + len(t.t), 0)
  return [...l, { t: ' '.repeat(Math.max(1, width - ll - rl)) }, ...right]
}

export function line({ Text }: Parts, parts: readonly Part[]): RenderNode {
  return (
    <Text wrap="truncate-end">
      {parts.map(t =>
        t.color === undefined && !t.dim && !t.bold && t.bg === undefined && !t.inverse ? (
          t.t
        ) : (
          <Text color={t.color} dimColor={t.dim === true} bold={t.bold === true} backgroundColor={t.bg} inverse={t.inverse === true}>
            {t.t}
          </Text>
        ),
      )}
    </Text>
  )
}

// ---------------------------------------------------------------- phase bar (plan-progress)

export type BarPiece = { t: string; kind: 'done' | 'capsule' | 'open' }

/**
 * The bar as pieces, exactly `width` characters: phases reached ━, the one reached last as a capsule
 * with its name at the tip, open phases • at the start of their section and · in between. Unknown (reached 0):
 * dots only. All phases reached: ━ and at the end the capsule "✓ <last>".
 */
export const phaseBar = (phases: readonly string[], reached: number, width: number): BarPiece[] => {
  const n = phases.length
  const b = Math.max(n, width)
  const kind: BarPiece['kind'][] = []
  const chars: string[] = []
  const begin = (i: number) => Math.floor((i * b) / n)
  for (let i = 0; i < n; i++) {
    for (let x = begin(i); x < begin(i + 1); x++) {
      const done = reached > 0 && i < reached
      kind.push(done ? 'done' : 'open')
      chars.push(done ? '━' : x === begin(i) && reached > 0 ? '•' : '·')
    }
  }
  if (reached > 0) {
    const name = reached >= n ? `✓ ${phases[n - 1] ?? ''}` : (phases[reached - 1] ?? '')
    const capsule = [...` ${name} `].slice(0, b)
    // The capsule sits at the tip of the progress (end of the phase reached last), as in plan-progress.
    const from = Math.max(0, Math.min(b - capsule.length, begin(reached) - capsule.length))
    capsule.forEach((c, k) => {
      chars[from + k] = c
      kind[from + k] = 'capsule'
    })
  }
  const pieces: BarPiece[] = []
  chars.forEach((c, i) => {
    const a = kind[i] ?? 'open'
    const last = pieces[pieces.length - 1]
    if (last && last.kind === a) last.t += c
    else pieces.push({ t: c, kind: a })
  })
  return pieces
}

const STATE_TONE: Record<CardState['kind'], Tone> = {
  running: 'claude',
  waiting: 'warning',
  done: 'success',
  starting: 'inactive',
  error: 'error',
}
const STATE_SYMBOL: Record<CardState['kind'], string> = {
  running: '◐',
  waiting: '◔',
  done: '✓',
  starting: '○',
  error: '✗',
}

export const stateTone = (z: CardState): Tone => STATE_TONE[z.kind]

/** Bar line: bar, percent on the right (unknown: "?"), color by state. */
export const barParts = (phase: Phase, z: CardState, width: number): Part[] => {
  const pz = percent(phase)
  const right = pz === null ? '   ?' : `${String(pz).padStart(4)}%`
  const tone: Tone = phase.reached === 0 ? 'inactive' : stateTone(z)
  const pieces = phaseBar(phase.phases, phase.reached, Math.max(phase.phases.length, width - len(right) - 1))
  return [
    ...pieces.map(
      (s): Part =>
        s.kind === 'done'
          ? { t: s.t, color: tone }
          : s.kind === 'capsule'
            ? { t: s.t, bg: tone, color: 'inverseText', bold: true }
            : { t: s.t, color: 'subtle' },
    ),
    { t: ' ' },
    { t: right, bold: pz !== null, dim: pz === null },
  ]
}

/** Step line below the bar: ✓ reached · ◉ reached last (with evidence) · ○ open. */
export const stepParts = (phase: Phase, z: CardState): Part[] => {
  if (phase.reached === 0) return [{ t: `phase unknown · ${phase.evidence}`, color: 'inactive' }]
  const tone = stateTone(z)
  return phase.phases.flatMap((name, i): Part[] => {
    const nr = i + 1
    const gap: Part[] = i > 0 ? [{ t: ' ' }] : []
    if (nr < phase.reached) return [...gap, { t: `✓${name}`, color: tone, dim: true }]
    if (nr === phase.reached) return [...gap, { t: `◉${name}`, color: tone, bold: true }, { t: ` (${phase.evidence})`, dim: true }]
    return [...gap, { t: `○${name}`, color: 'subtle' }]
  })
}

// ---------------------------------------------------------------- cards

export type CardData = {
  type: string
  what: string
  tone: Tone
  state: CardState
  /** clock since start (element, e.g. the ticking clock) */
  clock: RenderNode
  clockText: string
  phase: Phase | null
  /** yellow extra line, e.g. "since 20:31 (12 min)" after the note */
  noteExtra: string
  tool: { tool: string; text: string; command?: string; open: boolean; ageText: string } | null
  calls: number | null
  context: number
  window: number
  output: number
  model: string
  remaining: { t: string; tone?: Tone; dim?: boolean }
}

/** An agent card (Flightdeck), full width `W`, inside W − 4. */
export function agentCard(parts: Parts, W: number, d: CardData): RenderNode {
  const { Box } = parts
  const inner = Math.max(8, W - 4)
  const zt = stateTone(d.state)
  const border: Tone = d.state.kind === 'running' || d.state.kind === 'starting' ? d.tone : zt
  const z = (left: Part[], right: Part[] = []) => line(parts, lineParts(left, right, inner))
  // Title line: type · slice on the left, state on the right, next to it the ticking clock (own element).
  const clockW = CLOCK_WIDTH
  const title = (
    <Box width={inner}>
      {line(
        parts,
        lineParts(
          [
            { t: d.type, color: d.tone, bold: true },
            { t: ' · ', dim: true },
            { t: d.what, bold: true },
          ],
          [{ t: `${STATE_SYMBOL[d.state.kind]} ${d.state.word}`, color: zt }],
          inner - clockW - 1,
        ),
      )}
      <Box flexShrink={0} marginLeft={1} width={clockW}>
        {d.clock}
      </Box>
    </Box>
  )
  const lines: RenderNode[] = [title]
  if (d.phase) {
    lines.push(line(parts, cutParts(barParts(d.phase, d.state, inner), inner)))
    lines.push(line(parts, cutParts(stepParts(d.phase, d.state), inner)))
  }
  if (d.state.note) {
    lines.push(z([{ t: `● ${d.state.note}`, color: 'warning' }]))
    if (d.noteExtra) lines.push(z([{ t: `  ${d.noteExtra}`, color: 'warning' }]))
  }
  if (d.tool && d.tool.tool) {
    const w = d.tool
    const what = `${w.tool}${w.text ? `: ${w.text}` : ''}`
    lines.push(
      w.open
        ? z([{ t: '▸ ', color: d.tone }, { t: what }], [{ t: w.ageText, dim: true }])
        : z([{ t: 'last ', dim: true }, { t: what, dim: true }], [{ t: w.ageText, dim: true }]),
    )
  } else {
    lines.push(z([{ t: 'no tool call seen yet', color: 'subtle' }]))
  }
  const numbers: Part[] = []
  if (d.calls !== null) numbers.push({ t: `${d.calls} calls`, dim: true })
  if (d.context > 0) numbers.push({ t: `${numbers.length ? ' · ' : ''}ctx ${tok(d.context)}${d.window > 0 ? `/${tok(d.window)}` : ''}`, dim: true })
  if (d.output >= 0) numbers.push({ t: `${numbers.length ? ' · ' : ''}out ${tok(d.output)}`, dim: true })
  if (numbers.length > 0) lines.push(z(numbers))
  lines.push(
    z([
      { t: d.model || '–', dim: true },
      { t: ' · left ', dim: true },
      { t: d.remaining.t, color: d.remaining.tone, dim: d.remaining.dim },
    ]),
  )
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={border} paddingX={1} width={W}>
      <Box flexDirection="column" overflowX="scroll">
        {lines}
      </Box>
    </Box>
  )
}

export type HeadData = {
  working: boolean | null
  context: { tokens: number; threshold: number; window: number } | null
  compactions: number | null
  cost: number | null
  limits: { kind: string; percent: number; untilMs: number | null }[]
}

const limitName = (kind: string) => (kind === 'five_hour' ? '5h' : kind === 'seven_day' ? '7d' : kind === 'spend_limit' ? 'spend' : kind.replace(/_/g, ' '))

/** Head card of the lead (Flightdeck "main"): context until handover, compactions, cost, subscription limits. */
export function headCard(parts: Parts, W: number, d: HeadData): RenderNode {
  const { Box } = parts
  const inner = Math.max(8, W - 4)
  const z = (left: Part[], right: Part[] = []) => line(parts, lineParts(left, right, inner))
  const lines: RenderNode[] = [
    z(
      [{ t: 'Lead · this session', color: 'claude', bold: true }],
      d.working === null ? [] : [{ t: d.working ? '● working' : '○ waiting for you', color: d.working ? 'claude' : 'inactive' }],
    ),
  ]
  if (d.context === null) {
    lines.push(z([{ t: 'Context: no measurement yet (comes with the next answer)', dim: true }]))
  } else {
    const k = d.context
    const share = (k.tokens / k.threshold) * 100
    const tone: Tone = share >= 100 ? 'error' : share >= 80 ? 'warning' : 'success'
    lines.push(
      z(
        [{ t: share >= 100 ? 'Context · handover due' : 'Context until handover', color: share >= 100 ? 'error' : undefined }],
        [{ t: `${tok(k.tokens)} / ${tok(k.threshold)}`, bold: true }],
      ),
    )
    const right = ` ${Math.round(share)}%${k.window > 0 ? ` · window ${tok(k.window)}` : ''}`
    const m = gauge(Math.min(100, share), Math.max(5, Math.min(24, inner - len(right))))
    lines.push(line(parts, cutParts([{ t: m.on, color: tone }, { t: m.off, color: 'subtle' }, { t: right, dim: true }], inner)))
  }
  const side: Part[] = []
  if (d.compactions !== null) side.push({ t: `${d.compactions}× compacted`, color: d.compactions > 0 ? 'warning' : undefined, dim: d.compactions === 0 })
  if (d.cost !== null) side.push({ t: `${side.length ? ' · ' : ''}≈ $${d.cost.toFixed(2)} estimate`, dim: true })
  if (side.length > 0) lines.push(z(side))
  for (const g of d.limits) {
    const m = gauge(g.percent, 5)
    lines.push(
      z([
        { t: `${limitName(g.kind)} `, dim: true },
        { t: m.on, color: g.percent >= 80 ? 'warning' : 'claude' },
        { t: m.off, color: 'subtle' },
        { t: ` ${Math.round(g.percent)}%`, bold: true },
        ...(g.untilMs !== null ? [{ t: ` ↻ in ${untilThen(g.untilMs)}`, dim: true }] : []),
      ]),
    )
  }
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1} width={W}>
      <Box flexDirection="column" overflowX="scroll">
        {lines}
      </Box>
    </Box>
  )
}

// ---------------------------------------------------------------- swimlanes (Flightdeck "swimlanes")

export type Swimlane = { symbol: string; tone: Tone; name: string; start: number; end: number; duration: string }

/** Swimlane geometry: dots before, a bar during, dots after the run, within the shared time window. */
export const swimlaneGeometry = (start: number, end: number, from: number, to: number, width: number) => {
  const span = Math.max(1, to - from)
  const a = Math.max(0, Math.min(width - 1, Math.floor(((start - from) / span) * width)))
  const e = Math.max(a + 1, Math.min(width, Math.ceil(((end - from) / span) * width)))
  return { before: a, bar: e - a, after: width - e }
}

export function swimlanes(parts: Parts, W: number, list: readonly Swimlane[], now: number): RenderNode | null {
  const { Box } = parts
  if (list.length === 0) return null
  const from = Math.min(...list.map(b => b.start))
  const to = Math.max(now, ...list.map(b => b.end))
  const nameW = Math.min(22, Math.max(8, Math.floor(W * 0.4)))
  const durationW = Math.max(...list.map(b => len(b.duration)))
  const barW = Math.max(4, W - 2 - nameW - 1 - 1 - durationW)
  return (
    <Box flexDirection="column" width={W}>
      {list.map(b => {
        const g = swimlaneGeometry(b.start, b.end, from, to, barW)
        const name = cut(b.name, nameW)
        return line(
          parts,
          cutParts(
            [
              { t: `${b.symbol} `, color: b.tone },
              { t: name + ' '.repeat(Math.max(0, nameW - len(name))) + ' ' },
              { t: '·'.repeat(g.before), color: 'subtle' },
              { t: '━'.repeat(g.bar), color: b.tone },
              { t: '·'.repeat(g.after), color: 'subtle' },
              { t: ` ${b.duration.padStart(durationW)}`, dim: true },
            ],
            W,
          ),
        )
      })}
    </Box>
  )
}
