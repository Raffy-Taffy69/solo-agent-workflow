// Engine room: a status line below the input, refreshed every 60 s — Windows commit charge,
// free memory in WSL, dev server (DEV_PORT, default 3100) reachable, busy test slots, orphaned next-server processes.
// /engine shows everything in detail (with PIDs and tree). /engine cleanup stops only the
// orphans just listed via `kill <pid>` — typing it is the owner's approval — and checks every
// PID once more right before stopping it. Otherwise the mod only reads.
import type { EngineInterface, Register } from 'claude-code'

import { DEV_PORT, TEST_SLOT_REL, TIME_ZONE } from './config'

const TICK = 60 * 1000
const WARN_THRESHOLD = 0.85

// One line per finding, fields separated by tab:
// W <commit-limit-kB> <free-kB>         Windows (Win32_OperatingSystem: TotalVirtualMemorySize, FreeVirtualMemory)
// M <available-kB> <total-kB>           /proc/meminfo MemAvailable, MemTotal
// P <http-code>                         curl on localhost:DEV_PORT (000 = not reachable)
// N <number of slot directories>
// S <slot> <run> <pid> <alive 0|1> <tree> <start-epoch>
// X <pid> <cwd> <reason> <runtime-s> <parent-pid>   per next-server; empty reason = fine
// Z <epoch>
// The kernel truncates the process name to 15 characters ("next-server (v1"), hence pgrep '^next-server'
// instead of pgrep -x next-server (which finds nothing). Never -f.
const SCRIPT_STATUS = String.raw`
PS=$(command -v powershell.exe 2>/dev/null || echo /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe)
w=$(timeout 10 "$PS" -NoProfile -NonInteractive -Command '$o=Get-CimInstance Win32_OperatingSystem; "$($o.TotalVirtualMemorySize) $($o.FreeVirtualMemory)"' 2>/dev/null | tr -d '\r')
set -- $w
case "$1$2" in ''|*[!0-9]*) ;; *) printf 'W\t%s\t%s\n' "$1" "$2" ;; esac
awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2} END {if (a != "") printf "M\t%s\t%s\n", a, t}' /proc/meminfo
printf 'P\t%s\n' "$(curl -s -o /dev/null -m 3 -w '%{http_code}' http://localhost:${DEV_PORT}/ 2>/dev/null)"
O="$HOME/${TEST_SLOT_REL}"
printf 'N\t%s\n' "$(ls -d "$O"/slot-*/ 2>/dev/null | wc -l)"
for f in "$O"/slot-*/who; do
  [ -f "$f" ] || continue
  pid=$(sed -n 's/^pid=//p' "$f" | head -1)
  alive=0
  [ -n "$pid" ] && [ -d "/proc/$pid" ] && alive=1
  printf 'S\t%s\t%s\t%s\t%s\t%s\t%s\n' "$(basename "$(dirname "$f")")" "$(sed -n 's/^run=//p' "$f" | head -1)" "$pid" "$alive" "$(sed -n 's/^tree=//p' "$f" | head -1)" "$(sed -n 's/^start=//p' "$f" | head -1)"
done
for pid in $(pgrep '^next-server'); do
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null)
  reason=""
  if [ -z "$cwd" ]; then reason="unclear"
  else
    case "$cwd" in
      *" (deleted)") reason="deleted" ;;
      *) [ -d "$cwd" ] || reason="missing" ;;
    esac
  fi
  printf 'X\t%s\t%s\t%s\t%s\t%s\n' "$pid" "$cwd" "$reason" "$(ps -o etimes= -p "$pid" | tr -d ' ')" "$(ps -o ppid= -p "$pid" | tr -d ' ')"
done
printf 'Z\t%s\n' "$(date +%s)"
`

// Stops the given PIDs, but only if each one is, right before, still a next-server
// whose working directory is deleted or missing (so a reused PID hits nothing else).
// Output per PID: KILLED <pid> <cwd> | ALIVE <pid> <cwd> | FOREIGN <pid> <name> | GONE <pid> | UNCLEAR <pid> | ERROR <pid>
const SCRIPT_CLEANUP = String.raw`
for pid in "$@"; do
  case "$pid" in ''|*[!0-9]*) continue ;; esac
  name=$(cat "/proc/$pid/comm" 2>/dev/null) || { echo "GONE $pid"; continue; }
  case "$name" in next-server*) ;; *) echo "FOREIGN $pid $name"; continue ;; esac
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null)
  [ -n "$cwd" ] || { echo "UNCLEAR $pid"; continue; }
  orphan=0
  case "$cwd" in *" (deleted)") orphan=1 ;; *) [ -d "$cwd" ] || orphan=1 ;; esac
  if [ "$orphan" = 1 ]; then
    if kill "$pid" 2>/dev/null; then echo "KILLED $pid $cwd"; else echo "ERROR $pid"; fi
  else
    echo "ALIVE $pid $cwd"
  fi
done
`

