# The path of a slice

From the idea to `main`, with roles. A running invented example: **slice A2.01
"Customer management: search by name and phone number"**.

```
 Slice plan ─► Brief ───► builder ─► Counter-  ──► reviewer ─┐
 (product/     as a file  own tree   check          classes,  │
  architect)                         guard off,     cap       │
                                     see red                  ▼
 Decisions ◄── Plan ◄── Merge skill ◄── Journeys ◄── Batch run ◄── Candidate
 (one line)    (done)   (main)          (play-through) (full run)  (up to 6 branches)
```

## Roles

| Role | Who | Does | Does not |
|---|---|---|---|
| **Owner** | the human | decides scope, money, design, legal, deletion; approves | does not program (basic assumption) |
| **Lead** | the main session | writes briefs, starts runs, reads line 1 of the reports, builds candidates, merges, maintains plan, status, decision log, asks the owner via choice menu | builds no slices itself, does not read long reports in full |
| `product` | agent | plans slices, writes acceptance criteria, designs | does not build |
| `architect` | agent (Fable) | chooses the path at technical forks in the road | does not build |
| `builder` / `app` | agent | builds in its own tree, checks, counter-check, commits | does not merge, does not push |
| `reviewer` | agent | tries to break things, judges with classes | does not change code |
| `legal` | agent (Fable) | checks legal matters, three verdict levels | does not replace a lawyer |
| `consultant` | agent (Fable) | second opinion, during absence decides reversible matters | gives no briefs |
| **second machine** | another computer | runs its own slices or every second candidate; exchange via the mailbox (`docs/mailbox.md`) | never works in the same tree |

**The lead orchestrates.** Routine (building a candidate and starting the run, `/merge` after a green
run, `/project-plan`, decision-log lines) the lead hands to subagents with a fixed output path. It keeps
decisions, order, approvals and the conversation with the owner about the big picture.
*Why: the lead did routine itself, used up its context and had no room left for the overview.* Agent
runs stay **subagents** (no separate chat): their result comes back in the same turn, and the lead can
continue right away.

## 1 · Slice planning

`product` (at technical forks `architect`) turns the wish into a slice in the plan: title, assigned,
**done when** (testable), size (S · M · L · XL), module, and the field **`journey`** (see §7).
If the slice has visible impact on a large scale (new screen), the sign-off preview comes first (ground
rules §3). Before a **new module**, search the plan with subject keywords — it often exists already.

*A2.01:* "Done when: search finds by partial name and phone number, only within the own tenant, an
empty result shows the empty state." `journey: ["W2"]` (admin searches for a customer).

## 2 · Brief as a file

The lead writes the brief to `work/lead/<date>-brief-<nr>-<slice>.md` and **commits it before the
run starts** (crash protection). Content per ground rules §9: goal, output path, slice, territory,
limits, what is settled, reference to `docs/brief-requirements.md`, model per `docs/models.md`. For a
wave of several runs, all briefs are in one file with a **territory table** — that way you can see that
no two runs share the same files.

## 3 · builder in its own tree

`builder` creates its worktree (`git worktree add <code-dir>/<project>-wt-a2-01 -b builder/a2-01 main`),
builds in small steps, test first where a safeguard is created, checks its files, the mandatory cases
and the **registers** (ground rules §9) via the test slot in its own throwaway DB, commits on its
branch. It does **not** run the full run. The report starts with the fixed line:

```
RESULT: DONE · commit a1b2c3d · run green (6/48) · counter-check 3 red · migration no · reviewer needed: yes
```

If a run that waits on its own background work hangs silently: after "test slot free", read the report
and push it on instead of waiting.

## 4 · Counter-check

Part of the builder run, not afterwards: **commit first**, then remove the safeguard, see red, put it
back, check with `git diff` that it is back. Two layers individually and together. The report lists the
red runs with numbers. *A2.01:* tenant filter of the search removed → the test case "other tenant sees
nothing" turns red.

## 5 · reviewer

Only when needed (ground rules §9, E5: decided on the diff — authentication, permissions, tenants,
money, files, special data). `reviewer` measures at the named commit, does **not** run the full chain
twice, breaks things, judges with a fixed line 1:

```
VERDICT: APPROVE WITH CONDITIONS · commit a1b2c3d · holds candidate: no · conditions: 2 (to: 0 · gate: 0 · note: 2)
```

**What it checks against:** OWASP ASVS (server and web), for the app MASVS. *Whether* `reviewer` runs is
set by E5; *which* chapters the diff triggers, by the table in `docs/owasp.md` §6; the status per
requirement, by `docs/security.md`. Findings carry the number (`ASVS v5.0.0-8.2.2`); new or changed lines
for `docs/security.md` are in the report, and the lead enters them.
*A2.01:* the search touches input and tenants → V1, V2.2, 8.2.2, 8.4.1, 15.3.1.
**Before production** a `reviewer` run of its own checks all open lines of the target level
(`docs/security.md`, "Open before production" — empty before real data arrives).

