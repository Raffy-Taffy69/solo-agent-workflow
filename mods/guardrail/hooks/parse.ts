// Splits a Bash command into simple commands (words), the way the shell reads it:
// quotes, heredocs, comments and command substitutions ($(…), `…`) are
// respected. Whatever is in quotes is just a value — "never pkill -f" in a
// commit message is therefore not a pkill call. Pure text work, no outside access.

export type Word = {
  /** the value after removing the quotes */
  value: string
  /** contains $ variables or command substitution — the real value is only known at run time */
  unclear: boolean
}

/** A simple command: its words in order. */
export type Piece = Word[]

// Finds the closing parenthesis for "$("; returns the content and the position after it.
const paren = (text: string, start: number): [string, number] => {
  let depth = 1
  let i = start
  while (i < text.length) {
    const c = text[i]
    if (c === '\\') { i += 2; continue }
    if (c === "'") { const j = text.indexOf("'", i + 1); i = j < 0 ? text.length : j + 1; continue }
    if (c === '(') depth++
    if (c === ')') { depth--; if (depth === 0) return [text.slice(start, i), i + 1] }
    i++
  }
  return [text.slice(start), text.length]
}

const backtick = (text: string, start: number): [string, number] => {
  const j = text.indexOf('`', start)
  return j < 0 ? [text.slice(start), text.length] : [text.slice(start, j), j + 1]
}

