# Infrastructure — hooks, settings, test slots, scripts

What each part is for and which accident made it necessary. The rule behind it: **whatever went
wrong once gets a guard that prevents it next time — quietly, as long as nothing
happens.** A guard that fires constantly gets switched off and then protects nothing at all.

Placeholders: `<code-dir>/<project>` is the project folder (template: `$HOME/code/project`),
`<source-dir>/` the code subfolder with `package.json` (in hooks, scripts and mods the variable
`APP`, default `app` — not to be confused with the agent `app`), `<user>` or `<home>` your own home folder.
Every file with places you have to adjust carries a comment `ADJUST:` there.

## Overview

```
~/.claude/                        (global, for all projects)
  settings.json                   ← template/global-settings.json
  hooks/guard-destructive.sh      ← template/.claude/hooks/global/
  statusline.sh, sound.sh         ← template/.claude/hooks/global/
  mods/<mod>/                     ← mods/  (see mods/README.md)

<project>/                        (per project)
  .claude/settings.json           ← template/.claude/settings.json
  .claude/hooks/                  after-edit.sh, pre-commit.sh, plan-reminder.sh
  docs/scripts/                   test slot, throwaway DB, start gate, batch run, backup …
  plan/check-plan.sh              (part of the project plan, called by plan-reminder.sh)

$HOME/code/.test-slots/           runtime folder of the test slots (created by test-slot.sh)
$HOME/code/.check-lock            legacy lock (folder; whoever creates it stops all slots)
$HOME/code/project-wt-<short>/    worktree per slice (git worktree)
```

## Hooks

| Hook | Event | Does | Reason |
|---|---|---|---|
| `.claude/hooks/after-edit.sh` | PostToolUse `Edit\|Write\|MultiEdit` | formats the changed file, runs linter and type check for it only; errors go back to Claude via exit 2 | errors only surfaced at the end in the full check chain; third-party templates read an environment variable that does not exist and never checked anything |
| `.claude/hooks/pre-commit.sh` | PreToolUse `Bash` (only `git commit`) | stops on `.env` files, secret patterns, invisible characters, a status page that is too long; never names the value | a commit in a worktree went through unchecked because the hook only looked at the main tree; during merges a test fake committed long ago stopped every branch |
| `.claude/hooks/plan-reminder.sh` | Stop | reminds once per session to bring the plan up to date (`plan/check-plan.sh`), and warns once if `docs/status.md` has more than 60 lines or more than one `## ITEM 0` | the plan lagged behind the status; the status page grew until nobody read it any more |
| `~/.claude/hooks/guard-destructive.sh` | PreToolUse `Bash` (global) | asks (does not block) on `rm -r`, `--delete`, `DROP/TRUNCATE`, `DELETE FROM`, sending mail | an unread test run sent a real e-mail; a backup was nearly deleted |
| `~/.claude/sound.sh` | Stop, Notification, AskUserQuestion; mod agent-alarm | plays a system sound | you work on the side and otherwise do not notice that Claude is waiting |
| `~/.claude/statusline.sh` | status line | folder, branch (with `*` on changes), model, context bar, 5-h and weekly limit, cost | context and limits should always be visible without asking |

`ADJUST:` in the hooks: `APP` (code subfolder), the check tools (prettier, eslint, tsc, prisma
from `node_modules/.bin`), the secret patterns in `pre-commit.sh`, the path of the character guard
(`<source-dir>/scripts/check-chars.mjs` — supplied by the project itself; if it is missing, the part is
skipped), `EXEMPT_DIRS` and `DELETE_RULES_OFF` in `guard-destructive.sh` (template: protect
everywhere), operating system in `sound.sh` and `statusline.sh` (`date -d` is GNU).

## Settings

**Project — `template/.claude/settings.json`**
- `permissions.allow`: what may run without asking — read/commit git, check chain (`npm run
  check*`, `test`, `build`), database commands of development, test-slot and throwaway-DB calls,
  cleaning up throwaway containers `reviewer-*`/`builder-*`, measuring memory.
- `permissions.deny`: what may **never** run — `git remote add`, `prisma db push`, `prisma migrate
  reset`, `docker compose down`, `rm -rf`, reading or editing `.env`, deleting volumes and containers of the
  dev database (`project-db`, `project_*`).
  Reason for the list: every pattern stands for a way in which your own dev database or
  credentials can get lost.
- `hooks`: the three project hooks above.
- ADJUST: container names, npm script names, path `~/code/project` in the test-slot entries.
  If the code subfolder is not called `app`, also rewrite the patterns `./app/.env`, `app/.next` etc. in `allow`
  and `deny` — otherwise `deny` silently no longer protects the credentials.
  JSON allows no comments — that is why the explanations are here.

**Global — `template/global-settings.json`** (becomes `~/.claude/settings.json`)
- `env.CLAUDE_CODE_PLUGIN_DIRS`: the mods, absolute paths, replace `<home>`.
- `permissions.allow`: only reading commands (`cat`, `grep`, `jq`, `curl -sI` …).
- `model` / `advisorModel` / `modelSettings`: default model and effort (reasoning:
  `docs/models.md`). `language`: answer language.
- `hooks`: sound on Stop/Notification/question, `guard-destructive.sh` before every Bash command.
- `statusLine`: `~/.claude/statusline.sh`.
- Deliberately **not** in the template: credentials of any kind, personal marketplaces and
  domain plugins, environment descriptions for auto mode (everyone writes those for themselves).

## Check infrastructure (`docs/scripts/`)

The problem all these scripts solve: **several agents build at the same time, each wants to run the
full check chain, but the machine has only limited memory, and all share one
dev database.** Without order, memory ran full, runs emptied each other's
database, and results were not reproducible.

