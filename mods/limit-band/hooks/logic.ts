// Pure calculation rules of the limit-band, without access to $ — testable on their own.
import type { LimitBandWindow } from '../types'

// From here on Claude gets the handover brief (as before in the context-guard).
export const THRESHOLD = 250_000

// Notice thresholds per usage window, in percent.
export const NOTICE_THRESHOLDS = [80, 90] as const

export const k = (n: number) => `${Math.round(n / 1000)}k`

const NUMBER_WORD: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, twelve: 12, fourteen: 14, thirty: 30,
}

const UNIT: Record<string, readonly [string, string]> = {
  minute: ['minute', 'minutes'],
  hour: ['hour', 'hours'],
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
}

// Translates the window name the account reports (`seven_day` → "7 days",
// `seven_day_opus` → "7 days Opus"). No window is built in: only what is
// reported is shown; an unknown name stays readable.
export function windowName(kind: string): string {
  if (kind === 'spend_limit') return 'spend limit'
  const m = /^([a-z]+|\d+)_(minute|hour|day|week|month)s?(?:_(.+))?$/.exec(kind)
  if (m) {
    const [, numberText = '', unit = '', rest] = m
    const n = NUMBER_WORD[numberText] ?? Number(numberText)
    const names = UNIT[unit]
    if (Number.isFinite(n) && n > 0 && names) {
      const suffix = rest ? ` ${rest.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}` : ''
      return `${n} ${n === 1 ? names[0] : names[1]}${suffix}`
    }
  }
  return kind.replace(/_/g, ' ')
}

// "3 d 4 h" until the reset; empty if no time is reported or it has passed.
export function timeLeft(resetsAt: string | undefined, now: number): string {
  if (!resetsAt) return ''
  const target = Date.parse(resetsAt)
  if (!Number.isFinite(target) || target <= now) return ''
  const minutes = Math.floor((target - now) / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const min = minutes % 60
  if (days > 0) return `${days} d ${hours} h`
  if (hours > 0) return `${hours} h ${min} min`
  return `${Math.max(1, min)} min`
}

export const thresholdKey = (w: LimitBandWindow, threshold: number) =>
  `${w.kind}@${w.resetsAt ?? ''}@${threshold}`

// Which thresholds are newly crossed now. Per window only the highest is
// reported (70 → 92% gives one notice "90%"), all crossed ones are remembered.
export function newThresholds(
  windows: readonly LimitBandWindow[],
  remembered: ReadonlySet<string>,
): { report: { window: LimitBandWindow; threshold: number }[]; remember: string[] } {
  const report: { window: LimitBandWindow; threshold: number }[] = []
  const remember: string[] = []
  for (const w of windows) {
    const fresh = NOTICE_THRESHOLDS.filter(s => w.percent >= s && !remembered.has(thresholdKey(w, s)))
    if (fresh.length === 0) continue
    for (const s of fresh) remember.push(thresholdKey(w, s))
    report.push({ window: w, threshold: Math.max(...fresh) })
  }
  return { report, remember }
}

// Remembered thresholds whose window has already been reset are dropped.
export function cleanUp(remembered: readonly string[], now: number): string[] {
  return remembered.filter(s => {
    const resetsAt = s.split('@')[1] ?? ''
    if (resetsAt === '') return true
    const t = Date.parse(resetsAt)
    return !Number.isFinite(t) || t > now
  })
}

export const colorFor = (percent: number) => (percent >= 90 ? 'error' : percent >= 80 ? 'warning' : undefined)

// File name of the handover as in the context-guard: directory path + timestamp (UTC, YYYYMMDDHHMM).
export function handoverPath(home: string, dir: string, now: number): string {
  const time = new Date(now).toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const name = dir.replace(/^\/+/, '').replace(/[^A-Za-z0-9_-]+/g, '-')
  return `${home || '~'}/.claude/handovers/${name}-${time}.md`
}

// Reads the handover of a directory from the store content of the older context-guard.
export type Open = { path: string; written: boolean }
export function legacyHandover(storeText: string, dir: string): Open | undefined {
  try {
    const data = JSON.parse(storeText) as Record<string, unknown>
    const value = data[`handover:${dir}`] as Partial<Open> | undefined
    if (value && typeof value.path === 'string' && typeof value.written === 'boolean') {
      return { path: value.path, written: value.written }
    }
  } catch {
    // unreadable: no old handover
  }
  return undefined
}
