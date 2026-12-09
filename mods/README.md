# Mods — what they show, why they exist, how to set them up

A **mod** is a small plugin that changes Claude Code itself: a band above the input, a
sidebar, a status line, a guard in front of Bash commands. The six mods here belong to the
"lead + agents" way of working (see `template/docs/workflow.md`). They mostly **read**; what they
change or block is stated below for each mod.

| Mod | Shows / does | Reason (why it exists) |
|---|---|---|
| `pipeline-board` | Sidebar "pipeline" (`/board`): head card of the lead (context until handover, cost, subscription limits), every project agent as a card with clock, current tool and phase bar (builder: brief → tree → built → test run → report; reviewer: read → probes → counter-check → report), plus **Now · Waiting · Done**: batch-run lanes, test slots and queue, builder branches, agents of other sessions, the second machine. | With several agents in parallel it was no longer visible who was working, who was waiting for their test run and who was silently stuck. The board makes the state readable instead of something you have to ask for. |
| `limit-band` | Band above the input: context fill up to the handover threshold (250k tokens) and the account's usage limits; notice at 80% and 90%. From the threshold on, Claude gets the brief to write a handover; after `/clear` the brief to read it first. | A full context makes long sessions imprecise; without a fixed handover point, status and open threads were lost at `/clear`. |
| `agent-alarm` | Notice and sound as soon as an agent starts its report under `work/<agent>/<today>-*.md` with `RESULT:`, `VERDICT:`, `CUT:` or `DECISION:`; plus "probably stuck" by a fixed rule (45 min of silence, no test run, no node process in the tree), at most once per agent and hour. | Reason: an agent that was waiting "for its own background run" hung silently for hours, and finished reports went unnoticed. |
| `decision-box` | Band "◆ n waiting for you · /signoff": counts slices in `plan/tasks.json` with `waiting.kind == "owner"` or `signoff.state == "open"`. `/signoff` has Claude present them as a choice menu. | The owner's decisions got lost in the plan; the box makes them visible and workable without opening the plan. |
| `guardrail` | Blocks three kinds of Bash commands, with a reason and a safe way: (a) `pkill -f`/`pgrep -f` (also in agents), (b) main session only: `git merge/pull/checkout/switch/rebase/reset --hard/stash pop|apply` in the main directory while a test slot is checking it, (c) main session only: `git push … main` when the code directory has changed and no `candidate/*` branch has exactly this state. Switch `/guardrail off|on|show` — only when the owner types it. When in doubt it lets the command through. | Reason: `pkill -f` ended its own session; a `git checkout` in the main directory swapped the files under a running test run; unchecked code was almost pushed. |
| `engine-room` | Status line: Windows commit charge, free WSL memory, dev server reachable, busy test slots, orphaned `next-server` processes. `/engine` in detail, `/engine cleanup` stops only the listed orphans (only when typed by the owner). | Reason: WSL crashed because the Windows commit charge ran into its limit; orphaned dev servers from deleted worktrees held on to memory. **Only for Windows with WSL** — on macOS/Linux leave it out or rebuild the measurement. |

## Structure of a mod

```
<mod>/
  .claude-plugin/plugin.json   name, version, description
  hooks/hooks.json             { "modules": ["./register.tsx"] }
  hooks/register.tsx           entry point: registers events (session.start, tool.call, ui.render …)
  hooks/config.ts              project paths (see below) — not in limit-band
  hooks/*.ts                   pure logic, testable on its own
  types/index.d.ts             state of the mod (if it has any)
  tests/*.test.tsx             test cases for `claude plugin test` (simulated engine)
  tsconfig.json                extends ./.claude-plugin/types/tsconfig.json
```

`.claude-plugin/types/` is missing here on purpose: **Claude Code creates the folder the first time the
mod is loaded** (the engine's types). Until then the editor shows a missing "extends" path in
`tsconfig.json` — that is expected. `node_modules` is never copied along.

## Setup

1. **Copy:** every mod folder to `~/.claude/mods/<mod>/`.
2. **Set paths:** every mod except `limit-band` contains the same `hooks/config.ts`. Adjust the values
   (`PROJECT_REL`, `APP`, `TEST_SLOT_REL`, `MAILBOX_REL`, `DEV_PORT`, `WAITING_ON_ME`, `TIME_ZONE`) and
   then copy the file into all mods, so that all of them see the same:
   ```
   q=~/.claude/mods/pipeline-board/hooks/config.ts
   for m in ~/.claude/mods/*/hooks/config.ts; do [ "$m" = "$q" ] || cp "$q" "$m"; done
   ```
   The values must match the scripts: `TEST_SLOT_REL` = `SLOT_DIR` in
   `docs/scripts/test-slot.sh`, `APP` = `APP` in the hooks and scripts, `WAITING_ON_ME` = the
   `waiting.kind` value in the plan (`plan/README.md`). `TIME_ZONE` is only used for clock times
   shown by `engine-room` and `guardrail`.
3. **Register:** in `~/.claude/settings.json` under `env.CLAUDE_CODE_PLUGIN_DIRS`, all mod folders
   (`agent-alarm`, `decision-box`, `engine-room`, `guardrail`, `limit-band`, `pipeline-board`) with
   **absolute** paths, separated by colons (template: `template/global-settings.json`, replace `<home>`
   there with your own home directory).
4. **Sound:** `agent-alarm` calls `~/.claude/sound.sh` — template in
   `template/.claude/hooks/global/sound.sh` (for WSL; the macOS line is in its header).
5. **Start a new session.** A running session reloads saved changes to a mod.
6. **Check:** in every mod folder run `claude plugin validate` and `claude plugin test` — once on first
   setup, and after every change to a mod.

## Fixed couplings (never change only one side)

- **Test-slot files:** `test-slot.sh` writes `slot-*/who` (`run=`, `tree=`, `pid=`, `start=`),
  `queue/<epoch>-<run>`, `fastlane`, `slot-k`, `queue-k/`. Board, alarm, guardrail and
  engine room read exactly this format.
- **Reports:** `work/<agent>/YYYY-MM-DD-<short>.md`, first line `RESULT:` / `VERDICT:` / `CUT:` /
  `DECISION:` (alarm, board).
- **Worktrees and branches:** `<project-dir>-wt-<short>`, `builder/<short>`, `reviewer/<short>`,
  `candidate/<nr>`, main branch `main` (board, alarm, guardrail). The alarm derives the short name
  from the agent description: "A2.03b" → `a2-03b`, "V-12" → `v12` (slice numbers as in
  `plan/README.md`; it recognises `V-` ids and modules `A`–`C` with a one- or two-digit number, see
  `shortFrom` in `agent-alarm/hooks/logic.ts`).
- **Batch-run logs:** `work/lead/*-batch.log` (board).
- **Second machine:** mailbox folders `to-mac/` and `to-pc/`, refs `mac/result`, `mac/post`,
  branches `check/*` (board, section "Mac"; structure in `template/docs/mailbox.md`). Without a second
  machine the section stays grey.
- **Plan:** `plan/tasks.json`, fields `waiting.kind`, `signoff.state` (box).
