# Steering — how the lead keeps the overview

The **lead** is the main session. It does not build itself, it **orchestrates**: it writes briefs,
starts agents, reads their result lines, maintains the steering files and puts the questions to the
owner. Routine (building a candidate, merging, updating the plan, writing decision-log lines) it hands
to subagents with a fixed output path. That keeps its context free for order, bottlenecks and risks —
and for talking to the owner about the big picture.

## The four places of record — each in the same turn

| What | Where | Who writes |
|---|---|---|
| Decision | `docs/decisions.md` (one line) | only the lead |
| Task, slice status, reason for waiting, deadline, backlog | `plan/tasks.json`, then `/project-plan` | only the lead |
| Situation now: item 0, blocked, next | `docs/status.md` (one page) | only the lead |
| What was done | **the commit message** | whoever commits |
| Report of a run | `work/<agent>/YYYY-MM-DD-<short>.md` | the agent |

What is in one place is in no other. Every duplicate is an upkeep obligation, and upkeep obligations
break first when time is short. There is no separate change log — the commit messages are it.

## Status — `docs/status.md`

One page, **at most 60 lines**, **exactly one `## ITEM 0`** (template `docs/status-template.md`).

- **Item 0** is the first thing a new session reads: what applies right now, what is running (with
  branch, worktree, report path), what comes next, what the owner has to do, the running numbers.
- Item 0 is **replaced**, never a second one stacked on top. The commit hook counts the heading and
  stops if there is more than one; the stop hook warns at more than 60 lines.
- What no longer applies goes out — the history is in git. No history notes, no number without a
  source, no slice status (that is in `plan/tasks.json`).

## Decision log — `docs/decisions.md`

The **decision log** (template `docs/decisions-template.md`). One decision = one line with date, time,
who (owner via choice menu, lead, consultant …), commit or report, and consequence. Never change, never
delete; if something is overturned, a new line is added.

The file grows long quickly. **Nobody reads it in one go — `grep` instead of reading:**

```bash
grep -n "A2.03" docs/decisions.md | tail      # everything about one slice
grep -n "via choice" docs/decisions.md | tail
```

- **"Free" only after grep.** A slice is not free just because `status` is open and `waiting` is
  empty. Before every offer and every build brief, read the whole note and grep for the number.
  Why: a deferred slice was built completely because the deferral was recorded only here.
- **Decisions are status, not an argument.** If the owner brings something new, it is re-assessed on
  its merits; the earlier line is only the starting point.

## Number ranges

Every number is assigned **only by the lead**, consecutively, never twice. The next free one is in
item 0 ("Numbers: …"), so that a new session does not have to count.

| Range | Form | Where | Example |
|---|---|---|---|
| **Briefs** | three digits, consecutive | `work/lead/YYYY-MM-DD-brief-NNN-<topic>.md`, named in the agent call | brief 007 |
| **Candidates** | consecutive; re-runs with a letter | branch `candidate/<n>`, status file `work/lead/YYYY-MM-DD-merge-k<n>.md` | `candidate/7`, `candidate/7b` |
| **Slices** | `<module>.<NN>`, follow-up with a letter | `plan/tasks.json` | A2.03, A2.03b |
| **Backlog** | `V-NN` (next free one) | `plan/tasks.json`, without `module` | V-01 |
| **Migrations** | the tool's timestamp name | source folder; assign the name **before** the build, so that two runs do not take the same number | `…_customer_duplicates` |
| **Post** | consecutive per direction | `docs/mailbox.md` | post 009 |

Briefs are filed as a file and committed **before the start** — the agent only gets a pointer to its
lines. Why: a machine crash wiped the brief texts of four running agents; they existed only in the
session history.

## Reports under `work/<agent>/`

One folder per agent, lower-case like the agent name. File name `YYYY-MM-DD-<short>.md`, topic short
and ASCII only. Header:

```markdown
# <Topic>

Agent: <name> · Date: YYYY-MM-DD · Slice: <A2.03> · Commit: <hash>
Brief: <one sentence — what was the question>

**For the owner:** <three lines of plain language — what works now, whether he has to do anything>

## Result
## Reasoning
## Evidence        (fact · assumption · assessment · don't know)
## Decided myself
## Open questions (as a choice menu)
```

At most one screen page, evidence as references. The agent writes into it **continuously**, not only
at the end — if the session breaks off, the half report remains. "Still running" without a file is not
a result.

