// Test cases: seven commands that must pass, blocking cases per
// rule, and the behaviour on errors (let through), for agents (rule a only) and with the guardrail switched off.
// Under the guardrail sits a simulated engine: it counts which commands really ran.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

const H = '/srv/user/code/project'
const TREE = '/srv/user/code/project-wt-v12b'

type World = {
  /** a test slot checks the main directory */
  busy?: boolean
  /** answer of the push script: EMPTY | MATCH candidate/8 | NONE 3 | ERROR */
  push?: string
  /** process.run fails */
  broken?: boolean
  /** guardrail switched off */
  off?: boolean
  /** working directory of the session */
  cwd?: string
  /** store unreadable (store.get fails) */
  storeBroken?: boolean
}

const world = (on: On, w: World = {}) => {
  const ran: string[] = []
  const scripts: string[] = []
  const cwd = { queries: 0 }
  if (w.storeBroken) on('store.get', () => ({ deny: 'store broken' }))
  else mock.store(on, w.off ? { off: true } : {})
  mock.env(on, { HOME: '/srv/user' })
  mock.clock(on, { now: Date.UTC(2025, 10, 22, 12, 0) })
  on('session.cwd', () => {
    cwd.queries++
    return { value: w.cwd ?? H }
  })
  on('process.run', (_, e) => {
    const script = e.argv[2] ?? ''
    scripts.push(script.includes('test-slots') ? 'busy' : 'push')
    if (w.broken) return { deny: 'process broken' }
    const stdout = script.includes('test-slots')
      ? w.busy ? 'BUSY slot-2 lead-k9\n' : 'FREE\n'
      : `${w.push ?? 'EMPTY'}\n`
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', (_, e) => {
    ran.push(e.tool === 'Bash' ? e.command : String(e.tool))
    return { result: {} }
  })
  return { ran, scripts, cwd }
}

const bash = async ($: Engine, command: string, agentId?: string) => {
  const r = await $.tool.call(agentId === undefined ? { tool: 'Bash', command } : { tool: 'Bash', command, agentId })
  return `${r.deny ?? ''}${r.text ?? ''}`
}

// ---- Must pass (from the brief) ----

test('test case: git merge with message, main directory not busy, passes', async ($, on) => {
  const w = world(on, { busy: false })
  const cmd = 'git merge --no-ff -q -m "Merge K-7: V-12 + V-13 (customer pages)" candidate/7'
  await bash($, cmd)
  expect(w.ran).toEqual([cmd])
  expect(w.scripts).toEqual(['busy'])
})

test('test case: git push origin main with a matching candidate passes', async ($, on) => {
  const w = world(on, { push: 'MATCH candidate/8' })
  await bash($, 'git push -q origin main')
  expect(w.ran).toEqual(['git push -q origin main'])
  expect(w.scripts).toEqual(['push'])
})

test('unrelated test cases pass, without a process call', async ($, on) => {
  const w = world(on, { busy: true, push: 'NONE 3' })
  const cases = [
    '/tmp/batch-run-k8/start3100.sh --run k8',
    'for p in $(pgrep -x next-server); do kill $p; done',
    'git worktree remove ~/code/project-wt-v12b',
    'cat file | head -40',
    'grep -c foo bar',
  ]
  for (const f of cases) await bash($, f)
  expect(w.ran).toEqual(cases)
  expect(w.scripts).toEqual([])
})

// ---- More cases that pass ----

test('text in quotes and heredocs is not a command', async ($, on) => {
  const w = world(on, { busy: true })
  const cases = [
    'git commit -q -m "Rule: never use pkill -f"',
    "grep -rn 'pkill -f' docs/",
    "cat > note.md <<'EOF'\npkill -f next\ngit merge candidate/1\nEOF",
    'pgrep -x next-server; tail -f /tmp/log',
    'echo done # pkill -f would be wrong',
  ]
  for (const f of cases) await bash($, f)
  expect(w.ran).toEqual(cases)
})