**Classes:** *holds* → immediately a new `builder` (follow-up A2.01a) · *before production* → a separate
slice with a gate · *note* → collection item, bundled in the evening on `builder/collect-<date>`.
**Cap:** after the second follow-up (A2.01c) the lead decides explicitly "close, collect or continue"
and writes one sentence of reasoning into the note.

## 6 · Candidate and batch run

As soon as branches are **built** (not only after the verdict, E1), the lead (or a subagent) builds a
**candidate**: `candidate/<n>` = `main` + up to **six** branches, at most three migrations, at most two
with permissions or a deletion path, which do not touch each other. The lead assigns migration numbers
here. The **full run** goes over it — as a **batch run** (`docs/scripts/batch-run.sh`):

- the same scope as the run in one piece, but the test files distributed across several processes,
  **each with its own throwaway DB**; whatever must not run in parallel is in a list for a serial lane
  (`docs/scripts/batch-run-serial.txt`);
- a **sum check** at the end: every test file in the tree ran exactly once, the number of skipped ones
  did not increase — otherwise red, even if all cases are green;
- once per night a run in one piece on `main` as the yardstick.

*Why: the run in one piece computed on one core and took over an hour and a half; the batch run needed
less than half of that with the same sums.*
**Red:** throw away the candidate, `main` stays untouched; halve it and run again without the suspect.

## 7 · Journeys

A **journey** is a play-through of a whole user flow from start to finish in a real browser against a
running dev server — not a single test of one function. It answers the question "Does a user get from
A to B?", which a thousand green single tests do not answer.

- **Stations with "red means":** every journey is a table of stations; each says in plain language what
  a red means. Example (invented, journey W2 "Create a customer and find them again"):

  | Station | What | red means |
  |---|---|---|
  | setup | two sample tenants, server, browser | the run did not get going |
  | create | staff member creates a customer at the computer | they could not save |
  | search | search by partial name finds them | the customer cannot be found |
  | separation | staff member of the neighbouring tenant searches for the same name — finds nothing | another tenant saw them |
  | mailbox | exactly the expected mails, only to run addresses | something other than expected went out |

- **Always a separation station:** a neighbouring tenant tries to see the same thing.
- **Mail lock:** every mail of a journey goes only to invented run addresses in a local mail catcher;
  the journey verifies that nothing else went out. A journey must never reach a human.
- **Cadence:** every journey carries `cadence: candidate` (runs with every full run) or
  `cadence: week` (weekly run, e.g. because it needs third-party test accounts). Result and screenshots
  land outside the project folder.
- **Branches:** variants of a journey (such as "search without hits") are branches with their own ID
  (2.01 …).
- **Storage:** the journey list `plan/journeys.json` (journey, branches, status, cadence,
  prerequisites), the journey files under `<source-dir>/tests/journeys/<id>.journey.<ext>`. The template
  only ships `plan/journeys-template.json` — rename it to `journeys.json` once the first journey
  exists.
- **Plan duty:** every new slice carries `journey` — the journeys it creates or changes — or
  `"none: <reason in one sentence>"`. As soon as `plan/journeys.json` exists, `plan/check-plan.sh`
  rejects a slice without a valid field (cut-off date in the script's header). That way it becomes
  visible during slice planning which flow is affected.

<!-- ADJUST: location of the journey files and browser tool (e.g. Playwright). Without a web interface:
journeys as end-to-end play-throughs via the API. -->

## 8 · Merge

Green run **and** verdict at the same commit → skill `/merge`: fast-forward the candidate onto `main`,
apply the migration, restart the dev server, lock and supply-chain check, push.
`origin/main` stays green-only; `candidate/<n>` may go to the server unchecked.

## 9 · Plan

`plan/tasks.json`: slice `done`, `done_on`, note with the merge commit; conditions on the affected
slices. Then skill `/project-plan` (build, check, publish the plan). Only the lead writes the plan —
agents propose in their report.

## 10 · Decision log and status

- `docs/decisions.md`: one line per decision (who, what, reason, way back). Never read in full, only
  grepped. Before "free" for a slice: read the whole note **and** `grep <nr> docs/decisions.md` — a
  deferred slice otherwise looks free.
- `docs/status.md`: one page, "item 0" first (what is running right now, what comes next).
- After that the lead starts fresh (handover via the status, then `/clear`) and starts free backlog
  items in the same turn.

## Waiting states along the way

| A slice is waiting for … | Who resolves it | What runs in the meantime |
|---|---|---|
| a decision by the owner | choice menu in the terminal (recommendation first) | the rest of the slice; the question holds only its part |
| sign-off (only big things) | owner in the plan tab | other slices |
| test slot | queue at the test slot | reading, report, preparing the counter-check |
| gate before production | overall check of the journey before opening | merged anyway (E2) |
| legal | `legal` — a reservation does not hold | the build continues |
