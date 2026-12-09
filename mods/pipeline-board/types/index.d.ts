// State of the pipeline board: one snapshot per query (every 20 s while the side panel is open).
// Every number comes from a file, a command or $.agent.list(); whatever has no source is left out.

/** One lane of the batch run (s1 … sN, sl, prelane, vp, count, sldb, secrets). */
export type PipelineLane = {
  name: string
  state: 'running' | 'green' | 'red'
  /** finished test files according to the file lines in the lane log (only meaningful for test lanes) */
  done: number
  /** files of the lane; 0 = no total (lane without test files) */
  total: number
  /** where `total` comes from: the line "Test Files … (N)" or the split from the start line */
  source: 'vitest' | 'split' | ''
  /** exit code from `<lane>.end` or the log line; null = still running */
  rc: number | null
  /** run time in minutes from `<lane>.end` or the log line; null = still running */
  minutes: number | null
}

export type PipelineRun = {
  /** file name of the batch-run log in work/lead/ */
  log: string
  id: string
  /** clock time from the batch-run start line (HH:MM:SS) */
  start: string
  /** start as epoch seconds (test-slot `who` start=), 0 = unknown */
  startEpoch: number
  tree: string
  /** branch of the tree according to `git worktree list` */
  candidate: string
  files: number
  serial: number
  batches: number
  /** expected `--skipped F/C` from the start line, '' = not given */
  expectedSkipped: string
  state: 'running' | 'finished' | 'gone'
  /** exit code from "Command finished, exit code n", null = not finished */
  rc: number | null
  lanes: PipelineLane[]
  /** result lines: Total, SUM CHECK, RED/GREEN, Duration */
  result: string[]
  /** duration of the last finished batch runs in minutes (newest first, at most 20) */
  previous: number[]
}

export type PipelineReport = {
  file: string
  line: string
  /** date from the file name (YYYY-MM-DD) */
  date: string
  /** modification time of the file, epoch seconds */
  mtime: number
}

export type PipelineBranch = {
  branch: string
  tree: string
  builder: PipelineReport | null
  reviewer: PipelineReport | null
  /** tip of the branch is already in `main` (`git merge-base --is-ancestor`) */
  inMain: boolean
}

export type PipelineSlot = {
  slot: string
  /** empty = free */
  run: string
  tree: string
  /** epoch seconds from `start=`, 0 = unknown */
  start: number
  /** is the process from `pid=` still running? */
  alive: boolean
}

export type PipelineAgent = {
  id: string
  type: string
  description: string
  status: string
  /** epoch milliseconds */
  start: number
  model: string
  cwd: string
  /** first line of the progress (`label`), '' if equal to the description */
  label: string
  /** context of the agent in tokens (`tokenCount`), 0 = no measurement yet (since 0.5.0) */
  context: number
  /** context window of its model (`contextWindowSize`), 0 = unknown */
  window: number
  /** output tokens of all its requests (sum of `usage[].output_tokens`), -1 = unknown */
  output: number
}

/** A finished agent of this session (lane under "Done", since 0.5.0). */
export type PipelineFinished = {
  id: string
  type: string
  description: string
  status: 'completed' | 'failed' | 'killed'
  /** epoch milliseconds */
  start: number
}

/**
 * Run times of earlier runs of the same type (agents: transcripts in ~/.claude/projects/; batch run:
 * Duration lines of the logs): middle half, i.e. 25th to 75th percentile, linear interpolation.
 */
export type PipelineEstimate = {
  /** 25th percentile in minutes; 0 if n is below 4 */
  from: number
  /** 75th percentile in minutes; 0 if n is below 4 */
  to: number
  /** number of measured runs */
  n: number
}

/** A subagent of another live Claude session, still open according to that session's transcript. */
export type PipelineForeign = {
  /** session id (~/.claude/sessions/<pid>.json `sessionId`) */
  session: string
  /** name of the session (`name`, e.g. project-app-0c) */
  sessionName: string
  id: string
  /** `agentType` from meta.json */
  type: string
  /** `description` from meta.json */
  description: string
  /** `model` from meta.json, made readable */
  model: string
  /** first timestamp in the transcript, epoch milliseconds; 0 = unknown */
  start: number
  /** last change of the transcript (agent-*.jsonl, `stat -c %Y`), epoch seconds; 45 min or more ago = "quiet" */
  last: number
}

