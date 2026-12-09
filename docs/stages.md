# Introduction in stages — not everything on the first day

The package contains everything a working method that grew over a long time needs: seven agents, test
slots, batch run, mods, hooks, a second machine. **On the first day you need little of it.** Every part
came from an incident (`template/docs/infrastructure.md`, "One accident, one guard"). Whoever sets it up
before the reason exists maintains something that protects nothing yet, and does not understand what it
is there for.

**Principle: set nothing up that has no reason yet.** You move up one adoption stage when one of the
triggers below occurs, not by the calendar.

> Terms: "adoption stage 1–4" means the introduction here. Do not confuse it with the **stages in the
> project plan** (columns of the modules, `plan/README.md`) and the **OWASP levels 1–3**
> (`template/docs/owasp.md`).

The commands for copying are in `docs/setup.md`; every section there names its adoption stage.

---

## Overview

| Adoption stage | Core | newly set up | Trigger for the next one |
|---|---|---|---|
| **1** · first week | lead, `builder`, `reviewer`, plan, status/decisions, session end | signpost, two agents, two skills, plan, permissions | you wait for a `builder` while a second one could build something else; runs get in each other's way |
| **2** | parallel and safe | worktrees, test slot, throwaway DB, counter-check as a duty, brief files | several branches are finished at the same time; after the merge, what was green individually is red together |
| **3** | merge in bundles | candidate, batch run, journeys, skill `/merge` | you lose track of running agents; the same mistakes repeat despite a rule |
| **4** | tools around Claude | mods, hooks, second machine/mailbox, `consultant` | — |

---

## Adoption stage 1 — first week

**What you set up**

| where | files |
|---|---|
| global | `~/.claude/CLAUDE.md` from `template/global-CLAUDE.md`; `~/.claude/settings.json` **without** mods, hooks and status line (only permissions, model, language) |
| project | `CLAUDE.md`, `.claude/agents/builder.md` and `reviewer.md`, `.claude/skills/project-plan/` and `session-end/`, `.claude/settings.json` **without** the `hooks` block (the permissions with `deny` stay — they protect the credentials from day 1) |
| project | `docs/` without `docs/scripts/` and without `docs/post.sh`: ground rules, steering, workflow, models, OWASP standard and the templates; `docs/status.md` and `docs/decisions.md` from the templates |
| project | `plan/` (replace the example with your own slices) |
| memory | only the rules of adoption stage 1 (table below) |

**How you work**

- The main session is the **lead**: it cuts slices, briefs, maintains plan, status and decision log and
  puts the questions to the owner as a choice.
- **One `builder` at a time**, in the main folder on a branch of its own `builder/<slice>`. Before that,
  `git status` clean. No worktree, no test slot, no throwaway DB — they do not exist yet.
  The agent files already talk about them; that is why the rule is the point "Adoption stage 1" under
  "Always applies" in the project's `CLAUDE.md` (delete it with adoption stage 2), and the brief carries
  this sentence:

  > Adoption stage 1: no worktree of your own, no test slot, `docs/brief-requirements.md` does not apply
  > yet. Work in the main folder on the branch
  > `builder/<slice>`, check with `<test command of the project>` only the affected test files, commit
  > there. Counter-check as in your file.

- `reviewer` reads the difference `git diff main...builder/<slice>` without switching, and checks where it
  is required according to `docs/agent-ground-rules.md` — likewise without worktree and test slot; its
  brief carries the same sentence.
- The lead merges: `git switch main && git merge --no-ff builder/<slice>`, then the whole test run once.
  Then `/project-plan`.
- At the end of every session `/session-end`.
- Create the OWASP excerpt in `docs/security.md` (setup.md, "Security standard per OWASP") at the
  latest **before** the first slice touches authentication, permissions, money or files.

**How you notice you need adoption stage 2**

- You wait for a `builder` although a second slice would be free — and two runs in the main folder
  would overwrite each other's files.
- Two test runs share one database and turn each other red.
- A test was green although the safeguard was missing (it was never red).
- A brief that existed only in the chat was lost with a crash or `/clear`.

**Do not bring forward:** further agents without a reason (see "When needed" below), mods, hooks, batch
run. No test-slot scripts "for later" either — without parallel runs they put nothing in order.

---

## Adoption stage 2 — parallel and safe

**What you set up**

| where | files |
|---|---|
| project | `docs/scripts/` with `test-slot.sh`, `throwaway-db.sh`, `start-gate.sh`, `measure-memory.zsh`, `clone.sh` (fill in the header blocks; `template/docs/infrastructure.md`) |
| project | `docs/brief-requirements.md` applies now — every brief refers to it; briefs as a file under `work/lead/`, **committed before the start** |
| project | note in `docs/status.md`: "adoption stage 2"; delete the point "Adoption stage 1" in `CLAUDE.md` and the stage-1 sentence in the brief |
| machine | `template/docs/machine.md`: memory limit, measure before large waves |
| memory | add the rules of adoption stage 2 |