test('checkout in another worktree passes, even if the main directory is busy', async ($, on) => {
  const w = world(on, { busy: true })
  const cases = [
    `git -C ${TREE} checkout -q builder/v12b`,
    'git -C ~/code/project-wt-v12b merge main',
    `cd ${TREE} && git pull`,
  ]
  for (const f of cases) await bash($, f)
  expect(w.ran).toEqual(cases)
  expect(w.scripts).toEqual([])
})

test('push of other branches or without a difference passes', async ($, on) => {
  const w = world(on, { push: 'NONE 3' })
  await bash($, 'git push origin candidate/8')
  await bash($, 'git push -u origin builder/v15')
  expect(w.ran).toHaveLength(2)
})

test('push main without a difference in app passes', async ($, on) => {
  const w = world(on, { push: 'EMPTY' })
  await bash($, 'git push origin main')
  expect(w.ran).toEqual(['git push origin main'])
})

// This case used to be "agents are exempt" (pkill -f from an agent went through).
// A later change reversed that: rule a applies to agents too, rules b and c still do not.
test('agents: git merge in the busy main directory passes, without a check', async ($, on) => {
  const w = world(on, { busy: true, push: 'NONE 2' })
  await bash($, 'git merge candidate/9', 'a1')
  await bash($, `git -C ${H} reset --hard HEAD`, 'a1')
  await bash($, 'git push origin main', 'a1')
  expect(w.ran).toEqual(['git merge candidate/9', `git -C ${H} reset --hard HEAD`, 'git push origin main'])
  expect(w.scripts).toEqual([])
  expect(w.cwd.queries).toBe(0)
})

test('switched off lets everything through', async ($, on) => {
  const w = world(on, { off: true, busy: true, push: 'NONE 2' })
  await bash($, 'pkill -f next')
  await bash($, 'git merge candidate/9')
  await bash($, 'git push origin main')
  expect(w.ran).toHaveLength(3)
})

test('an error in the guardrail lets through (process call fails)', async ($, on) => {
  const w = world(on, { broken: true, busy: true, push: 'NONE 2' })
  await bash($, 'git merge candidate/9')
  await bash($, 'git push origin main')
  expect(w.ran).toEqual(['git merge candidate/9', 'git push origin main'])
})

test('an unclear answer from the push script lets through', async ($, on) => {
  const w = world(on, { push: 'ERROR' })
  await bash($, 'git push origin main')
  expect(w.ran).toHaveLength(1)
})

test('an unknown directory (variable) lets through', async ($, on) => {
  const w = world(on, { busy: true })
  await bash($, 'cd "$TREE" && git merge candidate/9')
  expect(w.ran).toHaveLength(1)
})

// ---- Blocking cases ----

test('rule a: pkill -f / pgrep -f in any form is blocked', async ($, on) => {
  const w = world(on)
  const cases = [
    'pkill -f "next dev"',
    'pgrep -af next-server',
    'sudo pkill -9 -f vitest',
    'kill $(pgrep -f next-server)',
    'for p in $(pgrep -fl node); do kill $p; done',
    'pgrep --full vitest | xargs kill',
    'ps aux | grep x; /usr/bin/pkill -f -u user node',
    'echo "$(pkill -f next)"',
  ]
  for (const f of cases) expect(await bash($, f)).toContain('rule a')
  expect(w.ran).toEqual([])
})

test('rule a: -f as the value of another option does not count', async ($, on) => {
  const w = world(on)
  await bash($, 'pgrep -u user -x node')
  await bash($, 'pkill -KILL -x next-server')
  expect(w.ran).toHaveLength(2)
})