**The lead's reports to the owner** (night, day, sign-off list "What you need to do") go as HTML to
`plan/reports/YYYY-MM-DD-<kind>.html` — tab *Reports* in the plan, published right away. Never as a
separate artifact, never as a loose file: one truth per thing.

## Report only what is new

What has been recorded and approved is **not retold**. Report what changes the owner's judgement:
findings, red runs, decisions, what he has to do or decide. Do not report that something was recorded,
committed or updated. The files are the one truth; a message that repeats them is double upkeep in
text form.

## Questions to the owner

- **Only the lead asks.** Other sessions and agents send their question to the lead. Why: a side
  session sat for hours at an on-screen prompt that nobody saw while on the go.
- **Always as a choice menu** with the recommendation first and one consequence line per option — and
  for each option, say **which way back it cuts off**. Why: one option left a locked-out person with no
  way back; that was not in the consequence line, and the question had to be asked again.
- **Big things as a preview** (new screens, design): HTML with the rules one by one, tab *For
  sign-off*. Everything else as a choice menu in the terminal.
- **Read several drafts for the same screen against each other first** — the owner signs off quickly
  and does not catch contradictions between two drafts.
- **Absence:** if the owner is away, a `consultant` may decide reversible matters and wordings, **if
  the owner explicitly approves this for that absence** — ask anew for every absence, never continue
  silently. Money, legal, scope and deletion go onto the morning list.

## Handover before `/clear`

A `/clear` can end running subagents or cut their return channel — both have happened, and sometimes
the reply arrives anyway. Therefore, **before** the clear:

1. Write into item 0: which run is open, branch and intermediate commit, migration name, worktree path,
   report path, open conditions.
2. Plus **how the new session checks whether the run is still alive:** is the report or its notes
   folder growing? Is the tree changing? Is a process running on the test slot? Only when everything
   has been still for **10 minutes** does it count as dead. "Completed" in the agent list does not mean
   dead — waiting agents wake up when their background run ends.
3. Commit the unfinished report too, so the new session starts clean.
4. Add the sentence: a fix-up becomes a **new** run with a short brief, not a message to the old one
   (short runs save context). If an old run is still alive after all: start **no successor**, send it
   the hints instead — or end it first, then start again, never both side by side in the same tree.

The context guard's handover file (a mod, see `mods/README.md`) complements item 0, it does not
replace it.

**If the owner is away,** no turn ends without something that will wake the session again (a running
agent, a monitor with a time limit on mail and reports). Write the handover, then **keep working
without `/clear`**; "please /clear" is only a note in the handover. Why: a lead ended its turn after
the handover, nothing woke it, and everything stood still for an hour.

## Worktree, parallel sessions

- **Whoever starts runs does not touch their territory** while they run. "`git status` clean" applies
  to the start, not the runtime. Code in a running territory waits; only steering files are worked on.
- **One session after the other** in the same folder. Attribute foreign changes in `git status` first
  (`git log`, timestamps, running agents), and leave them out explicitly when committing.
- **Wait loops only with a time limit** — in every agent brief. Why: agents waited in endless loops
  for a log line that never came, and showed as "running" on the board for hours.

## Deleting without asking — only throwaway things

<!-- ADJUST: agree with the owner what counts as throwaway. The list is a proposal. -->
Without a dry run and without approval, you may delete what can be recreated at any time: sample data
in the local development database (never seed data, never migrations), test mails in the local mail
catcher, build and test folders (only where no server is running), the agents' own worktrees
(`git worktree remove`), leftovers of finished test runs. Name in the report what is gone.

**Everything else** — source code, documents, `work/`, git history, database schema, `.env` — first a
dry run (show what would be affected), then the owner's approval. `rm -rf` stays blocked.

## Push and backup

<!-- ADJUST: enter target and approval. -->
- `git push` only if the owner has approved it for this repo; only the main branch, never `--force`.
  Claude never extends its own permissions (no removing a block from `settings.json`, no
  `git remote add`).
- Backup off the machine: <with what, where to, how often>.

## Memory

Working rules that came out of incidents live as individual files in memory
(`~/.claude/projects/<project-key>/memory/`, template `memory/`). One rule per file, with **Why** and
**How to apply**, plus an index `MEMORY.md` that is loaded in every session. Whoever learns a new rule
creates a file and a line in the index — and first checks whether an existing rule already covers it
(remove before adding).
