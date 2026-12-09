// Guardrail: blocks three kinds of Bash commands that have already caused damage in the project
// or can cause it — each with one sentence of reason and the safe way. Rule a
// (pkill/pgrep -f) also applies to agents, rules b and c only in the main session.
// Everything else passes unchanged.
//
// Safety principle "when in doubt, let it through": every error in the guardrail itself (crash,
// timeout, unreadable state, unknown directory) lets the command through. It blocks
// only on a clear match. Switch: /guardrail off|on|show (typed by the owner only).
//
// Reads only: test-slot files, git state. Changes nothing except its own store.
import type { EngineInterface, Register } from 'claude-code'

import { APP, DEV_PORT, PROJECT_REL, TEST_SLOT_REL, TIME_ZONE } from './config'
import { find, pushesMain } from './parse'
import type { GitCall } from './parse'

// Main directory of the project: $HOME/PROJECT_REL (hooks/config.ts). Without HOME rule b does not apply.
const mainDirFrom = (home: string | undefined) => (home ? `${home}/${PROJECT_REL}` : undefined)
const MAX_BLOCKS = 10

// (b) Is the directory the main directory, and is a test slot currently checking its app tree?
// Output: BUSY <slot> <run> | FREE | OTHER. A who file whose pid is no longer alive
// counts as left behind and does not block.
const SCRIPT_BUSY = String.raw`
top=$(git -C "$1" rev-parse --show-toplevel 2>/dev/null) || { echo OTHER; exit 0; }
[ "$top" = "$2" ] || { echo OTHER; exit 0; }
for w in "$HOME"/${TEST_SLOT_REL}/slot-*/who; do
  [ -f "$w" ] || continue
  grep -qxE "tree=$2/${APP}/?" "$w" || continue
  pid=$(sed -n 's/^pid=//p' "$w" | head -1)
  if [ -n "$pid" ] && [ ! -d "/proc/$pid" ]; then continue; fi
  echo "BUSY $(basename "$(dirname "$w")") $(sed -n 's/^run=//p' "$w" | head -1)"
  exit 0
done
echo FREE
`

// (c) Does main have something in app/ that origin/main does not, and is there no candidate/* branch
// with exactly this app tree? Output: EMPTY | MATCH <branch> | NONE <count> | ERROR.
const SCRIPT_PUSH = String.raw`
cd "$1" 2>/dev/null || { echo ERROR; exit 0; }
d=$(git diff --name-only origin/main..main -- ${APP} 2>/dev/null) || { echo ERROR; exit 0; }
[ -z "$d" ] && { echo EMPTY; exit 0; }
t=$(git rev-parse --verify -q 'main:${APP}') || { echo ERROR; exit 0; }
k=$(git for-each-ref --format='%(objectname):${APP} %(refname:short)' refs/heads/candidate/ \
  | git cat-file --batch-check='%(objectname) %(rest)' | awk -v t="$t" '$1 == t { print $2; exit }')
[ -n "$k" ] && { echo "MATCH $k"; exit 0; }
echo "NONE $(printf '%s\n' "$d" | grep -c .)"
`

type Verdict = { rule: 'a' | 'b' | 'c'; reason: string; way: string }
type Block = { time: number; rule: string; command: string; agent?: string }

// Safe way for rule a. More detailed for agents, so they can carry on without asking back.
const WAY_A_MAIN = `Find the dev server by its port: ss -ltnpH 'sport = :${DEV_PORT}' gives the pid (a name like next-server would also hit the test servers of running batch runs). Other processes by their exact name (pgrep -x <name>). Then kill <pid> specifically.`
const WAY_A_AGENT =
  `Find the dev server by its port: ss -ltnpH 'sport = :${DEV_PORT}' gives the pid. ` +
  `Other processes by their exact name: pgrep -x <name> (note: the kernel truncates process names to 15 characters, ` +
  `the dev server is called "next-server (v1" there — so pgrep -x next-server does not find it, use the port). ` +
  `Then kill <pid> specifically.`