test('rule b: merge, pull, checkout in the main directory while a test slot is busy', async ($, on) => {
  const w = world(on, { busy: true, cwd: TREE })
  const cases = [
    `cd ${H} && git merge --no-ff -q candidate/9`,
    `git -C ${H} pull`,
    `git -C ~/code/project checkout main`,
    `cd ${H}/app && git checkout -- package.json`,
  ]
  for (const f of cases) {
    const t = await bash($, f)
    expect(t).toContain('rule b')
    expect(t).toContain('slot-2')
  }
  expect(w.ran).toEqual([])
})

test('rule b: from the main directory as the session directory', async ($, on) => {
  const w = world(on, { busy: true })
  expect(await bash($, 'git merge candidate/9')).toContain('rule b')
  expect(w.ran).toEqual([])
})

test('rule c: push main without a matching candidate is blocked', async ($, on) => {
  const w = world(on, { push: 'NONE 4' })
  for (const f of ['git push -q origin main', 'git push origin HEAD:main', 'git push origin +main']) {
    const t = await bash($, f)
    expect(t).toContain('rule c')
    expect(t).toContain('4 changed')
  }
  expect(w.ran).toEqual([])
})

// ---- Added later: rule b extended by switch, reset --hard, rebase, stash pop/apply ----
// Per form: blocked in the main directory while a test slot is busy, free in another worktree.

const NEW_FORMS: [string, string, string][] = [
  ['switch', 'git switch main', 'git switch'],
  ['reset --hard', 'git reset --hard HEAD', 'git reset --hard'],
  ['rebase', 'git rebase main', 'git rebase'],
  ['stash pop', 'git stash pop', 'git stash pop'],
  ['stash apply', 'git stash apply stash@{0}', 'git stash apply'],
]

for (const [form, cmd, inMessage] of NEW_FORMS) {
  test(`rule b (new): git ${form} blocked in the main directory, free in a worktree`, async ($, on) => {
    const w = world(on, { busy: true, cwd: TREE })
    const block = await bash($, cmd.replace(/^git /, `git -C ${H} `))
    expect(block).toContain('rule b')
    expect(block).toContain('slot-2')
    expect(block).toContain(inMessage)
    expect(block).toContain('git -C <tree>')
    const free = cmd.replace(/^git /, `git -C ${TREE} `)
    await bash($, free)
    expect(w.ran).toEqual([free])
    // Blocked after the script's answer; the worktree needs no script at all.
    expect(w.scripts).toEqual(['busy'])
  })
}

test('rule b (new): from the main directory as the session directory and after cd', async ($, on) => {
  const w = world(on, { busy: true })
  expect(await bash($, 'git rebase -i main')).toContain('rule b')
  expect(await bash($, `cd ${H}/app && git switch -c new`)).toContain('rule b')
  expect(await bash($, 'git stash -q pop')).toContain('rule b')
  expect(w.ran).toEqual([])
})

test('rule b (new): reset without --hard and stash push/list/show stay free, without a check', async ($, on) => {
  const w = world(on, { busy: true })
  const cases = [
    'git reset HEAD file.ts',
    'git reset --soft HEAD~1',
    'git reset -q',
    'git stash',
    'git stash -q',
    'git stash push -m "interim"',
    'git stash list',
    'git stash show -p',
  ]
  for (const f of cases) await bash($, f)
  expect(w.ran).toEqual(cases)
  expect(w.scripts).toEqual([])
})

// ---- Added later: rule a for agents too ----

test('agent: pkill -f next is blocked, the message leads on instead of stopping', async ($, on) => {
  const w = world(on, { busy: true })
  const t = await bash($, 'pkill -f next', 'a1')
  expect(t).toContain('rule a')
  expect(t).toContain("ss -ltnpH 'sport = :3100'")
  expect(t).toContain('pgrep -x <name>')
  expect(t).toContain('kill <pid>')
  expect(t).toContain('neither a question back nor an abort')
  expect(t).toContain('carry on with your task')
  expect(t.includes('/guardrail off')).toBe(false)
  expect(w.ran).toEqual([])
  expect(w.scripts).toEqual([])
  expect(w.cwd.queries).toBe(0)
})