export type PipelineState = {
  /** time of the query, epoch seconds (shell `date +%s`) */
  time: number
  /** offset of local time from UTC in seconds (shell `date +%z`) */
  offset: number
  run: PipelineRun | null
  branches: PipelineBranch[]
  slots: PipelineSlot[]
  /** since 0.5.2: switch `fastlane` present? and number of waiting entries in `queue-k`; missing in older values */
  fastlane?: { on: boolean; waiting: number }
  agents: PipelineAgent[]
  /** finished agents of this session, the newest six (since 0.5.0) */
  finished: PipelineFinished[]
  /** open subagents of other live sessions under ~/code/ */
  foreign: PipelineForeign[]
  estimate: Record<string, PipelineEstimate>
  /** when the estimate was last measured, epoch seconds; 0 = never */
  estimateTime: number
  /** error message of the last query, '' = none */
  error: string
}

/** A subscription window according to `session.measure` (`rateLimits`), only if the engine reports it. */
export type PipelineLimit = {
  /** `five_hour`, `seven_day`, `spend_limit` … */
  kind: string
  /** 0–100 */
  percent: number
  /** reset, epoch milliseconds; 0 = not reported */
  reset: number
}

/** Context fill, subscription limits and cost of the session from `session.measure`. */
export type PipelineContext = {
  /** null = no fill reported yet */
  tokens: number | null
  window: number
  /** empty = none reported (no subscription or no answer yet) */
  limits: PipelineLimit[]
  /** session cost in US dollars (`cost.usd`, the engine's estimate); null = not reported */
  cost: number | null
}

/** What an agent loop is doing right now, from the event `tool.call` (since 0.5.0). */
export type PipelineTool = {
  /** tool of the last call (Bash, Read, …) */
  tool: string
  /** display: description of the call, otherwise shortened input (command, file, pattern) */
  text: string
  /** since 0.5.1: raw command (Bash), only for detecting "just waiting"; missing in older values */
  command?: string
  /** start of the last call, $.clock in milliseconds */
  since: number
  /** true while the last call has not returned yet */
  open: boolean
  /** tool calls since the board has been watching this agent */
  calls: number
}

/** The main session (lead): is it working right now (turn.start to turn.complete)? */
export type PipelineLead = {
  working: boolean
  /** $.clock in milliseconds, 0 = unknown */
  since: number
}

/** Where a builder or reviewer works, from its brief text (prompt, otherwise brief file). */
export type PipelineAssignment = {
  /** work/lead/…-brief-….md, '' = none named */
  brief: string
  /** builder/… or reviewer/…, '' = not unambiguous */
  branch: string
  /** absolute path of the tree, '' = not named */
  tree: string
  /** work/builder/….md or work/reviewer/….md, '' = not named */
  report: string
  /** id of the test run (`docs/scripts/test-slot.sh <id>`), '' = not named */
  runId: string
}

/** Findings from the subagent transcript (agent-<id>.jsonl). */
export type PipelineTranscript = {
  /** last change of the file, epoch seconds */
  last: number
  /** number of tool calls (tool_use) */
  calls: number
  /** last tool, '' = none */
  tool: string
  text: string
  /** since 0.5.1: raw command (Bash), only for detecting "just waiting" */
  command: string
  /** last call still without a result */
  open: boolean
}

/** Git findings for an agent's branch. Read only (rev-parse, reflog, rev-list, show, status without lock). */
export type PipelineFacts = {
  branch: string
  /** resolved tree (from the assignment or `git worktree list`), '' = none */
  tree: string
  branchExists: boolean
  treeExists: boolean
  /** oldest reflog entry of the branch = the point where it was created; '' = no reflog */
  start: string
  /** commits on top of `start`; -1 = unknown */
  commits: number
  /** report file in the branch, '' = none found */
  report: string
  /** first line of the report in the branch, '' = none */
  reportLine: string
  /** changed files in the tree outside work/ and test cases (reviewer only); -1 = not measured */
  changed: number
}

