// Pipeline board, section "Mac": runs of the second machine (a Mac in the original setup, connected
// through the mailbox, docs/mailbox.md). One shell query that only reads. Single exception, explicitly in the brief:
// `git fetch origin mac/result` (only this one ref, without FETCH_HEAD), and only if GitHub
// has a different state than the local ref according to `ls-remote`. Network part (ls-remote + fetch)
// at most every 90 s and only while the panel is open; an error is shown in yellow and only retried
// on the next network tick, never in a loop. In the mailbox (~/MAILBOX_REL, a
// worktree of the same repo) nothing is written and no post.sh is called.
//
// Output: one line per finding, fields separated by tab, the first field names the kind.
//
//   Z   time offset                      clock of the query (date +%s, date +%z)
//   RN  ok|error text                    outcome of git ls-remote (only on a network tick)
//   R   sha name                         branch on GitHub (only on a network tick, successful)
//   G   same|fetched|error|none text     outcome of git fetch origin mac/result
//   ME  sha committime                   origin/mac/result in the local repo
//   MP  line                             first line of slot.md
//   MM  line                             last 3 non-empty lines of message.md
//   ML  id committime line               first line of run/<id>.md
//   MN  id committime line               first line of run/<id>.accepted
//   MT  sha committime                   commit time, only for commits present locally
//   PF  missing                          mailbox folder missing
//   PO  folder id kind reply-to epoch subject first-line    header of a mail file
//   PZ  brief-id branch                  branch named by a brief to the Mac
//
// The script contains no dollar-curly-brace anywhere: String.raw would read it as a placeholder.
// Single intent: the default paths from hooks/config.ts, which JavaScript inserts on load.
// Call: bash -c MAC_QUERY board-mac <net 0|1> <repo|''> <mailbox|''>; on standard input
// the last known branches ("sha<TAB>name") in case the network is not due or
// fails. Nothing is cut here (cut counts bytes and splits multi-byte characters), but
// when drawing.

import type { PipelineMacRun, PipelineMacPost, PipelineMacRef, PipelineMacState } from '../types'
import { MAILBOX_REL, PROJECT_REL } from './config'