test('agent: all forms of rule a are blocked', async ($, on) => {
  const w = world(on)
  const cases = ['pgrep -af next-server', 'kill $(pgrep -f vitest)', 'sudo pkill -9 -f node', 'pgrep --full x | xargs kill']
  for (const f of cases) expect(await bash($, f, 'agent-builder-7')).toContain('rule a')
  expect(w.ran).toEqual([])
})

test('agent: pgrep -x next-server and other commands pass, without a process call', async ($, on) => {
  const w = world(on, { busy: true })
  const cases = [
    'pgrep -x next-server',
    'for p in $(pgrep -x next-server); do kill $p; done',
    "ss -ltnpH 'sport = :3100'",
    'git status --short',
    'grep -rn "pkill -f" docs/',
  ]
  for (const f of cases) await bash($, f, 'a1')
  expect(w.ran).toEqual(cases)
  expect(w.scripts).toEqual([])
  expect(w.cwd.queries).toBe(0)
})

test('agent: an error in the guardrail lets through (store unreadable)', async ($, on) => {
  const w = world(on, { storeBroken: true })
  await bash($, 'pkill -f next', 'a1')
  expect(w.ran).toEqual(['pkill -f next'])
})

test('rule a: the safe way names the port, not ^next-server', async ($, on) => {
  world(on)
  const t = await bash($, 'pkill -f next-server')
  expect(t).toContain("ss -ltnpH 'sport = :3100'")
  expect(t.includes("'^next-server'")).toBe(false)
})

// ---- Switch ----

const commandWorld = async ($: Engine, on: On, w: World = {}) => {
  const ww = world(on, w)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: H, surface: 'terminal', isInteractive: true })
  return ww
}

const DISPLAY = { isFullscreen: false, columns: 100 }
const PROGRAM = { kind: 'plugin', name: 'other-mod' } as const
const OWNER = { kind: 'composer' } as const

const guardrail = async ($: Engine, args: string, origin: typeof PROGRAM | typeof OWNER = OWNER) =>
  (await $.command.run({ command: 'guardrail', args, origin, presentation: DISPLAY })).text ?? ''

test('/guardrail show names state and rules', async ($, on) => {
  await commandWorld($, on)
  const text = await guardrail($, 'show')
  expect(text).toContain('Guardrail: ON')
  expect(text).toContain('pkill -f')
})

test('/guardrail show lists the last block', async ($, on) => {
  await commandWorld($, on)
  await bash($, 'pkill -f next')
  expect(await guardrail($, '')).toContain('rule a · pkill -f next')
})

test('/guardrail off from a program is refused', async ($, on) => {
  await commandWorld($, on)
  expect(await guardrail($, 'off', PROGRAM)).toContain('only works when the owner')
  expect(await bash($, 'pkill -f next')).toContain('rule a')
})

test('/guardrail off applies to agents too, an agent block is remembered with its id', async ($, on) => {
  const w = await commandWorld($, on)
  expect(await bash($, 'pkill -f next', 'agent-reviewer-3')).toContain('rule a')
  expect(await guardrail($, 'show')).toContain('agent agent-reviewer-3')
  expect(await guardrail($, 'off')).toContain('is off')
  await bash($, 'pkill -f next', 'agent-reviewer-3')
  expect(w.ran).toEqual(['pkill -f next'])
})

test('/guardrail off and on from the owner switches', async ($, on) => {
  const w = await commandWorld($, on)
  expect(await guardrail($, 'off')).toContain('is off')
  await bash($, 'pkill -f next')
  expect(w.ran).toEqual(['pkill -f next'])
  expect(await guardrail($, 'show')).toContain('Guardrail: OFF')
  expect(await guardrail($, 'on')).toContain('back on')
  expect(await bash($, 'pkill -f next')).toContain('rule a')
  expect(w.ran).toEqual(['pkill -f next'])
})
