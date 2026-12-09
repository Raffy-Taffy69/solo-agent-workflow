# plan/ — the project plan, which is also the task list

**`tasks.json` is the task list.** Every module, every slice, every reason for waiting, every
deadline and the backlog appear there **exactly once**. `project-plan.html` is only the view of it —
generated, never edited by hand, and published as an artifact at **one fixed address**.

**Published at:** `<artifact-address>` <!-- ADJUST: fill in after the first publication -->
— brought up to date via the skill `/project-plan` (the maintenance rules are there).

## What lives here

| File | What | By hand? |
|---|---|---|
| `tasks.json` | the task list (example with invented slices — replace it) | yes, only the lead |
| `header.html` | three boxes *Running · Waiting · Next*, cadence, line `<!-- As of YYYY-MM-DD HH:MM · version N -->` | yes |
| `build-plan.py` | builds `project-plan.html` from the two files above | configuration at the top (`ADJUST:`) |
| `plan-style.css` | look, light and dark, only via colour tokens | rarely |
| `plan-live.js` | live plan in the desktop app (Windows + WSL), no effect elsewhere | no |
| `pace.sh` | computes progress: modules per stage, slices per module, working days | configuration at the top |
| `check-plan.sh` | form check of `tasks.json` and "is the published plan out of date?" | no |
| `reports/YYYY-MM-DD-<kind>.html` | the lead's reports (night, day, sign-off list), tab *Reports* | yes |
| `signoff/<nr>.html` | previews before building, tab *Sign-off* | yes |
| `project-plan.html` | the result | **never** |
| `.plan-published` | marker: when it was last published (set by `/project-plan`) | no |

Every HTML file starts with `<meta charset="utf-8">` — otherwise a browser opening it locally may
show mangled characters (e.g. "â€”" instead of "—"). The `<!DOCTYPE html>` that the artifact server
requires is added only to the copy made for publishing.

## Tabs, one address

| Tab | Source | Carries status? |
|---|---|---|
| **Plan** | key figures, trend line, deadlines, board of modules by stage with milestone, backlog, `header.html` | yes — the only place |
| ↳ Deadlines | tasks with `due` that are not done | yes |
| ↳ Backlog | tasks without `module` | yes |
| **Sign-off** | slices with a `signoff` field; a click loads `signoff/<nr>.html` | yes — approval state |
| **Reports** | `reports/*.html`, newest first | no — only shows |
| **Start path** | open slices up to the milestone, by "who blocks" (agents · you · domain expert · other) | no — only shows |
| **Tasks** | all tasks with search, status filter, jump to the module | no — only shows |

Plus "**Since your last visit**" at the top: the page remembers, per device, the **version** opened
last and shows what has been done, created, started waiting or newly put up for sign-off since. That
is why the version in `header.html` goes up by one on every publication.

A further tab (e.g. test run, journeys, costs) is added as a section of its own in `build-plan.py`.
A tab without content says **why** it is empty and **when** it will be filled — it is not filled
with placeholders or invented content.

## Modules, slices, blocks, stages

- **Module** = a larger piece of the product with a size class S · M · L · XL (an estimate, not
  hours). Listed under `modules` in `tasks.json`. Every module belongs to a **stage** (column of the
  board). The stages and the **milestone** between "being built" and "after" are set at the top of
  `build-plan.py`.
- **Slice** = a piece of work that **fits into one evening** and has exactly one acceptance criterion.
  Number `<module>.<two digits>`, e.g. `A2.03`. If it does not fit into one evening, it is split
  (`A2.03a`/`A2.03b`).
- **Block** = a heading within a module ("Block 2 · Duplicates"); it orders the detail panel.
- A module is **sliced only when its turn comes**: then a slice-plan file (gates, order, scope;
  path in the field `file`), and the slices go into `tasks.json`. Until then the board only shows
  its size.
- **Backlog** = tasks without `module`, number `V-NN` (next free one). **Only as a list**, not
  sliced. When a backlog item becomes a slice, it gets `done_on` and a reference to the new number.
- **Follow-up** = an a/b/c item on a slice (`A2.03b`). It gets **the same `module` and `block` as
  its parent slice**, in the same step in which it is created. Reason: without that, a module's card
  did not count the follow-ups and showed the module almost done although much was still open.
  `build-plan.py` warns, `check-plan.sh` rejects.

## The fields of `tasks.json`

At the top: `as_of` (YYYY-MM-DD, day of the last change), `modules`, `tasks`.

**Module:**

```
id        A2 — letter = stage, number running
name      full name ("Customer management: list, create, duplicates")
short     short name for the card (optional)
size      S · M · L · XL
stage     key from STAGES in build-plan.py (example A · B · D)
state     only for modules not yet sliced: open · running · done (otherwise null — computed from the slices)
file      slice-plan file with gates and order (or null)
note      one sentence for the detail panel (or null)
```

**Task:**

