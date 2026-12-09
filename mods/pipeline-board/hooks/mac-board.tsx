// Pipeline board, section "Mac" (0.4.0): draws the Mac test-slot service, open remote runs,
// briefs to the Mac, open questions from the Mac and the Mac branches under NOW, the last five
// finished remote runs under DONE. Tables like the others (table.tsx), colors:
// GREEN green, RED red, REJECTED/ABORTED yellow, errors and waiting items yellow, missing items grey.
import type { ElementTable, RenderNode } from 'claude-code'

import type { PipelineMacState } from '../types'
import {
  NOT_ACCEPTED_MIN,
  NO_RECEIPT_MIN,
  briefs,
  resultColor,
  resultWord,
  remoteDone,
  remoteOpen,
  shortSubject,
  macBranches,
  openQuestions,
} from './mac'
import { MAILBOX_REL } from './config'
import type { MacBrief } from './mac'
import { table } from './table'
import type { Color, Column, Cell } from './table'

type Parts = Pick<ElementTable, 'Box' | 'Text'>

/** This many Mac branches are listed; the rest is counted. */
export const MAX_BRANCHES = 8

const twoDigits = (n: number) => String(n).padStart(2, '0')

const duration = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${twoDigits(m % 60)} min`
}

/** First line of an answer without "RESULT:", up to the first " · " (as with the reports). */
const shortResult = (line: string) =>
  line
    .replace(/\*/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^RESULT\b[^:]*:\s*/, '')
    .split(' · ')[0]
    ?.trim() ?? ''

/** Color of a Mac answer by its first word: DONE as with the builder branches (blue). */
const answerColor = (t: string): Color | undefined =>
  /^GREEN\b/.test(t) ? 'success' : /^RED\b/.test(t) ? 'error' : /^DONE\b/.test(t) ? 'suggestion' : /^PARTIAL\b/.test(t) ? 'warning' : undefined

export function macSection(
  { Box, Text }: Parts,
  m: PipelineMacState | null,
  W: number,
): { now: RenderNode[]; done: RenderNode[]; active: boolean } {
  const sub = (t: string) => (
    <Box flexDirection="column">
      <Text> </Text>
      <Text bold wrap="truncate-end">
        {t}
      </Text>
    </Box>
  )
  const line = (t: string, kind: 'dim' | Color | '' = '') => (
    <Text dimColor={kind === 'dim'} color={kind !== 'dim' && kind !== '' ? kind : undefined} wrap="truncate-end">
      {t}
    </Text>
  )
  const tab = (columns: Column[], rows: Cell[][]) => table({ Box, Text }, columns, rows, W)

  if (m === null) return { now: [sub('MAC'), line('reading …', 'dim')], done: [], active: false }

  const day = (e: number) => Math.floor((e + m.offset) / 86400)
  const hhmm = (e: number) => {
    const t = (((e + m.offset) % 86400) + 86400) % 86400
    return `${twoDigits(Math.floor(t / 3600))}:${twoDigits(Math.floor((t % 3600) / 60))}`
  }
  /** HH:MM today, otherwise MM-DD HH:MM (local time from `date +%z`) */
  const when = (e: number) => {
    if (e <= 0) return '?'
    if (day(e) === day(m.time)) return hhmm(e)
    const d = new Date((e + m.offset) * 1000)
    return `${twoDigits(d.getUTCMonth() + 1)}-${twoDigits(d.getUTCDate())} ${hhmm(e)}`
  }
  /** for narrow columns: HH:MM today, otherwise only MM-DD */
  const whenShort = (e: number) => {
    if (e <= 0 || day(e) === day(m.time)) return when(e)
    const d = new Date((e + m.offset) * 1000)
    return `${twoDigits(d.getUTCMonth() + 1)}-${twoDigits(d.getUTCDate())}`
  }
  const minSince = (e: number) => (m.time - e) / 60

  const now: RenderNode[] = []
  const done: RenderNode[] = []
  if (m.error) now.push(line(m.error, 'warning'))

  // (1) Service: slot.md and message.md from origin/mac/result
  now.push(sub('MAC · TEST-SLOT SERVICE'))
  if (m.resultSha === '') now.push(line('● service not set up (no mac/result here)', 'dim'))
  else if (m.slot === '') now.push(line('● service not set up (no slot.md)', 'dim'))
  else {
    // "since 2025-11-29 12:18:11" → "since 11-29 12:18", so the line fits into the panel
    now.push(line(`● ${m.slot.replace(/\b\d{4}-(\d{2})-(\d{2}) (\d{2}:\d{2}):\d{2}\b/, '$1-$2 $3')}`))
    now.push(line('  according to slot.md (written by the service at start)', 'dim'))
  }
  if (m.resultSha !== '' && m.message.length > 0) {
    now.push(line('message.md, last 3 lines:', 'dim'))
    for (const l of m.message) now.push(line(`  ${l.replace(/\*\*|`/g, '')}`, 'dim'))
  }
  const n = m.net
  if (n.error) {
    now.push(line(`GitHub unreachable: ${n.error}`, 'warning'))
    now.push(line(`  next attempt in at most 90 s · branches as of ${n.time > 0 ? when(n.time) : 'never'}`, 'dim'))
  } else if (n.time === 0) {
    now.push(line('GitHub: not queried yet', 'dim'))
  }
  if (n.fetch === 'error') now.push(line(`mac/result not fetched (${when(n.fetchTime)}): ${n.fetchText}`, 'warning'))
  if (!n.error && n.time > 0) {
    now.push(line(`GitHub ${when(n.time)} · mac/result as of ${m.resultTime > 0 ? when(m.resultTime) : '–'}`, 'dim'))
  }

  // (2) Remote runs: open check/* branches
  const open = remoteOpen(m)
  if (n.time > 0) {
    now.push(sub(`MAC · REMOTE RUNS OPEN (${open.length})`))
    if (open.length === 0) now.push(line('no check/* branches on GitHub', 'dim'))
    else {
      now.push(
        tab(
          [
            { head: 'Run', max: 16 },
            { head: 'Since', max: 12, drop: 1 },
            { head: 'Acc.', max: 6 },
            { head: 'Result', max: 60, min: 8 },
          ],
          open.map(f => {
            const w = resultWord(f.result)
            const res: Cell =
              f.result !== ''
                ? { t: f.result.replace(/^\s*RESULT:\s*/, ''), color: resultColor(w), bold: w !== '' }
                : f.hasMark
                  ? { t: '● running', color: 'claude' }
                  : f.since > 0 && minSince(f.since) >= NOT_ACCEPTED_MIN
                    ? { t: `● not accepted, ${duration(minSince(f.since))}`, color: 'warning' }
                    : { t: '● waiting for acceptance', dim: true }
            return [
              { t: f.id, bold: true },
              f.since > 0 ? { t: when(f.since) } : { t: f.sha.slice(0, 7), dim: true },
              f.hasMark ? { t: f.accepted } : { t: 'no', dim: true },
              res,
            ]
          }),
        ),
      )
    }
  }

  // (3) Briefs to the Mac (local mailbox)
  const all = m.postExists ? briefs(m) : []
  if (!m.postExists) {
    now.push(sub('MAC · BRIEFS'))
    now.push(line(`Mailbox ~/${MAILBOX_REL} not found`, 'dim'))
  } else {
    now.push(sub(`MAC · BRIEFS, LAST 48 H (${all.length})`))
    if (all.length === 0) now.push(line('none', 'dim'))
    else {
      const briefRow = (a: MacBrief): Cell[] => {
        const noReceipt = a.accepted === 0 && a.withdrawn === 0 && minSince(a.epoch) >= NO_RECEIPT_MIN
        const acc: Cell = a.accepted > 0 ? { t: whenShort(a.accepted) } : { t: 'no', color: noReceipt ? 'warning' : undefined, dim: !noReceipt }
        let res: Cell
        if (a.withdrawn > 0) res = { t: `withdrawn ${when(a.withdrawn)}`, dim: true }
        else if (a.result !== '') {
          const t = shortResult(a.result)
          res = { t: `${t}${a.answers > 1 ? ` (${a.answers} answers)` : ''}`, color: answerColor(t) }
        } else {
          res = { t: `waiting since ${when(a.epoch)} (${duration(minSince(a.epoch))})`, color: noReceipt ? 'warning' : undefined }
        }
        return [{ t: shortSubject(a.subject), color: noReceipt ? 'warning' : undefined }, acc, res]
      }
      now.push(
        tab(
          [
            { head: 'Brief', max: Math.max(12, Math.min(24, W - 38)) },
            { head: 'Acc.', max: 6 },
            { head: 'Result', max: 80, min: 10 },
          ],
          // one line per brief of the last 48 h, newest first; the panel scrolls
          all.map(briefRow),
        ),
      )
    }
    const newest = Math.max(0, ...m.post.map(p => p.epoch))
    if (newest > 0) now.push(line(`Mailbox local, as of ${when(newest)} (fetched by the lead)`, 'dim'))
  }

  // (3b) Questions from the Mac without an answer: yellow
  const questions = m.postExists ? openQuestions(m) : []
  if (questions.length > 0) {
    now.push(sub(`MAC · QUESTIONS WITHOUT ANSWER (${questions.length})`))
    for (const f of questions) now.push(line(`● ${when(f.epoch)} ${f.subject}`, 'warning'))
  }

  // (4) Mac branches
  if (n.time > 0) {
    const z = macBranches(m, MAX_BRANCHES)
    now.push(sub(`MAC · BRANCHES (${z.rows.length + z.more})`))
    now.push(
      tab(
        [
          { head: 'Branch', max: 22 },
          { head: 'Commit', max: 40, min: 8 },
        ],
        z.rows.map(r => [
          { t: r.name, bold: r.named },
          r.sha === ''
            ? { t: 'not on GitHub', dim: true }
            : r.time > 0
              ? { t: when(r.time) }
              : { t: `${r.sha.slice(0, 7)} · not fetched`, color: 'claude' },
        ]),
      ),
    )
    if (z.more > 0) now.push(line(`+ ${z.more} more, older`, 'dim'))
    now.push(line('bold = named by a brief', 'dim'))
  }

  // DONE: the last 5 finished remote runs
  const doneRuns = remoteDone(m)
  if (m.resultSha !== '') {
    done.push(sub(`MAC · LAST REMOTE RUNS (${doneRuns.length})`))
    if (doneRuns.length === 0) done.push(line('none finished yet', 'dim'))
    else {
      done.push(
        tab(
          [
            { head: 'Run', max: 16 },
            { head: 'Time', max: 12, drop: 1 },
            { head: 'Result', max: 60, min: 8 },
          ],
          doneRuns.map(l => {
            const w = resultWord(l.result)
            return [
              { t: l.id, bold: true },
              { t: when(l.resultTime) },
              { t: l.result.replace(/^\s*RESULT:\s*/, ''), color: resultColor(w), bold: w !== '' },
            ]
          }),
        ),
      )
    }
  }

  const active =
    open.some(f => f.result === '') || all.some(a => a.result === '' && a.withdrawn === 0) || questions.length > 0
  return { now, done, active }
}