// (b) Which git calls swap files in the working directory? Returns the label for the
// message, otherwise undefined. `git reset` without --hard and `git stash` (push, list, show, drop)
// stay free.
const changesTree = (g: GitCall): string | undefined => {
  if (['merge', 'pull', 'checkout', 'switch', 'rebase'].includes(g.sub)) return g.sub
  if (g.sub === 'reset' && g.rest.some(w => w.value === '--hard')) return 'reset --hard'
  if (g.sub === 'stash') {
    const what = g.rest.find(w => !w.value.startsWith('-'))?.value
    if (what === 'pop' || what === 'apply') return `stash ${what}`
  }
  return undefined
}

const inMainDir = (dir: string, main: string) => dir === main || dir.startsWith(`${main}/`)

// agent: true if the command comes from an agent (agentId set). Then only rule a applies:
// no session directory, no git, no process call — agents send many commands.
const judge = async ($: EngineInterface, cmd: string, agent: boolean): Promise<Verdict | undefined> => {
  // Fast path: without pkill, pgrep (or git in the main session) there is nothing to check.
  if (!(agent ? /(pkill|pgrep)/ : /(pkill|pgrep|git)/).test(cmd)) return undefined
  if ((await $.store.get('off')) === true) return undefined

  // The directory only matters for rules b and c; the parser recognises -f without a directory too.
  const session = agent ? undefined : await $.session.cwd()
  const home = agent ? undefined : await $.env.get('HOME')
  const found = find(cmd, session, home)

  const v = found.fullMatch[0]
  if (v !== undefined) {
    return {
      rule: 'a',
      reason:
        v === 'pkill'
          ? 'pkill -f matches against the whole command line, including your own shell, whose command contains the search word — so the call ends your own session.'
          : 'pgrep -f matches against the whole command line and therefore also lists your own shell, whose command contains the search word — a kill on that list ends your own session.',
      way: agent ? WAY_A_AGENT : WAY_A_MAIN,
    }
  }
  if (agent) return undefined // Rules b and c apply only in the main session.

  const main = mainDirFrom(home)
  for (const g of found.git) {
    const kind = changesTree(g)
    if (kind !== undefined && g.dir !== undefined && main !== undefined && inMainDir(g.dir, main)) {
      const r = await $.process.run(['bash', '-c', SCRIPT_BUSY, 'guardrail', g.dir, main], { timeoutMs: 3000 })
      const [word, slot = '?', run = '?'] = r.stdout.trim().split(/\s+/)
      if (word === 'BUSY') {
        return {
          rule: 'b',
          reason: `Test slot ${slot} (${run}) is checking the main directory in one go right now; git ${kind} swaps the files under the running test and falsifies the run.`,
          way: `Wait until ${slot} is free (~/${TEST_SLOT_REL}/${slot}/who disappears), or work in your own worktree: git -C <tree> ${kind} … (new tree: git worktree add …).`,
        }
      }
    }
    if (g.sub === 'push' && g.dir !== undefined && pushesMain(g.rest)) {
      const r = await $.process.run(['bash', '-c', SCRIPT_PUSH, 'guardrail', g.dir], { timeoutMs: 4000 })
      const [word, count = '?'] = r.stdout.trim().split(/\s+/)
      if (word === 'NONE') {
        return {
          rule: 'c',
          reason: `main has ${count} changed file(s) in ${APP}/ compared with origin/main, and no candidate/* branch has exactly this ${APP} state — the code would go out unchecked.`,
          way: `First have a candidate/<nr> branch at exactly this state checked (batch run) and merge it, then push.`,
        }
      }
    }
  }
  return undefined
}

