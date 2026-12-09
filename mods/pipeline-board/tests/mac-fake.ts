// Fake for the Mac query (hooks/mac.ts): lines as the shell prints them, following the real
// formats: slot.md and run/<id>.md/.accepted from the second machine's slot service (branch
// mac/v19-1a), mail headers from post.sh `send`. Times relative to `now` (epoch seconds).

const T = '\t'

/** Hash from one character, 40 characters as in git. */
export const sha = (c: string) => c.repeat(40)

export type MacFake = {
  /** without the service: no ME/MP/MM/ML/MN lines (mac/result missing) */
  noResult?: boolean
  /** mac/result present, but no slot.md */
  noSlot?: boolean
  /** outcome of ls-remote; undefined = no network tick (no RN/R/G lines) */
  net?: 'ok' | 'error'
  /** outcome of the fetch, only with net ok */
  fetch?: 'same' | 'error'
}

export const macOut = (now: number, a: MacFake = { net: 'ok', fetch: 'same' }): string => {
  const ago = (min: number) => String(now - min * 60)
  const z: string[][] = [['Z', String(now), '+0100']]
  if (a.net === 'error') z.push(['RN', 'error', "fatal: unable to access 'https://github.com/x/y.git/': Could not resolve host: github.com"])
  if (a.net === 'ok') {
    z.push(['RN', 'ok', ''])
    for (const [s, n] of [
      [sha('a'), 'check/green-1'],
      [sha('b'), 'check/red-1'],
      [sha('c'), 'check/rej-1'],
      [sha('d'), 'check/abort-1'],
      [sha('e'), 'check/busy-1'],
      [sha('f'), 'check/wait-1'],
      [sha('9'), 'mac/result'],
      [sha('8'), 'mac/post'],
      [sha('7'), 'mac/v19-1a'],
      [sha('6'), 'mac/new-x'],
      [sha('5'), 'mac/b1-01'],
      [sha('4'), 'builder/k8b'],
    ] as const) {
      z.push(['R', s, n])
    }
    if (a.fetch === 'error') z.push(['G', 'error', "error: cannot lock ref 'refs/remotes/origin/mac/result': Unable to create '…/mac/result.lock': File exists."])
    else z.push(['G', 'same', ''])
  }
  if (!a.noResult) {
    z.push(['ME', sha('9'), ago(5)])
    if (!a.noSlot) z.push(['MP', 'service alive since 2025-11-22 10:00:00 · pid 4242 · tick 30 s'])
    z.push(['MM', '## Mac slot (service)'])
    z.push(['MM', '- 2025-11-22 10:30:00 · Docker off'])
    z.push(['MM', '- 2025-11-22 10:35:00 · ready again (before: Docker off)'])
    z.push(['ML', 'rej-1', ago(12), 'RESULT: REJECTED · step not allowed: build · commit ccccccc · Mac'])
    z.push(['ML', 'red-1', ago(15), 'RESULT: RED · targeted 2/3 · commit bbbbbbb · rc 1 · 80 s · Mac'])
    z.push(['ML', 'green-1', ago(25), 'RESULT: GREEN · targeted 3/3 · commit aaaaaaa · rc 0 · 95 s · Mac'])
    z.push(['ML', 'abort-1', ago(50), 'RESULT: ABORTED · Mac service restarted, run is not repeated · Mac'])
    z.push(['ML', 'old-1', ago(100), 'RESULT: GREEN · targeted 1/1 · commit 1111111 · rc 0 · 40 s · Mac'])
    z.push(['ML', 'old-2', ago(200), 'RESULT: RED · targeted 0/1 · commit 2222222 · rc 1 · 41 s · Mac'])
    z.push(['MN', 'green-1', ago(29), 'accepted 2025-11-22 11:28:00 · commit aaaa · 3 files'])
    z.push(['MN', 'busy-1', ago(9), 'accepted 2025-11-22 11:48:10 · commit eeee · 2 files'])
  }
  // Commit times only for commits present locally: rej-1 (c) and mac/new-x (6) are missing here
  for (const [s, min] of [
    ['a', 30],
    ['b', 20],
    ['d', 60],
    ['e', 10],
    ['f', 8],
    ['9', 5],
    ['8', 1],
    ['7', 15],
    ['5', 3000],
    ['4', 80],
  ] as const) {
    z.push(['MT', sha(s), ago(min)])
  }
  const po = (folder: string, id: string, kind: string, rt: string, min: number, subject: string, first: string) =>
    z.push(['PO', folder, id, kind, rt, ago(min), subject, first])
  // Brief without receipt (30 min), without receipt but fresh (10 min), with receipt, with result,
  // withdrawn, too old (49 h)
  po('to-mac', 'b5', 'brief', '-', 30, 'Brief 5: A2.03 without receipt', '# Brief 5')
  po('to-mac', 'b6', 'brief', '-', 10, 'Brief 6: freshly sent', '# Brief 6')
  po('to-mac', 'b4', 'brief', '-', 50, 'Brief 4: V-19 stage 1a Mac runner', '# Brief 4')
  po('to-pc', 'r4', 'receipt', 'b4', 48, 'accepted: Brief 4', 'accepted')
  po('to-mac', 'b3', 'brief', '-', 120, 'Brief 3: A2.04 started imports', '# Brief 3')
  po('to-pc', 'r3', 'receipt', 'b3', 118, 'accepted: Brief 3', 'accepted')
  po('to-pc', 'e3', 'answer', 'b3', 60, 'Brief 3: a2-04 — RESULT: DONE', 'RESULT: DONE · commit abc1234 · run green')
  po('to-mac', 'b2', 'brief', '-', 200, 'Brief 2: A2.05 via the subscription', '# Brief 2')
  po('to-mac', 'w2', 'brief', 'b2', 150, 'Brief 2 withdrawn (A2.05 is built by the PC)', 'back')
  po('to-mac', 'b1', 'brief', '-', 49 * 60, 'Brief 1: far too old', '# Brief 1')
  // Questions from the Mac: one open, one answered
  po('to-pc', 'q1', 'question', 'b4', 40, '4: please sign off — manual start', 'status 4')
  po('to-pc', 'q2', 'question', 'b4', 45, '4: format points', 'four points')
  po('to-mac', 'q2a', 'answer', 'q2', 44, '4: format points agreed', 'agreed')
  z.push(['PZ', 'b3', 'builder/k8b'])
  z.push(['PZ', 'b3', 'builder/a2-04'])
  return z.map(r => r.join(T)).join('\n')
}
