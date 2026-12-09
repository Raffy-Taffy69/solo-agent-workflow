---
name: merge
description: Take reviewed branches (often with a migration) into `main` via a candidate — fixed workflow from approval through candidate, full run, migration and lock check to cleanup. Triggers: /merge, "merge", "take over the branch", "merge A2.01".
---

# Merge

**Purpose:** branches from agent runs reach `main` without a step going missing.
*Reason: after a merge many migrations were missing locally, and seeding broke off.* This workflow was
copied from the first real pass, not dreamed up. **Every step that is red stops the workflow** —
report it, do not carry on.

<!-- ADJUST: put the commands for generating the database client, applying migrations and the full run
(here <generate>, <apply-migration>, <full-run>) onto your stack. The workflow stays. -->

## Who approves

| What | Approval |
|---|---|
| Branch without migration, reviewer approves, full run green | lead |
| Branch with an (additive) migration, reviewer approves, full run green | lead |
| Migration deletes real data irrecoverably | **owner**, via choice |
| Texts with a promise, scope | **owner** |
| Reverting a merge, rewriting history, deleting branches | **owner**, after a dry run |

## 1 · May it be merged?

| Condition | Where to look |
|---|---|
| `reviewer` verdict APPROVE or APPROVE WITH CONDITIONS, and no condition of class "holds" open | `work/reviewer/<date>-<slice>*.md`, line 1 |
| No separate `reviewer` needed (ground rules §9, E5) — then a red counter-check in the builder report | `work/builder/…`, line 1 |
| No agent is still working in the branch's tree | own runs of this session |
| **Branch = reviewed state:** `git rev-parse --short <branch>` = `git -C <tree> rev-parse --short HEAD` = commit in the verdict; tree not "detached" | otherwise first `git branch -f <branch> <reviewed commit>` (only if it is an ancestor). *Reason: an intermediate state was merged.* |

Without that: stop.

## 2 · Prepare

- `git status` in the main folder: commit your own open changes (plan, review reports) **first**;
  assign other people's changes before anything else — a second session can write in the same folder;
  never commit blindly.
- Several branches: `git diff --name-only main...<branch>` per branch — overlaps and **several
  migrations** show the order. The migration with the older timestamp goes first; two migrations from
  parallel branches that touch each other → ask `architect`, do not guess.

## 3 · Build the candidate and check it fully

Code reaches `main` via a **candidate**: `main` plus several finished branches, checked fully once.
`origin/main` stays **green-only**.

```bash
# in the tree of the full run (not in the main folder)
git checkout -B candidate/<n> main
git merge --no-ff <branch-1>         # up to six branches, in merge order, each one committed
# the lead assigns the migration number here (higher than everything on main)
<generate>                           # required before the full run if the chain does not regenerate
                                     # generated files itself (reason: run red only because of a stale client)
<full-run>                           # batch run via the test slot, see docs/workflow.md
# GREEN, in the main folder:
git merge --ff-only candidate/<n>    # if main has gained commits by the lead in the meantime: a normal merge and
                                     # proof that the source folder is identical:
                                     # git rev-parse main:<source-dir> == git rev-parse candidate/<n>:<source-dir>
git push origin main                 # then §4 in the main folder
# RED: throw the candidate away, main stays untouched, next candidate without the suspect
```

- **Per candidate:** at most **six** branches, at most three migrations, at most **two** with
  permissions or a deletion path, and those two only if they do not touch the same table, function or
  policy. On a real red: halve the candidate. *Way back: three branches, one with permissions.*
- **When the run starts:** as soon as the branches are built — **not** only after the verdict;
  `reviewer` runs alongside. Merge only when the green run **and** the verdict are **at the same
  commit** of the branch. If a follow-up changes the branch, the run is used up for it: the branch drops
  out of the candidate or the candidate runs again.
- **No code into `main` without a green full run of the candidate.** Pure documents need none.
- **Two machines:** if two computers check, they run **different** candidates (the second builds on
  the first); results arrive via the mailbox (`docs/mailbox.md`). Use the second machine only after a
  purely green calibration run.
- `candidate/<n>` may go to the server **unchecked** (backup, handover to the second machine).
- Alternate candidates between parallel lanes, so that a successor in a chain does not wait long.

**Quick check** — only for merges outside the candidate: cheap errors (format, text inventory,
types) would otherwise show up only in the full run, and every red full run costs hours. So first merge
without committing, then run format, character guard, migration form, linter, types and the code guards
via the test slot (`docs/scripts/test-slot.sh lead-quick-<slice> …`):