/** Entry of the test-slot queue (~/<TEST_SLOT_REL>/queue/*, hooks/config.ts). */
export type PipelineQueueEntry = {
  run: string
  tree: string
  alive: boolean
}

/** Running test process (vitest, test-slot, playwright) with its working directory. */
export type PipelineProcess = {
  cwd: string
}

/** Second query (since 0.5.0): transcripts, assignments, git findings of the session's own agents. */
export type PipelineAgentState = {
  assignment: Record<string, PipelineAssignment>
  transcript: Record<string, PipelineTranscript>
  facts: Record<string, PipelineFacts>
  queue: PipelineQueueEntry[]
  processes: PipelineProcess[]
  /** compactions of the main session according to its transcript; null = not readable */
  compactions: number | null
  error: string
}

/** A branch on GitHub according to `git ls-remote --heads origin` (only mac/*, check/*, builder/*, candidate/*). */
export type PipelineMacRef = {
  name: string
  sha: string
}

/** Network part: at most every 90 s, only while the panel is open. */
export type PipelineMacNet = {
  /** last attempt (failed ones too), $.clock in milliseconds; 0 = never */
  attempt: number
  /** last successful `ls-remote`, epoch seconds (shell `date +%s`); 0 = never */
  time: number
  refs: PipelineMacRef[]
  /** error of the last `ls-remote`, '' = none */
  error: string
  /** outcome of the last `git fetch origin mac/result`: same = not needed, '' = never tried */
  fetch: 'same' | 'fetched' | 'error' | 'none' | ''
  fetchText: string
  /** time of the last fetch attempt, epoch seconds */
  fetchTime: number
}

/** Header of a mail file from ~/<MAILBOX_REL>/to-mac/ or to-pc/ (format: post.sh, function `send`). */
export type PipelineMacPost = {
  folder: 'to-mac' | 'to-pc'
  id: string
  kind: string
  /** `-` = none */
  replyTo: string
  /** header line `Epoch:`; 0 = missing */
  epoch: number
  subject: string
  /** first non-empty line after `---` */
  first: string
}

/** A remote run according to mac/result: run/<id>.accepted and run/<id>.md. */
export type PipelineMacRun = {
  id: string
  /** first line of run/<id>.md, '' = no result yet */
  result: string
  /** commit time of the newest change to run/<id>.md, epoch seconds */
  resultTime: number
  /** first line of run/<id>.accepted, '' = no acceptance mark */
  accepted: string
}

export type PipelineMacState = {
  /** epoch seconds (shell `date +%s`) */
  time: number
  offset: number
  /** origin/mac/result in the local repo, '' = missing */
  resultSha: string
  /** commit time of origin/mac/result, epoch seconds */
  resultTime: number
  /** first line of slot.md, '' = file missing */
  slot: string
  /** last three non-empty lines of message.md */
  message: string[]
  runs: PipelineMacRun[]
  /** commit time per hash, only for commits present locally */
  commitTime: Record<string, number>
  /** mail files of the last 48 h or so */
  post: PipelineMacPost[]
  /** false if the mailbox (~/<MAILBOX_REL>) is missing */
  postExists: boolean
  /** branches (builder/*, candidate/*) named by a brief to the Mac: brief id → branches */
  named: Record<string, string[]>
  net: PipelineMacNet
  /** error of the Mac query itself, '' = none */
  error: string
}

declare module 'claude-code' {
  interface PluginState {
    'pipeline-board': {
      state: Shaped<PipelineState | null>
      context: Shaped<PipelineContext | null>
      /** since 0.5.0: what each agent loop is doing right now (key: agentId) */
      tool: Shaped<Record<string, PipelineTool>>
      /** since 0.5.0: main session working / waiting */
      lead: Shaped<PipelineLead>
      /** since 0.5.0: transcripts, assignments and git findings of the session's own agents */
      agentState: Shaped<PipelineAgentState | null>
      /** true once the owner has closed the board in this session: then do not reopen it automatically */
      closed: boolean
      /** section "Mac" (since 0.4.0) */
      mac: Shaped<PipelineMacState | null>
    }
  }
}