**How you work:** every `builder` creates its own worktree, checks via the test slot in its own
throwaway DB, does the **counter-check** (commit first, remove the safeguard, see red, put it back) and
writes it with numbers into line 1 of its report. The lead checks the number before starting `reviewer`.
Several runs at the same time, with a territory table in the brief (`docs/workflow.md` §2). Merging is
still done one by one, with a full test run per branch.

**How you notice you need adoption stage 3**

- Several branches are finished at the same time, and the full test run per branch becomes the
  bottleneck.
- Two branches were green individually and are red together after merging.
- A user journey (sign in → create customer → invoice) broke without any single test noticing.
- Steps get forgotten when merging (migration, plan, cleanup).

**Do not bring forward:** candidates and batch run, as long as one full run per branch is fast enough;
`journeys.json`, as long as there is no finished user journey.

---

## Adoption stage 3 — merge in bundles

**What you set up**

| where | files |
|---|---|
| project | skill `.claude/skills/merge/` (adjust the approval table at the top) |
| project | `docs/scripts/batch-run.sh` + `batch-run-serial.txt`, `backup.sh`, `night-run.sh` |
| project | `plan/journeys-template.json` → `plan/journeys.json`, once the first journey exists (`docs/workflow.md` §7) |
| memory | add the rules of adoption stage 3 |

**How you work:** finished branches are bundled into a **candidate** (up to six branches, migration
limits in `docs/workflow.md` §6), the batch run checks the candidate once in full with a sum check, the
journeys check the user journeys, and `/merge` takes the candidate into `main` by a fixed procedure.
Once a night a run in one go as the reference.

**How you notice you need adoption stage 4**

- Several agents are running, and you no longer know who is waiting, who is stuck and who is done.
- The same rule is broken again and again despite memory (plan not updated, credentials almost
  committed, destructive command).
- Part of the work needs another operating system (e.g. app builds for a mobile device).
- Big decisions about direction are coming up, and a second opinion without the project's history is
  missing.

**Do not bring forward:** the nightly run with its own API key (`night-run.sh`), as long as nobody wants
to merge at night.

---

## Adoption stage 4 — tools around Claude

**What you set up** — each part on its own, when its reason exists:

| Part | Files | Reason |
|---|---|---|
| project hooks | `.claude/hooks/` + block `hooks` in `.claude/settings.json` | `pre-commit.sh`: credentials were almost committed · `after-edit.sh`: format and type errors only showed up in the check run · `plan-reminder.sh`: the plan fell behind the status |
| global hooks | `guard-destructive.sh`, `sound.sh`, `statusline.sh` + entries in `~/.claude/settings.json` | a destructive command ran without asking; nobody noticed that Claude was waiting |
| mods | `mods/<mod>/` one by one (`mods/README.md`, reason per mod) | overview of agents, context and usage limits, waiting decisions, memory |
| second machine | `docs/post.sh`, `docs/mailbox.md`, branch `post` | work that only runs on another machine |
| `consultant` | `.claude/agents/consultant.md` (model choice `docs/models.md`) | forks in the road (new phase, XL, change of direction); owner's absence |
| memory | the rules of adoption stage 4 | — |

Switch mods and hooks on one at a time and watch each for a day: a guard that goes off all the time gets
switched off — then rather sharpen its trigger.

---

## When needed — independent of the adoption stage

| Agent | set up as soon as … |
|---|---|
| `product` | cutting slices slows the lead down, or screens are being designed |
| `architect` | two solutions compete, or a larger rebuild is coming up |
| `legal` | personal data, contracts or customer texts are touched |
| `app` | there is a mobile app |

---

## Memory rules per adoption stage

Only the rules of the stage reached are copied, together with their lines in `MEMORY.md`
(`docs/setup.md` §4). A rule without a reason is reading matter in every session.

| Adoption stage | Rules (`template/memory/<name>.md`) |
|---|---|
| 1 | `lead-orchestrates`, `agent-runs-stay-subagents`, `decisions-are-status-not-argument`, `questions-only-via-lead`, `choices-with-way-back`, `report-only-what-is-new`, `free-only-after-decisions-grep`, `search-plan-before-new-module`, `follow-ups-into-the-module`, `clear-and-subagents`, `save-usage-short-runs`, `reports-into-the-plan`, `parallel-sessions-same-folder` |
| 2 | `file-briefs-before-start`, `worktree-during-agent-runs`, `start-free-slices-yourself`, `waiting-agent-hangs-silently`, `crash-memory-and-git`, `keep-working-when-owner-away` |
| 3 | `dev-server-after-merge` |
| 4 | `wait-loops-with-time-limit`, `do-not-blindly-trust-mailbox-monitor`, `consultant-during-absence` |
| when needed | `no-access-to-real-personal-data` (first real user), `third-party-test-accounts` (first third-party service), `signoff-as-html-preview` and `reconcile-drafts-before-presenting` (first screens), `questions-to-outsiders-as-questionnaire` (first question to a domain expert), `send-images-as-image-files` and `no-images-with-choice-menu` (working from a mobile device) |