const clockTime = (ms: number) => {
  try {
    return new Date(ms).toLocaleString('en-GB', {
      timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return new Date(ms).toISOString().slice(5, 16).replace('T', ' ')
  }
}

const remember = async ($: EngineInterface, v: Verdict, cmd: string, agent: string | undefined) => {
  const what = agent === undefined ? 'a command' : 'an agent command'
  $.ui.toast(`Guardrail blocked ${what} (rule ${v.rule}): ${cmd.slice(0, 60)}`)
  const old = await $.store.get('blocks')
  const list = Array.isArray(old) ? (old as Block[]) : []
  const entry: Block = { time: await $.clock.now(), rule: v.rule, command: cmd.slice(0, 120) }
  if (agent !== undefined) entry.agent = agent.slice(0, 40)
  await $.store.set('blocks', [...list, entry].slice(-MAX_BLOCKS))
}

const SHOW_RULES = [
  'Only Bash is blocked, only on a clear match:',
  '  a) pkill -f / pgrep -f in any form — otherwise ends your own shell (main session and agents)',
  '  b) git merge / pull / checkout / switch / rebase / reset --hard / stash pop|apply in the main directory while a test slot checks the main directory (main session only)',
  `  c) git push … main when ${APP}/ has changed compared with origin/main and no candidate/* branch has exactly this state (main session only)`,
  'Errors in the guardrail itself let the command through.',
].join('\n')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'guardrail',
        description: 'Guardrail: off, on or show (state and last blocks)',
        argumentHint: 'off|on|show',
        immediate: true,
      })
      if ((await $.store.get('off')) === true) $.ui.status('Guardrail OFF · /guardrail on')
    } catch {
      // Without the command the guardrail still works; nothing to do.
    }
    return next(e)
  })

  on('command.run', { command: 'guardrail' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    if (word === 'off' || word === 'on') {
      // Only the owner's own typing (terminal or remote control) switches — never Claude or another mod.
      if (e.origin.kind !== 'composer' && e.origin.kind !== 'bridge') {
        return { text: 'Guardrail: switching only works when the owner types the command themselves.' }
      }
      if (word === 'off') {
        await $.store.set('off', true)
        $.ui.status('Guardrail OFF · /guardrail on')
        return { text: 'Guardrail is off — until you type /guardrail on (also applies to new sessions).' }
      }
      await $.store.delete('off')
      $.ui.status(undefined)
      return { text: 'Guardrail is back on.' }
    }
    if (word !== '' && word !== 'show') {
      return { text: 'Guardrail: please use /guardrail off, /guardrail on or /guardrail show.' }
    }
    const off = (await $.store.get('off')) === true
    const old = await $.store.get('blocks')
    const blocks = Array.isArray(old) ? (old as Block[]) : []
    const lines = [
      `Guardrail: ${off ? 'OFF' : 'ON'}`,
      SHOW_RULES,
      blocks.length === 0
        ? 'Nothing blocked so far.'
        : `Last blocks:\n${blocks.slice(-5).reverse().map(s => `  ${clockTime(s.time)} · rule ${s.rule} · ${s.command.slice(0, 70)}${typeof s.agent === 'string' ? ` · agent ${s.agent}` : ''}`).join('\n')}`,
      `Switch: /guardrail ${off ? 'on' : 'off'}`,
    ]
    return { text: lines.join('\n'), isTextDisplayOnly: true }
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    // Agents (subagents, team members): rule a only, see judge.
    const agent = e.agentId
    let verdict: Verdict | undefined
    try {
      verdict = await judge($, e.command, agent !== undefined)
    } catch {
      verdict = undefined // when in doubt, let it through
    }
    if (verdict === undefined) return next(e)
    try {
      await remember($, verdict, e.command, agent)
    } catch {
      // Remembering is a nice-to-have; the block applies anyway.
    }
    const head = `Guardrail (the owner's mod) blocked this command (rule ${verdict.rule}). Reason: ${verdict.reason} Safe way: ${verdict.way} `
    if (agent !== undefined) {
      // An agent should not stop or ask back, but carry on with the safe way.
      return {
        deny:
          head +
          `This is not a fault and needs neither a question back nor an abort: take the safe way, carry on with your task ` +
          `and mention the block in one line of your report. Do not work around it (no bash -c, no script with pkill -f/pgrep -f).`,
      }
    }
    return {
      deny: head + `Please do not work around it (not via bash -c or an agent either). Only the owner can switch it off with /guardrail off.`,
    }
  }).catch(($, e, next) => next(e)) // error or timeout in the guardrail: let it through
}