| Script | What for | Reason |
|---|---|---|
| `test-slot.sh` (zsh) | queue for test runs: at most two **slots** (slot 2 only with the switch file `second-slot`), plus the **fast lane** `slot-k` for small runs (`--small`, with a time limit, accepts no full run). Only the frontmost takes a slot, nobody overtakes; the slot is released by the run itself; **nothing is killed**. Switches of the lead as files: `paused`, `order`, `fastlane`. Reports leftover throwaway DBs after the run. | several full runs at the same time filled memory; a lock set by hand stayed behind after a crash; under WSL the boot time drifts, a live holder counted as orphaned (hence the process start as id); a run with a single test file waited a long time behind full runs (hence the fast lane) |
| `start-gate.sh` (zsh) | starts a command only when memory pressure is low enough (template: pressure ≤ 2, ≥ 25 % free), otherwise aborts after 30 min with 75. `--assess` provides the **one** threshold for `test-slot.sh`. | runs started at high pressure despite the manual rule; a limit that was too strict stopped everything on a small machine — thresholds are calibrated on your own machine |
| `measure-memory.zsh` | loaded via `source`: pressure, free share, swap — on macOS via `sysctl`, on Linux/WSL via `/proc/meminfo` and PSI, in uniform levels | two machines with different operating systems, but only one threshold |
| `throwaway-db.sh` (zsh) | redirects the database address of a command to its **own throwaway database** (with its own shadow for migrations): `--create`, `--drop-after`, `--drop`, `--list-old` (dry run), `--psql`, `--dump`. The only permitted way to read the `.env` — never shows a value. | runs emptied the shared dev database for each other; agents read the `.env`; hundreds of throwaway DBs were left behind; the migration tool emptied the shared shadow |
| `batch-run.sh` (zsh) + `batch-run-serial.txt` | checks the same scope as the full chain, but distributed: pre-lane serial → n test batches (`--shard`) each with its own throwaway DB → **serial lane** from `batch-run-serial.txt` → **sum check** (every test file exactly once, case count as counted) → drop; last line `rc=` | the full run computed on one core for over an hour; two batches with their own dev server in the same folder collided (such files belong in the serial lane, otherwise abort with rc=2); under load single timeouts were exceeded (`--timeout`) |
| `clone.sh` | cheap copy (APFS clone or `cp --reflink=auto`), e.g. `node_modules` into a fresh worktree; rejects git folders | a run cloned the whole main folder including `.env` (several GB) into a tree |
| `backup.sh` | backup: tar archive without `.env`, certificates, `node_modules`, `.next` (with a check), git mirror, archives older than 30 days removed, copy to an external disk with checksum comparison | a backup is the precondition before agents may delete; after renaming the disk its path was skipped silently |
| `night-run.sh` (zsh) | several `claude -p --agent …` briefs one after another under the legacy lock, each with a spending limit; merges and pushes nothing; key only from the keychain | a background run waited for the terminal, stopped and held the lock all night (hence `< /dev/null`) — **uses API credit: present every expense to the owner beforehand** |

**The principle of `batch-run-serial.txt`:** a test file goes into the serial lane if
it (1) starts its own dev server, (2) compares times, (3) breaks under load or
(4) locks tables. The list starts empty in your own project; `batch-run.sh` reports what is missing.

### Usage (always in the background, output into a log file)

```
cd <tree>/<source-dir> && <code-dir>/<project>/docs/scripts/test-slot.sh --db project_builder_a2_01 \
    builder-a2-01 ../docs/scripts/throwaway-db.sh --create --drop-after npm run check \
    > <notes-dir>/check.log 2>&1
```

- Always call `test-slot.sh` via the **absolute path in the main folder** (all trees share
  the same slots).
- The code subfolder lies **one level** below the project root (`<tree>/<source-dir>`): `batch-run.sh`
  and the calls above find `throwaway-db.sh` via `../docs/scripts/`.
- Batch-run logs of the lead go to `work/lead/YYYY-MM-DD-k<n>-batch.log` (single runs:
  `-single.log`); the mod pipeline-board reads the newest `*-batch.log` there.
- `night-run.sh` uses the legacy lock `$HOME/code/.check-lock` instead of a slot; that works because
  `test-slot.sh` respects the legacy lock and blocks **both** slots on it.

### What the project itself has to supply

The scripts assume (named in their comments, not included here): Postgres in Docker
with container `project-db` and role script `db-init/01-roles.sql`, Prisma, npm chain `check`
with sub-steps `check:*`, the npm scripts `db:queue` and `db:rollback`, vitest with
`--shard`, Next.js dev server in test cases (`tests/dev-server.ts`), journey checks under
`tests/journeys/`, own test cases for start gate and throwaway DB, optionally the character guard
`<source-dir>/scripts/check-chars.mjs`. **ADJUST:** with another stack keep the logic
(queue, own database per run, sum check) and swap the stack-specific lines —
the header blocks of the scripts say where.

## One accident, one guard — the list in one sentence per part

- Own session ended by `pkill -f` → mod `guardrail`, rule a.
- Test run falsified by `git checkout` in the main folder → `guardrail`, rule b; agents
  work only in their own worktree.
- Unchecked code nearly pushed → `guardrail`, rule c; push only via a checked
  `candidate/*` branch (`docs/workflow.md`).
- Memory full, machine crashed → `test-slot.sh`, `start-gate.sh`, mod `engine-room`.
- Database emptied by each other → `throwaway-db.sh`.
- Secret nearly committed → `pre-commit.sh`, `deny` on `.env`.
- Real e-mail from a test run → `guard-destructive.sh`.
- Agent hung silently for hours → mod `agent-alarm`.
- Context full, thread lost → mod `limit-band` (handover before `/clear`).