```
id            stable. Slices: the number (A2.03). Otherwise a-YYYYMMDD-NN (NN running per day)
nr            A2.03 slice · V-NN backlog and deadlines
title         without number; **bold** for what matters
status        open · running · waiting · done
done_on       YYYY-MM-DD — sets status done; pace.sh counts the working days from it
due           YYYY-MM-DD — appears in the deadlines strip (time limits, replies, errands to authorities)
who           list: "you" = the owner (decision, device, account, message to the outside), otherwise an agent
assigned      wording from the slice plan, e.g. "`builder` (M) → `reviewer` (permissions)"
module        A2 … = slice of this module · null = backlog
block         heading within the module ("Block 2 · Duplicates")
done_when     the acceptance criterion
size          S · M · L · XL of the slice (optional)
depends_on    number it waits for (optional, display only)
note          the latest status in one sentence ("running since 2025-01-20 (brief 7)")
waiting       {kind, short} — see below · null
created       YYYY-MM-DD
description   Markdown, mainly for backlog and deadlines: source, decision, acceptance
signoff       see below · null
journey       optional: ID from plan/journeys.json or "none: <reason in one sentence>"
```

Read a slice without opening the file (the file grows — never read it in one go):
`jq '.tasks[] | select(.nr == "A2.03")' plan/tasks.json`

### Status

| Status | Means | Who sets it |
|---|---|---|
| `open` | not started yet | on creation |
| `running` | an agent is working on it (brief in `note`) | the lead on start |
| `waiting` | blocked — **always with** `waiting {kind, short}` in the same step | the lead, as soon as the reason arises |
| `done` | accepted — via `done_on`, never by hand | the lead after the merge |

**The status is set when work stops, not when it resumes.** Whoever stops in the middle of a slice
writes in `note` where they were. Whoever enters an answer sets `waiting` back to `open`.

### Waiting kinds

| `kind` | Means | Group in the start path |
|---|---|---|
| `owner` | waiting for the owner (decision, device, account) | Only you |
| `expert` | waiting for the most important outside person (questionnaire) | Domain expert |
| `external` | service provider, domain, authority | Waiting |
| `advice` | legal or tax advice | Waiting |
| `slice` | another slice must be done first; `short` names it | Waiting |
| `trigger` | waiting for the first real occasion (e.g. the first failure) | Waiting |
| `later` | deliberately deferred | Waiting |

The kinds and their texts are in `REASON_TEXT` at the top of `build-plan.py` (ADJUST). The value
`owner` is also read by the mods `decision-box` and `pipeline-board` (`WAITING_ON_ME` in
`hooks/config.ts`) — whoever renames it changes both sides. In the field `who` the same person is
called `"you"` for short; both mean the owner.

### Field `signoff`

`{"file": "signoff/A2.04.html", "state": "open | change | approved", "on": "YYYY-MM-DD" | null, "note": "…", "title": "…"}`
— only on slices with a visible effect (new screens, workflows, design). `open` = waiting for the
owner; `change` = the owner wants changes; `approved` = `builder` may build. The preview shows the
rules one by one (R1, R2 …) with "fits / change" and a button "Copy answer".

### Field `journey` (optional)

Whoever keeps a journey list (`plan/journeys.json`, see `docs/workflow.md`) gives every new slice,
when it is planned, the journeys it creates or changes — or `"none: <reason>"`.
`check-plan.sh` checks this only if `plan/journeys.json` exists (from `JOURNEY_CUTOFF` on).

## Rules

- **One truth per task.** What is in `tasks.json` is nowhere else — not in `docs/status.md`, not in
  the slice-plan files, not in a second task app.
- **Done** = set `done_on`. **Delete nothing** — the done items are the only place where you can
  later read what was actually built.
- **No hours, no durations.** Size is a size class; progress is counted slices and measured working
  days (`plan/pace.sh`).
- **Deadlines** are tasks with `due` — everything with a date that does not happen at the computer.
- **Only the lead creates new tasks**, on the owner's word or from a finding. Agents propose in
  their report; they do not write into `tasks.json`.
- **Search the plan before creating a new module** — with keywords of the subject, not only with the
  word of the question (`jq` over title and description). Reason: a module was created twice because
  the existing one had a different name.
- **"Free" means more than `status: open`.** Before every build brief, read the whole note and run
  `grep -n "<nr>" docs/decisions.md` — deferrals are often recorded only there.

## Measuring and checking

```bash
python3 plan/build-plan.py     # builds project-plan.html; read the warnings on stderr
plan/pace.sh                   # progress
plan/pace.sh --check           # does the plan show the same slice count? otherwise exit code 1
plan/check-plan.sh --form      # form of the task list
plan/check-plan.sh             # form + "published plan out of date?"
```

The counter-check of the form check: break a copy on purpose and check it with
`TASKS_FILE=<copy> plan/check-plan.sh --form` — it must turn red.

The Stop hook in `.claude/settings.json` (see `docs/infrastructure.md`) calls `plan/check-plan.sh` and
reminds you once per session when the plan is out of date.