```bash
git merge --no-ff --no-commit <branch>
# quick check via the test slot, output into the session's notes folder
```

- **Red:** `git merge --abort`, finding to `builder` (new run). Do not patch in the main folder.
- **Green:** `git commit -m "Merge <slice>: <what>"`.

**Several branches in a row:** you can only merge once the previous merge is committed. So commit the
front ones normally and merge only the last one with `--no-commit`; the quick check then runs once over
everything. If it is red, the front merge commits stay as long as nothing is pushed.
**Revert only after the owner approves** (git interventions, see "Who approves").

**Typical conflict:** the glossary — both branches add lines at the same place. **Keep both parts**,
remove the conflict markers, check with `grep -c '^<<<<<<<\|^=======\|^>>>>>>>'` (0).
A conflict in code or in a migration: stop, let `builder` resolve it.

## 4 · Apply the migration

```bash
<apply-migration> && <generate>
```

**Then restart the dev server** (stop it only via its port, never via a search for process names).
The running server keeps the old database client in memory, even when the files are renewed.
*Reason: a page crashed with "unknown field" although database and client on disk were current.*

**If applying aborts:** migrations that sit entirely inside one transaction leave the database
unchanged — do not undo anything by hand. Look for the cause in the database log (usually a lock or
statement timeout, because the dev server or a test run holds the table), mark the migration as rolled
back, fix the cause, apply again. Older migrations without a transaction may be half applied: check what
they created, undo that with the way-back part, then mark them. **Never reset the database.**

## 4b · Lock check and supply chain

- **Branch with a migration:** the lock check (long table locks, dangerous statements) must show
  "no new findings". **Never extend** the exception list to push away a new finding: `builder`
  rebuilds the migration (e.g. create the index concurrently, add a constraint unvalidated first and
  validate it afterwards).
- **Old migrations unchanged:** `git diff --name-status main...<branch> -- <migrations-dir>` shows
  only `A` (new folders). An `M` on an old migration: stop.
- **What the lock check does not see:** updates over the whole table, table rewrites. If a migration
  backfills a large table: read it by hand.
- **Package file or lockfile changed:** install dependencies in the main folder, then the supply-chain
  check (install scripts counted, provenance checked) — otherwise stop. Commands and lockfile diff:
  `docs/supply-chain.md` §2 and §4.
  <!-- ADJUST: enter the expected number of packages with an install script (`grep -c '"hasInstallScript"'
       <source-dir>/package-lock.json`) here and update it on every deliberate change. -->

## 5 · Counter-run on `main`

The full run happens **before** the merge, over the candidate (§3). In addition, **once per night** a
run in one go on `main` as the reference (`docs/scripts/night-run.sh`); if it differs from the batch
run, that is a finding. The batch run compares its totals (every test file run exactly once, number of
skipped not increased); if the number of skipped increases, the run is red, and the lead enters a new
number only deliberately and with a one-sentence reason.

Output goes into the **session's notes folder**, never into the project folder.

**Dependencies:** after every merge that changes the package file, and once a day, check for known
vulnerabilities. If it reports something: a slice of its own, required before every go-live. This check
deliberately does **not** belong in the full run (it needs the network; a new vulnerability overnight
would otherwise turn every run red). Commands: `docs/supply-chain.md` §2.

**Green means:** green except for known cases listed in `plan/tasks.json`. A **new** red case after
the merge is a finding about the interplay — present it to the owner.

**Flaky tests:** a red case that does not touch the candidate's code counts as known if it is in the
plan as a flaky-test slice and has been rerun **2× green on its own before the merge** (log under
`work/lead/`). Then merge without another full run. *Way back: delete this paragraph.*

**If the dev server is running in the main folder,** test cases that start a server themselves fail.
That is the environment, not a finding; do not stop the server.

## 6 · Clean up and update

- `git worktree remove <code-dir>/<project>-wt-<slice>` (own worktree, may go without asking —
  name it in the report). Do not delete the branch itself.
- `plan/tasks.json`: slice `done`, `done_on`, note with the merge commit; attach conditions from the
  review report to the affected slices (classes as in `reviewer.md`).
- `docs/status.md`: migration count, worktrees, "Next".
- `docs/decisions.md`: one line if something was decided during the merge (flaky test, cap, order).
- Skill **`project-plan`**, then `git push origin main`.
- Afterwards: start free backlog items (ground rules §9) and let the lead start afresh (handover via
  `docs/status.md`).