/** Splits the command; nested commands ($(…), `…`) are appended as pieces of their own. */
export const split = (text: string, depth = 0): Piece[] => {
  const pieces: Piece[] = []
  const inner: string[] = []
  const heredocs: { end: string; tabs: boolean }[] = []
  let current: Word[] = []
  let value = ''
  let inWord = false
  let unclear = false

  const wordEnd = () => {
    if (inWord) current.push({ value, unclear })
    value = ''
    inWord = false
    unclear = false
  }
  const cut = () => {
    wordEnd()
    if (current.length > 0) pieces.push(current)
    current = []
  }

  let i = 0
  while (i < text.length) {
    const c = text[i] ?? ''
    const n = text[i + 1] ?? ''

    if (c === '\\') {
      if (n === '\n') { i += 2; continue }
      value += n
      inWord = true
      i += 2
      continue
    }
    if (c === "'") {
      const j = text.indexOf("'", i + 1)
      const end = j < 0 ? text.length : j
      value += text.slice(i + 1, end)
      inWord = true
      i = end + 1
      continue
    }
    if (c === '"') {
      inWord = true
      i++
      while (i < text.length && text[i] !== '"') {
        const d = text[i] ?? ''
        if (d === '\\' && i + 1 < text.length) { value += text[i + 1]; i += 2; continue }
        if (d === '$' && text[i + 1] === '(') {
          const [content, after] = paren(text, i + 2)
          inner.push(content)
          unclear = true
          i = after
          continue
        }
        if (d === '`') {
          const [content, after] = backtick(text, i + 1)
          inner.push(content)
          unclear = true
          i = after
          continue
        }
        if (d === '$') unclear = true
        value += d
        i++
      }
      i++
      continue
    }
    if (c === '$' && n === '(') {
      const [content, after] = paren(text, i + 2)
      inner.push(content)
      unclear = true
      inWord = true
      i = after
      continue
    }
    if (c === '`') {
      const [content, after] = backtick(text, i + 1)
      inner.push(content)
      unclear = true
      inWord = true
      i = after
      continue
    }
    if (c === '$') {
      unclear = true
      value += c
      inWord = true
      i++
      continue
    }
    if (c === '#' && !inWord) {
      const j = text.indexOf('\n', i)
      i = j < 0 ? text.length : j
      continue
    }
    if (c === '\n') {
      cut()
      i++
      // Skip heredoc content: up to the line that contains only the end word.
      while (heredocs.length > 0) {
        const h = heredocs.shift()
        if (h === undefined) break
        while (i < text.length) {
          const j = text.indexOf('\n', i)
          const line = text.slice(i, j < 0 ? text.length : j)
          i = j < 0 ? text.length : j + 1
          if ((h.tabs ? line.replace(/^\t+/, '') : line) === h.end) break
        }
      }
      continue
    }
    if (c === '<' && n === '<' && text[i + 2] !== '<') {
      wordEnd()
      i += 2
      const tabs = text[i] === '-'
      if (tabs) i++
      while (text[i] === ' ' || text[i] === '\t') i++
      let end = ''
      while (i < text.length && !/[\s;&|()<>]/.test(text[i] ?? '')) {
        const d = text[i] ?? ''
        if (d !== "'" && d !== '"' && d !== '\\') end += d
        i++
      }
      if (end) heredocs.push({ end, tabs })
      continue
    }
    // "&" in redirections (2>&1, &>file, >&2) belongs to the word.
    if (c === '&' && (n === '>' || text[i - 1] === '>' || text[i - 1] === '<')) {
      value += c
      inWord = true
      i++
      continue
    }
    if (c === ';' || c === '&' || c === '|' || c === '(' || c === ')') {
      cut()
      i++
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      wordEnd()
      i++
      continue
    }
    value += c
    inWord = true
    i++
  }
  cut()

  if (depth < 4) for (const t of inner) pieces.push(...split(t, depth + 1))
  return pieces
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

// Prefixes behind which the actual command stands, with their options that take a value.
const PREFIX: Record<string, string[]> = {
  sudo: ['-u', '-g', '-h', '-p', '-C', '-U', '-r', '-t', '-D'],
  env: ['-u', '-C', '-S'],
  nohup: [],
  exec: ['-a'],
  command: [],
  builtin: [],
  time: ['-f', '-o'],
  nice: ['-n'],
  ionice: ['-c', '-n', '-p'],
  timeout: ['-s', '-k'],
  xargs: ['-I', '-n', '-P', '-d', '-L', '-E', '-a', '-s'],
  stdbuf: ['-i', '-o', '-e'],
  setsid: [],
  then: [], do: [], else: [], elif: [], if: [], while: [], until: [], '!': [], '{': [], '}': [],
}

const base = (w: string) => w.slice(w.lastIndexOf('/') + 1)

/** The actual command of a piece: name (without path) and its arguments. */
export const command = (st: Piece): { name: string; args: Word[] } | undefined => {
  let i = 0
  while (i < st.length) {
    const w = st[i]?.value ?? ''
    if (ASSIGNMENT.test(w)) { i++; continue }
    const name = base(w)
    const withValue = PREFIX[name]
    if (withValue === undefined) break
    i++
    while (i < st.length && (st[i]?.value ?? '').startsWith('-')) {
      const o = st[i]?.value ?? ''
      i++
      if (withValue.includes(o)) i++
    }
    if (name === 'timeout' && /^\d/.test(st[i]?.value ?? '')) i++
    while (name === 'env' && ASSIGNMENT.test(st[i]?.value ?? '')) i++
  }
  const head = st[i]
  if (head === undefined) return undefined
  return { name: base(head.value), args: st.slice(i + 1) }
}

/** Remove redirections (2>&1, >file, > file) from the arguments. */
export const withoutRedirects = (args: Word[]): Word[] => {
  const out: Word[] = []
  for (let i = 0; i < args.length; i++) {
    const w = args[i]?.value ?? ''
    if (/^\d*(>>?|<|&>>?|>&|<<<)$/.test(w)) { i++; continue }
    if (/^\d*[<>]/.test(w) || /^&>/.test(w)) continue
    out.push(args[i] as Word)
  }
  return out
}

// pgrep/pkill: short options that take a value (the rest of the group is then the value).
const WITH_VALUE = new Set(['d', 'g', 'G', 'P', 's', 't', 'u', 'U', 'F', 'r'])

/** Does a pkill/pgrep call have the option -f (also -af, -fl, --full)? */
export const hasFullMatch = (name: string, args: Word[]): boolean => {
  for (const a of args) {
    const w = a.value
    if (w === '--') return false
    if (w === '--full') return true
    if (w.startsWith('--') || !/^-[A-Za-z0-9]/.test(w)) continue
    const group = w.slice(1)
    // pkill -9, -KILL, -SIGTERM, -RTMIN+1: a signal, not options.
    if (name === 'pkill' && /^([0-9]+|[A-Z][A-Z0-9+-]*)$/.test(group)) continue
    for (const ch of group) {
      if (ch === 'f') return true
      if (WITH_VALUE.has(ch)) break
    }
  }
  return false
}

/** Resolve a path: absolute, ~, or relative to `baseDir`; undefined if unknown. */
export const resolvePath = (baseDir: string | undefined, path: string, home: string | undefined): string | undefined => {
  let p = path
  if (p === '~' || p.startsWith('~/')) {
    if (!home) return undefined
    p = home + p.slice(1)
  } else if (p.startsWith('~')) {
    return undefined
  }
  if (!p.startsWith('/')) {
    if (baseDir === undefined) return undefined
    p = `${baseDir}/${p}`
  }
  const parts: string[] = []
  for (const t of p.split('/')) {
    if (t === '' || t === '.') continue
    if (t === '..') parts.pop()
    else parts.push(t)
  }
  return `/${parts.join('/')}`
}

export type GitCall = {
  /** the subcommand (merge, pull, push …) */
  sub: string
  /** arguments after the subcommand, without redirections */
  rest: Word[]
  /** directory git works in; undefined if it cannot be determined reliably */
  dir: string | undefined
}

export type Found = {
  /** pkill/pgrep with -f, the name per occurrence */
  fullMatch: string[]
  git: GitCall[]
}

/**
 * Finds everything in the command that the guardrail judges: pkill/pgrep with -f and git calls
 * with their working directory (follows `cd`/`pushd` in the same command and `git -C`).
 */
export const find = (text: string, sessionDir: string | undefined, home: string | undefined): Found => {
  const found: Found = { fullMatch: [], git: [] }
  let dir = sessionDir
  for (const st of split(text)) {
    const b = command(st)
    if (b === undefined) continue
    const args = withoutRedirects(b.args)
    if (b.name === 'cd' || b.name === 'pushd') {
      const target = args.find(a => !a.value.startsWith('-') || a.value === '-')
      if (target === undefined) dir = home
      else if (target.unclear || target.value === '-') dir = undefined
      else dir = resolvePath(dir, target.value, home)
      continue
    }
    if (b.name === 'pkill' || b.name === 'pgrep') {
      if (hasFullMatch(b.name, args)) found.fullMatch.push(b.name)
      continue
    }
    if (b.name !== 'git') continue
    let d = dir
    let i = 0
    let sub: string | undefined
    while (i < args.length) {
      const w = args[i]?.value ?? ''
      if (w === '-C') {
        const p = args[i + 1]
        d = p === undefined || p.unclear ? undefined : resolvePath(d, p.value, home)
        i += 2
        continue
      }
      if (w === '-c' || w === '--namespace' || w === '--config-env') { i += 2; continue }
      if (w === '--git-dir' || w === '--work-tree') { d = undefined; i += 2; continue }
      if (w.startsWith('--git-dir=') || w.startsWith('--work-tree=')) { d = undefined; i++; continue }
      if (w.startsWith('-')) { i++; continue }
      sub = w
      break
    }
    if (sub !== undefined) found.git.push({ sub, rest: args.slice(i + 1), dir: d })
  }
  return found
}

/** Does `git push …` name the branch main as target (main, HEAD:main, +main, refs/heads/main)? */
export const pushesMain = (rest: Word[]): boolean => {
  const free: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]?.value ?? ''
    if (w === '-o' || w === '--push-option' || w === '--receive-pack' || w === '--exec') { i++; continue }
    if (w.startsWith('-')) continue
    free.push(w)
  }
  // The first free word is the target repository (origin), the branches follow.
  return free.slice(1).some(r => /(^|[:+])(refs\/heads\/)?main$/.test(r))
}