export const MAC_QUERY = String.raw`
# board: mac
net="$1"; H="$2"; POST="$3"
[ -n "$H" ] || H="$HOME/${PROJECT_REL}"
[ -n "$POST" ] || POST="$HOME/${MAILBOX_REL}"
export GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0
g() { git -C "$H" "$@"; }
one() { tr '\t\r\n' '   '; }
now=$(date +%s)
printf 'Z\t%s\t%s\n' "$now" "$(date +%z)"
E=refs/remotes/origin/mac/result
REFS=$(cat)

if [ "$net" = 1 ]; then
  if L=$(timeout 25 git -C "$H" ls-remote --heads origin 2>&1); then
    REFS=$(printf '%s\n' "$L" | awk -F'\t' '$2 ~ /^refs\/heads\/(mac|check|builder|candidate)\// {sub("^refs/heads/", "", $2); print $1 "\t" $2}')
    printf 'RN\tok\t\n'
    printf '%s\n' "$REFS" | awk -F'\t' 'NF == 2 {print "R\t" $1 "\t" $2}'
    remote=$(printf '%s\n' "$REFS" | awk -F'\t' '$2 == "mac/result" {print $1; exit}')
    local_=$(g rev-parse -q --verify "$E" 2>/dev/null)
    if [ -z "$remote" ]; then
      printf 'G\tnone\t\n'
    elif [ "$remote" = "$local_" ]; then
      printf 'G\tsame\t\n'
    elif F=$(timeout 25 git -C "$H" -c gc.auto=0 -c maintenance.auto=false fetch --quiet --no-tags --no-write-fetch-head origin mac/result 2>&1); then
      if [ "$(g rev-parse -q --verify "$E" 2>/dev/null)" = "$remote" ]; then printf 'G\tfetched\t\n'
      else printf 'G\terror\tfetched, but origin/mac/result not updated\n'; fi
    else
      printf 'G\terror\t%s\n' "$(printf '%s' "$F" | one)"
    fi
  else
    printf 'RN\terror\t%s\n' "$(printf '%s' "$L" | one)"
  fi
fi

# Remote runs GitHub knows as check/<id> (from this or the last network query)
open=" $(printf '%s\n' "$REFS" | awk -F'\t' '$2 ~ /^check\// {sub("^check/", "", $2); printf "%s ", $2}')"

if g rev-parse -q --verify "$E^{commit}" >/dev/null 2>&1; then
  printf 'ME\t%s\t%s\n' "$(g rev-parse "$E")" "$(g log -1 --format=%ct "$E")"
  p=$(g show "$E:slot.md" 2>/dev/null | head -1 | one)
  [ -n "$p" ] && printf 'MP\t%s\n' "$p"
  g show "$E:message.md" 2>/dev/null | grep -v '^[[:space:]]*$' | tail -3 | while IFS= read -r l; do
    printf 'MM\t%s\n' "$(printf '%s' "$l" | one)"
  done
  # newest change per file under run/ (git log: newest first, first mention counts)
  n=0
  g log --format='C %ct' --name-only -n 400 "$E" -- run/ 2>/dev/null |
    awk '/^C [0-9]+$/ {t = $2; next} NF && !s[$0]++ {print t "\t" $0}' |
    while IFS="$(printf '\t')" read -r t f; do
      case "$f" in
        run/*.md) id=$(basename "$f" .md)
          case "$open" in *" $id "*) ;; *) [ "$n" -lt 5 ] || continue ;; esac
          n=$((n + 1))
          printf 'ML\t%s\t%s\t%s\n' "$id" "$t" "$(g show "$E:$f" 2>/dev/null | head -1 | one)" ;;
        run/*.accepted) id=$(basename "$f" .accepted)
          case "$open" in *" $id "*) ;; *) continue ;; esac
          printf 'MN\t%s\t%s\t%s\n' "$id" "$t" "$(g show "$E:$f" 2>/dev/null | head -1 | one)" ;;
      esac
    done
fi

# Commit time only for commits that are already here (otherwise the board shows the short hash)
# (no git log without hashes: with empty input it would fall back to HEAD)
here=$(printf '%s\n' "$REFS" | cut -f1 | grep -E '^[0-9a-f]{40}$' | sort -u |
  g cat-file --batch-check='%(objectname) %(objecttype)' 2>/dev/null | awk '$2 == "commit" {print $1}')
[ -n "$here" ] && printf '%s\n' "$here" | g log --no-walk=unsorted --stdin --format='MT%x09%H%x09%ct' 2>/dev/null

# Mailbox: read only, only files of the last 48 h or so (time stamp in the name, as post.sh sets it)
if [ -d "$POST/to-mac" ] && [ -d "$POST/to-pc" ]; then
  limit=$(date -d "@$((now - 176400))" +%Y%m%d-%H%M%S)
  set --
  for f in "$POST"/to-mac/*.md "$POST"/to-pc/*.md; do
    [ -f "$f" ] || continue
    [[ "$(basename "$f")" > "$limit" ]] && set -- "$@" "$f"
  done
  [ $# -gt 0 ] && awk '
    function emit() { if (id != "") printf "PO\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n", folder, id, kind, rt, ep, subj, first }
    function clean(s) { gsub(/[\t\r]/, " ", s); return s }
    FNR == 1 { emit(); id = kind = rt = ep = subj = first = ""; head = 1; k = split(FILENAME, part, "/"); folder = part[k - 1] }
    head && /^---$/ { head = 0; next }
    head {
      if (sub(/^ID: /, "")) id = clean($0)
      else if (sub(/^Kind: /, "")) kind = clean($0)
      else if (sub(/^Reply-to: /, "")) rt = clean($0)
      else if (sub(/^Epoch: /, "")) ep = clean($0)
      else if (sub(/^Subject: /, "")) subj = clean($0)
      next
    }
    first == "" && /[^[:space:]]/ { first = clean($0) }
    folder == "to-mac" && kind == "brief" {
      s = " " $0
      while (match(s, /[^A-Za-z0-9_\/.-](origin\/)?(builder|candidate)\/[A-Za-z0-9._-]+/)) {
        z = substr(s, RSTART + 1, RLENGTH - 1); s = substr(s, RSTART + RLENGTH)
        sub(/^origin\//, "", z); sub(/[.-]+$/, "", z)
        if (z !~ /\.(md|ts|tsx|sh|log|json|txt)$/ && !(id SUBSEP z in seen)) { seen[id, z] = 1; printf "PZ\t%s\t%s\n", id, z }
      }
    }
    END { emit() }
  ' "$@"
else
  printf 'PF\tmissing\n'
fi
exit 0
`

