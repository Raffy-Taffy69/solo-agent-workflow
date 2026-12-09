// Pipeline board: tables for the side panel. One Text line per row, cells padded to a fixed width,
// colored words as nested texts, everything in a Box with overflowX="scroll" (that is what the
// guide recommends for tables whose lines must stay aligned). If the panel is too narrow,
// columns drop out in a fixed order instead of lines wrapping.
// Only characters one cell wide (no emoji), so the columns line up.
import type { ElementTable, RenderNode } from 'claude-code'

export type Color = 'claude' | 'success' | 'warning' | 'error' | 'suggestion'

export type Cell = {
  t: string
  color?: Color
  dim?: boolean
  bold?: boolean
  /** progress bar before the text, as wide as the column leaves room for */
  bar?: { value: number; max: number }
}

export type Column = {
  head: string
  /** largest width; longer content is cut with "…" */
  max: number
  /** smallest width while the column is shown (only effective for the last column) */
  min?: number
  /** order when dropping: 1 drops first; missing = always stays */
  drop?: number
}

export const GAP = 2
const BAR = 10

export const len = (s: string): number => [...s].length

export const cut = (s: string, n: number): string => {
  const z = [...s]
  if (z.length <= n) return s
  if (n <= 1) return z.slice(0, Math.max(0, n)).join('')
  return `${z.slice(0, n - 1).join('')}…`
}

const pad = (s: string, n: number): string => s + ' '.repeat(Math.max(0, n - len(s)))

const cellLength = (z: Cell | undefined): number =>
  z === undefined ? 0 : len(z.t) + (z.bar ? BAR + 1 : 0)

/**
 * Widths of the columns at `width` characters; null = column dropped. Each column is as wide as
 * its longest content (or header), at most `max`. The last column shown takes the rest; if that is
 * not enough for its `min`, the column with the smallest `drop` goes.
 */
export const widths = (columns: readonly Column[], rows: readonly Cell[][], width: number): (number | null)[] => {
  const b: (number | null)[] = columns.map((s, i) =>
    Math.min(s.max, Math.max(len(s.head), ...rows.map(z => cellLength(z[i])))),
  )
  for (;;) {
    const visible = b.flatMap((w, i) => (w === null ? [] : [i]))
    const last = visible[visible.length - 1]
    if (last === undefined) return b
    const fixed = visible.slice(0, -1).reduce((sum, i) => sum + (b[i] ?? 0), 0) + GAP * (visible.length - 1)
    const room = width - fixed
    const min = Math.min(b[last] ?? 0, columns[last]?.min ?? 6)
    const candidates = visible.filter(i => (columns[i]?.drop ?? 0) > 0)
    if (room >= min || candidates.length === 0) {
      b[last] = Math.max(1, Math.min(b[last] ?? 0, room))
      return b
    }
    const out = candidates.reduce((a, i) => ((columns[i]?.drop ?? 0) < (columns[a]?.drop ?? 0) ? i : a))
    b[out] = null
  }
}

const barText = (value: number, max: number, n: number): string => {
  // from the first finished file on at least one box, so a running batch does not look empty
  const full = max > 0 && value > 0 ? Math.max(1, Math.round((Math.min(value, max) / max) * n)) : 0
  return '█'.repeat(full) + '░'.repeat(Math.max(0, n - full))
}

type Parts = Pick<ElementTable, 'Box' | 'Text'>

/**
 * Draws the table: header line grey, below it one line per row, never wider than `width`.
 * `measure`: rows the widths are based on (default: its own). Several tables of the same kind
 * thus get the same columns and line up with each other.
 */
export function table(
  { Box, Text }: Parts,
  columns: readonly Column[],
  rows: readonly Cell[][],
  width: number,
  measure: readonly Cell[][] = rows,
): RenderNode {
  const b = widths(columns, measure, width)
  const visible = b.flatMap((w, i) => (w === null ? [] : [i]))
  const cellText = (z: Cell, w: number, last: boolean): string => {
    let t = z.t
    if (z.bar) {
      const n = Math.max(3, Math.min(BAR * 2, w - len(t) - 1))
      t = `${barText(z.bar.value, z.bar.max, n)} ${t}`
    }
    const k = cut(t, w)
    return last ? k : pad(k, w)
  }
  const row = (cells: readonly Cell[], head: boolean) => (
    <Text wrap="truncate-end" bold={head} dimColor={head}>
      {visible.map((i, k) => {
        const last = k === visible.length - 1
        const z = cells[i] ?? { t: '' }
        const text = cellText(head ? { t: z.t } : z, b[i] ?? 0, last)
        const gap = last ? '' : ' '.repeat(GAP)
        if (head || (z.color === undefined && !z.dim && !z.bold)) return text + gap
        return (
          <Text color={z.color} dimColor={z.dim === true} bold={z.bold === true}>
            {text}
            {gap}
          </Text>
        )
      })}
    </Text>
  )
  return (
    <Box flexDirection="column" overflowX="scroll">
      {row(
        columns.map(s => ({ t: s.head })),
        true,
      )}
      {rows.map(z => row(z, false))}
    </Box>
  )
}

/** Names in equally wide columns, as many per line as fit (e.g. "Already in main"). */
export function grid({ Box, Text }: Parts, names: readonly string[], width: number, max = 18): RenderNode {
  const w = Math.min(max, Math.max(1, ...names.map(len)))
  const per = Math.max(1, Math.floor((width + GAP) / (w + GAP)))
  const lines: string[][] = []
  for (let i = 0; i < names.length; i += per) lines.push(names.slice(i, i + per))
  return (
    <Box flexDirection="column" overflowX="scroll">
      {lines.map(z => (
        <Text wrap="truncate-end" dimColor>
          {z.map((n, k) => (k === z.length - 1 ? cut(n, w) : pad(cut(n, w), w + GAP))).join('')}
        </Text>
      ))}
    </Box>
  )
}