type Slot = { slot: string; run: string; pid: string; alive: boolean; tree: string; start: number }
type Next = { pid: string; cwd: string; reason: string; seconds: number; parent: string }
type Status = {
  windows?: { limitKb: number; freeKb: number }
  wsl?: { availableKb: number; totalKb: number }
  http: string
  slotsTotal: number
  slots: Slot[]
  next: Next[]
  time: number
}

const gb = (kb: number) => (kb / 1024 / 1024).toFixed(1)
const percent = (part: number, whole: number) => Math.round((part / whole) * 100)
const orphans = (s: Status) => s.next.filter(n => n.reason === 'deleted' || n.reason === 'missing')
const reachable = (s: Status) => s.http !== '' && s.http !== '000'

const duration = (s: number) =>
  s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`

const clock = (epochS: number) => {
  try {
    return new Date(epochS * 1000).toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
  } catch {
    return new Date(epochS * 1000).toISOString().slice(11, 16)
  }
}

const parse = (text: string): Status => {
  const s: Status = { http: '', slotsTotal: 0, slots: [], next: [], time: 0 }
  for (const line of text.split('\n')) {
    const f = line.split('\t')
    const t = (i: number) => f[i] ?? ''
    const num = (i: number) => Number(t(i)) || 0
    if (t(0) === 'W' && num(1) > 0) s.windows = { limitKb: num(1), freeKb: num(2) }
    else if (t(0) === 'M' && num(1) > 0) s.wsl = { availableKb: num(1), totalKb: num(2) }
    else if (t(0) === 'P') s.http = t(1)
    else if (t(0) === 'N') s.slotsTotal = num(1)
    else if (t(0) === 'S') s.slots.push({ slot: t(1), run: t(2), pid: t(3), alive: t(4) === '1', tree: t(5), start: num(6) })
    else if (t(0) === 'X' && /^\d+$/.test(t(1))) s.next.push({ pid: t(1), cwd: t(2), reason: t(3), seconds: num(4), parent: t(5) })
    else if (t(0) === 'Z') s.time = num(1)
  }
  return s
}

/** The status line: only fields with a source; whatever is missing (e.g. PowerShell does not answer) is left out. */
const line = (s: Status): string => {
  const parts: string[] = []
  if (s.windows) {
    const commit = s.windows.limitKb - s.windows.freeKb
    parts.push(`Windows ${gb(commit)}/${gb(s.windows.limitKb)} GB (${percent(commit, s.windows.limitKb)}%)`)
  }
  if (s.wsl) parts.push(`WSL free ${gb(s.wsl.availableKb)} GB`)
  parts.push(`${DEV_PORT} ${reachable(s) ? 'up' : 'down'}`)
  if (s.slotsTotal > 0) parts.push(`test slots ${s.slots.length}/${s.slotsTotal}`)
  const o = orphans(s).length
  parts.push(o > 0 ? `orphans ${o} · /engine` : 'orphans 0')
  return `Engine · ${parts.join(' · ')}`
}

const detailed = (s: Status): string => {
  const z: string[] = [`Engine room · as of ${s.time > 0 ? clock(s.time) : '?'}`]
  if (s.windows) {
    const commit = s.windows.limitKb - s.windows.freeKb
    z.push(
      `Windows commit charge: ${gb(commit)} of ${gb(s.windows.limitKb)} GB (${percent(commit, s.windows.limitKb)}% of the limit)` +
        ` — source: Win32_OperatingSystem, TotalVirtualMemorySize − FreeVirtualMemory`,
    )
  } else {
    z.push('Windows commit charge: no answer from PowerShell')
  }
  z.push(s.wsl ? `WSL available: ${gb(s.wsl.availableKb)} of ${gb(s.wsl.totalKb)} GB — source: /proc/meminfo MemAvailable` : 'WSL available: not readable')
  z.push(`Dev server ${DEV_PORT}: ${reachable(s) ? `reachable (HTTP ${s.http})` : 'not reachable'}`)
  z.push(`Test slots: ${s.slots.length} of ${s.slotsTotal} busy`)
  for (const p of s.slots) {
    const since = p.start > 0 && s.time > 0 ? ` · since ${clock(p.start)} (${duration(Math.max(0, s.time - p.start))})` : ''
    z.push(`  ${p.slot} · ${p.run || '?'}${since} · pid ${p.pid || '?'} ${p.alive ? 'running' : 'NOT running any more (who file left behind?)'} · tree ${p.tree || '?'}`)
  }
  z.push(`next-server processes: ${s.next.length}`)
  for (const n of s.next) {
    const state =
      n.reason === 'deleted' ? 'ORPHAN (tree deleted)' : n.reason === 'missing' ? 'ORPHAN (tree missing)' : n.reason === 'unclear' ? 'directory not readable' : 'fine'
    z.push(`  pid ${n.pid} · parent pid ${n.parent || '?'} · running for ${duration(n.seconds)} · tree ${n.cwd || '?'} · ${state}`)
  }
  const o = orphans(s)
  z.push(
    o.length === 0
      ? 'Orphans: none'
      : `Orphans: ${o.length} — /engine cleanup stops exactly these (kill ${o.map(n => n.pid).join(' ')})`,
  )
  return z.join('\n')
}

// State of this load (fresh after a reload): last status, query running, warning given.
let last: Status | undefined
let running = false
let warned = false

const query = async ($: EngineInterface): Promise<Status | undefined> => {
  const r = await $.process.run(['bash', '-c', SCRIPT_STATUS, 'engine-room-status'], { timeoutMs: 20000 })
  const s = parse(r.stdout)
  last = s
  $.ui.status(line(s))
  if (s.windows) {
    const share = (s.windows.limitKb - s.windows.freeKb) / s.windows.limitKb
    if (share > WARN_THRESHOLD && !warned) {
      warned = true
      $.ui.toast(
        `Windows commit charge at ${Math.round(share * 100)}% of the limit (${gb(s.windows.limitKb - s.windows.freeKb)} of ${gb(s.windows.limitKb)} GB) — risk that WSL crashes`,
        { timeoutMs: 15000 },
      )
    } else if (share <= WARN_THRESHOLD) {
      warned = false
    }
  }
  return s
}

const tick = async ($: EngineInterface) => {
  if (running) return
  running = true
  try {
    await query($)
  } catch {
    // Query failed: leave the old line, the next tick tries again.
  } finally {
    running = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'engine',
        description: 'Engine room: memory, dev server, test slots, orphans in detail; "cleanup" stops the orphans',
        argumentHint: '[cleanup]',
        immediate: true,
      })
    } catch {
      // Without the command at least the status line stays.
    }
    void tick($)
    $.clock.every(TICK, () => void tick($))
    return next(e)
  })

  on('command.run', { command: 'engine' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    if (word === '') {
      const s = await query($)
      return { text: s ? detailed(s) : 'Engine room: no answer.', isTextDisplayOnly: true }
    }
    if (word !== 'cleanup') {
      return { text: 'Engine room: please use /engine or /engine cleanup.' }
    }
    if (e.origin.kind !== 'composer' && e.origin.kind !== 'bridge') {
      return { text: 'Engine room: cleanup only works when the owner types the command themselves.' }
    }
    const status = last ?? (await query($))
    const list = status ? orphans(status) : []
    if (list.length === 0) return { text: 'Engine room: no orphans listed — nothing stopped.' }
    const r = await $.process.run(['bash', '-c', SCRIPT_CLEANUP, 'engine-room-cleanup', ...list.map(n => n.pid)], { timeoutMs: 10000 })
    const stopped: string[] = []
    const left: string[] = []
    for (const z of r.stdout.split('\n')) {
      const [word2 = '', pid = '', ...rest] = z.trim().split(' ')
      if (word2 === '') continue
      if (word2 === 'KILLED') stopped.push(`  pid ${pid} · tree ${rest.join(' ')}`)
      else if (word2 === 'ALIVE') left.push(`  pid ${pid}: no longer an orphan (tree ${rest.join(' ')} exists) — not stopped`)
      else if (word2 === 'FOREIGN') left.push(`  pid ${pid}: now belongs to "${rest.join(' ')}" — not stopped`)
      else if (word2 === 'GONE') left.push(`  pid ${pid}: had already ended`)
      else if (word2 === 'UNCLEAR') left.push(`  pid ${pid}: directory not readable — not stopped`)
      else left.push(`  pid ${pid}: kill failed`)
    }
    void tick($)
    const text = [
      stopped.length > 0 ? `Stopped (kill): ${stopped.length}\n${stopped.join('\n')}` : 'Nothing stopped.',
      left.length > 0 ? `Not stopped:\n${left.join('\n')}` : '',
    ].filter(Boolean).join('\n')
    return { text }
  })
}