const num = (s: string | undefined): number => {
  const n = Number(s)
  return s !== undefined && s !== '' && Number.isFinite(n) ? n : 0
}

/** What a Mac query returns; the caller assembles `net` from this and the old state. */
export type MacPart = Omit<PipelineMacState, 'net' | 'error'> & {
  /** null = no network tick in this query */
  lsRemote: { ok: boolean; text: string } | null
  /** branches read, only if lsRemote.ok */
  refs: PipelineMacRef[]
  fetch: { kind: 'same' | 'fetched' | 'error' | 'none'; text: string } | null
}

export const parseMac = (out: string): MacPart => {
  const t: MacPart = {
    time: 0,
    offset: 0,
    resultSha: '',
    resultTime: 0,
    slot: '',
    message: [],
    runs: [],
    commitTime: {},
    post: [],
    postExists: true,
    named: {},
    lsRemote: null,
    refs: [],
    fetch: null,
  }
  const runs = new Map<string, PipelineMacRun>()
  const run = (id: string) => {
    const l = runs.get(id) ?? { id, result: '', resultTime: 0, accepted: '' }
    runs.set(id, l)
    return l
  }
  for (const line of out.split('\n')) {
    const f = line.split('\t')
    const kind = f[0]
    if (kind === 'Z') {
      t.time = num(f[1])
      const z = f[2] ?? ''
      const sign = z.startsWith('-') ? -1 : 1
      t.offset = sign * (num(z.slice(1, 3)) * 3600 + num(z.slice(3, 5)) * 60)
    } else if (kind === 'RN') {
      t.lsRemote = { ok: f[1] === 'ok', text: (f[2] ?? '').trim() }
    } else if (kind === 'R' && f.length >= 3) {
      t.refs.push({ sha: f[1] ?? '', name: f[2] ?? '' })
    } else if (kind === 'G') {
      const a = f[1]
      if (a === 'same' || a === 'fetched' || a === 'error' || a === 'none') t.fetch = { kind: a, text: (f[2] ?? '').trim() }
    } else if (kind === 'ME') {
      t.resultSha = f[1] ?? ''
      t.resultTime = num(f[2])
    } else if (kind === 'MP') {
      t.slot = (f[1] ?? '').trim()
    } else if (kind === 'MM') {
      const m = (f[1] ?? '').trim()
      if (m !== '') t.message.push(m)
    } else if (kind === 'ML' && f.length >= 4) {
      const l = run(f[1] ?? '')
      l.result = (f[3] ?? '').trim()
      l.resultTime = num(f[2])
    } else if (kind === 'MN' && f.length >= 4) {
      run(f[1] ?? '').accepted = (f[3] ?? '').trim()
    } else if (kind === 'MT' && f.length >= 3) {
      t.commitTime[f[1] ?? ''] = num(f[2])
    } else if (kind === 'PF') {
      t.postExists = false
    } else if (kind === 'PO' && f.length >= 8) {
      const folder = f[1] === 'to-pc' ? 'to-pc' : 'to-mac'
      t.post.push({
        folder,
        id: f[2] ?? '',
        kind: f[3] ?? '',
        replyTo: f[4] || '-',
        epoch: num(f[5]),
        subject: (f[6] ?? '').trim(),
        first: f.slice(7).join(' ').replace(/^#+\s*/, '').trim(),
      })
    } else if (kind === 'PZ' && f.length >= 3) {
      const id = f[1] ?? ''
      const list = t.named[id] ?? []
      if (!list.includes(f[2] ?? '')) list.push(f[2] ?? '')
      t.named[id] = list
    }
  }
  t.runs = [...runs.values()].filter(l => l.id !== '')
  return t
}

/** Window for briefs and questions: 48 h. */
export const WINDOW_S = 48 * 3600
/** After this many minutes without a receipt, post.sh reports "NO RECEIPT" (WAIT_MIN, default 20). */
export const NO_RECEIPT_MIN = 20
/** Without an acceptance mark after this many minutes the PC runs the job itself (mailbox rule). */
export const NOT_ACCEPTED_MIN = 5

export type MacBrief = {
  id: string
  subject: string
  epoch: number
  /** epoch of the first receipt, 0 = none */
  accepted: number
  /** first line of the newest answer, '' = none */
  result: string
  resultTime: number
  /** number of answers (kind answer) */
  answers: number
  /** epoch of a withdrawal by the lead, 0 = none */
  withdrawn: number
}

const newestFirst = (a: { epoch: number }, b: { epoch: number }) => b.epoch - a.epoch

/** A message of the lead that withdraws a brief (kind brief, Reply-to = the brief). */
const isWithdrawal = (p: PipelineMacPost) => p.kind === 'brief' && p.replyTo !== '-' && /withdrawn/i.test(p.subject)

/**
 * Briefs to the Mac of the last 48 h, newest first. Receipt = to-pc, kind receipt, Reply-to
 * = the brief; result = to-pc, kind answer, Reply-to = the brief (the newest counts). A withdrawal
 * ("… withdrawn") is not a line of its own but marks the brief it names.
 */
export const briefs = (m: Pick<PipelineMacState, 'post' | 'time'>): MacBrief[] => {
  const toMac = m.post.filter(p => p.folder === 'to-mac')
  const toPc = m.post.filter(p => p.folder === 'to-pc')
  return toMac
    .filter(p => p.kind === 'brief' && !isWithdrawal(p) && p.epoch > 0 && m.time - p.epoch <= WINDOW_S)
    .map(a => {
      const receipt = toPc.filter(p => p.kind === 'receipt' && p.replyTo === a.id).sort((x, y) => x.epoch - y.epoch)[0]
      const answers = toPc.filter(p => p.kind === 'answer' && p.replyTo === a.id).sort(newestFirst)
      const back = toMac.filter(p => isWithdrawal(p) && p.replyTo === a.id).sort(newestFirst)[0]
      return {
        id: a.id,
        subject: a.subject,
        epoch: a.epoch,
        accepted: receipt?.epoch ?? 0,
        result: answers[0] ? answers[0].first || answers[0].subject : '',
        resultTime: answers[0]?.epoch ?? 0,
        answers: answers.length,
        withdrawn: back?.epoch ?? 0,
      }
    })
    .sort(newestFirst)
}

/** Questions from the Mac to the lead (to-pc, kind question) of the last 48 h without an answer (to-mac, kind answer or brief). */
export const openQuestions = (m: Pick<PipelineMacState, 'post' | 'time'>): PipelineMacPost[] => {
  const answered = new Set(
    m.post.filter(p => p.folder === 'to-mac' && (p.kind === 'answer' || p.kind === 'brief')).map(p => p.replyTo),
  )
  return m.post
    .filter(p => p.folder === 'to-pc' && p.kind === 'question' && p.epoch > 0 && m.time - p.epoch <= WINDOW_S && !answered.has(p.id))
    .sort(newestFirst)
}

export type ResultWord = 'GREEN' | 'RED' | 'REJECTED' | 'ABORTED' | ''

/** Word from "RESULT: GREEN · …" (format: check script of the second machine, not part of the package; result branch mac/<nr>). */
export const resultWord = (line: string): ResultWord => {
  const m = /^\s*RESULT:\s*(GREEN|RED|REJECTED|ABORTED)\b/.exec(line)
  return (m?.[1] as ResultWord | undefined) ?? ''
}

/** Color per result: GREEN green, RED red, REJECTED/ABORTED yellow. */
export const resultColor = (w: ResultWord): 'success' | 'error' | 'warning' | undefined =>
  w === 'GREEN' ? 'success' : w === 'RED' ? 'error' : w === 'REJECTED' || w === 'ABORTED' ? 'warning' : undefined

export type MacRemoteRun = {
  id: string
  sha: string
  /** commit time of check/<id>, only if the commit is present locally; 0 = unknown */
  since: number
  /** clock time from run/<id>.accepted ("accepted 2025-11-29 12:18:16 · …"), '' = no mark */
  accepted: string
  hasMark: boolean
  result: string
}

/** Clock time HH:MM from the acceptance mark; "yes" if the mark carries no clock time. */
export const markClock = (line: string): string => /\b(\d{2}:\d{2}):\d{2}\b/.exec(line)?.[1] ?? 'yes'

/** Open branches check/* according to GitHub, with acceptance mark and result from mac/result. */
export const remoteOpen = (m: PipelineMacState): MacRemoteRun[] =>
  m.net.refs
    .filter(r => r.name.startsWith('check/'))
    .map(r => {
      const id = r.name.slice('check/'.length)
      const l = m.runs.find(x => x.id === id)
      return {
        id,
        sha: r.sha,
        since: m.commitTime[r.sha] ?? 0,
        accepted: l?.accepted ? markClock(l.accepted) : '',
        hasMark: (l?.accepted ?? '') !== '',
        result: l?.result ?? '',
      }
    })
    .sort((a, b) => b.since - a.since || a.id.localeCompare(b.id))

/** The last 5 finished remote runs (run/<id>.md present), newest first. */
export const remoteDone = (m: PipelineMacState): PipelineMacRun[] =>
  m.runs
    .filter(l => l.result !== '')
    .sort((a, b) => b.resultTime - a.resultTime)
    .slice(0, 5)

export type MacBranch = {
  name: string
  /** '' = not on GitHub according to the last ls-remote */
  sha: string
  /** commit time if the commit is present locally; 0 = not fetched */
  time: number
  /** named by a brief of the last 48 h */
  named: boolean
}

/** Service branches shown elsewhere on the board (results, mailbox). */
const SERVICE = new Set(['mac/result', 'mac/post'])

/**
 * Mac branches: all mac/* (except the service branches) and the branches a brief of the last 48 h
 * names. At the top are branches on GitHub whose state is not here yet (new since the last
 * fetch); after that newest first by commit time, for a named branch at least by the
 * time of the brief that names it (so a not yet pushed branch of a fresh brief is at the
 * top). At most `max` rows; `more` counts what is left out.
 */
export const macBranches = (m: PipelineMacState, max = 8): { rows: MacBranch[]; more: number } => {
  const sha = new Map(m.net.refs.map(r => [r.name, r.sha] as const))
  const namedTime = new Map<string, number>()
  for (const a of briefs(m)) {
    for (const z of m.named[a.id] ?? []) namedTime.set(z, Math.max(namedTime.get(z) ?? 0, a.epoch))
  }
  const names = new Set([...m.net.refs.filter(r => r.name.startsWith('mac/') && !SERVICE.has(r.name)).map(r => r.name), ...namedTime.keys()])
  const all = [...names].map((name): MacBranch & { rank: number; fresh: boolean } => {
    const s = sha.get(name) ?? ''
    const time = s ? (m.commitTime[s] ?? 0) : 0
    return { name, sha: s, time, named: namedTime.has(name), rank: Math.max(time, namedTime.get(name) ?? 0), fresh: s !== '' && time === 0 }
  })
  all.sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.rank - a.rank || a.name.localeCompare(b.name))
  const rows = all.slice(0, max).map(({ name, sha: s, time, named }) => ({ name, sha: s, time, named }))
  return { rows, more: Math.max(0, all.length - max) }
}

/** "Brief 3: A2.04 …" → "3 A2.04 …", so the number comes first and the column stays narrow. */
export const shortSubject = (b: string): string =>
  b
    .replace(/^Brief\s+(\d+[a-z]?)\s*:\s*/i, '$1 ')
    .replace(/^Addendum\s+(\d+[a-z]?)\s*:\s*/i, '$1 Addendum: ')
    .trim()
