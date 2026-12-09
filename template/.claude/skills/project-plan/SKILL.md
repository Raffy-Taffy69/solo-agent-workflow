---
name: project-plan
description: Bring the project plan up to date — after every finished task, maintain the task list and build it locally; publish to the fixed artifact address by the agreed rule (default once per night and on request). Triggers: /project-plan, "update the plan", "refresh the plan", and on your own after every finished task.
---

# Bring the project plan up to date

The plan is the **only place where the owner sees the status as a whole**. An overview that lags
behind is worse than none, because it looks current.

Not every commit is a finished task. What counts is what the owner would have to see differently at
the next glance: slice done, decision taken, scope changed, a finding changes the picture.

**Cadence** (ADJUST: agree with the owner and record it in `docs/decisions.md`):
- after every finished task **§1–§2** (maintain and build locally — the live plan in the desktop app
  shows it at once);
- **§3 Publish** once per night, on explicit request — and **immediately** when a new report or a
  new preview is added (otherwise the live plan lists it, while the web shows "not available").

## 0 · Fetch the comments first

The owner comments directly in the plan (speech bubble on every slice and task row, above reports
and previews). Before every update, read the comments of the plan address. For each open thread,
**the number in the quoted text** ("A2.03 · title") is the key — never the position of the pin,
which moves with every version. Transfer the content into `plan/tasks.json` (note, status, new task)
or the decision into `docs/decisions.md`; then reply briefly and resolve, where the tool allows it.
Otherwise only transfer, and say in the link line which ones stay open.
The comments are not a second truth — `tasks.json` remains authoritative.

## 1 · Update the task list and the header

Never change `plan/project-plan.html` directly — it gets overwritten.

1. **Update the task in `plan/tasks.json`** (fields and rules: `plan/README.md`).
   Done = set `done_on` (delete nothing) · started = `running` + brief in `note` ·
   stopped = status in `note` · waiting = `status: waiting` and `waiting {kind, short}` · time limit or
   reply = task with `due` · later = backlog without `module`, number `V-NN`, **not sliced** ·
   follow-up = `module` and `block` from the parent slice. `as_of` at the top set to today.
   A newly sliced module: create the slices, set `file` (slice plan) and `note` on the module.
2. `plan/header.html` by hand: the three boxes **Running · Waiting · Next**, the cadence, and the
   comment line `<!-- As of YYYY-MM-DD HH:MM · version N -->` — **with the time** (the owner wants to
   see how old the plan is), version +1 on every publication.
3. Build: `python3 plan/build-plan.py`. **Read the warnings on stderr** (follow-up without module,
   unknown waiting kind). If the build aborts, it names the reason (unknown module, status, missing
   "As of" line).
4. Look at the result before it goes out (screenshot or browser).

Not negotiable: **only sliced modules in detail** (backlog only as a list) · **no hours, no
durations** · the first line `<meta charset="utf-8">` stays.

## 2 · Check

```bash
plan/pace.sh --check        # must report "matches"
plan/check-plan.sh --form   # must report "Form all right"
```

Red means: clarify first, then publish. A plan with a wrong number is worse than an outdated one.

## 3 · Publish — always to the same address

```
<artifact-address>
```
<!-- ADJUST: after the first publication, enter the fixed address here and in plan/README.md -->

- **First time:** create a new artifact (title "<project> project plan"), enter the address here.
- **After that always the same address**, never a new one, **do not change the icon**.
- The artifact server requires `<!DOCTYPE html>` at the start, the plan starts with `<meta charset>`:
  so publish a **copy** with `<!DOCTYPE html>` prepended, from the notes folder, as `index.html`. Add
  every file from `plan/reports/` as `reports/<name>.html` and every file from `plan/signoff/` as
  `signoff/<nr>.html` (otherwise their frame stays empty). Attachments that have not changed stay in
  place in "patch" mode.
- **Do not overwrite stored capabilities** (comments, desktop installation): give nothing about them
  when publishing, otherwise they are lost.
- The manifest in the plan requests `"full-access"` — only for the **live plan** (`plan/plan-live.js`):
  in the installed desktop app on Windows with WSL it reads `plan/project-plan.html` directly every
  5 s and swaps the shell `#plan-body` and `<style data-plan>`. Read only, never write; it asks once per
  version for full access (button "Go live", never on load). Do not remove the shell, the marker
  `meta[name=plan-build]` or the click guard `window.__planCmtClick`.

Then the marker, so that the watcher stays quiet:

```bash
date '+%Y-%m-%d %H:%M' > plan/.plan-published
```

**If publishing fails:** report the finding to the owner, do not roll back the local file, do **not**
set the marker — then the watcher reminds you next time.

## 4 · Give the link

One line: what moved in the plan, plus the link. No retelling of the plan
("report only what is new").
