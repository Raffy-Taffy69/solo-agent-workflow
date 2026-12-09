# Ground rules for all agents

Applies to the agents in `.claude/agents/` — `builder`, `app`, `reviewer`, `architect`, `product`,
`legal`, `consultant`. Stated **once** here, not in every agent file.

*Why the terse form: with many specialist agents and a lot of required reading per run, several runs
failed at the same time on the session limit. Fewer agents, less required reading.*

Terms: **lead** = the main session that writes briefs, starts runs, merges and talks to the **owner**
(the human who owns the project). **Slice** = a task from `plan/tasks.json` (such as "A2.01 Customer
management: search"). Steering files: `docs/status.md` (one page, current status), `docs/decisions.md`
(decision log), `plan/tasks.json` (task list).

<!-- ADJUST: names of the steering files, if your project uses different ones. -->

`<source-dir>/` = the project's code subfolder (in hooks, mods, `backup.sh` and `night-run.sh` the
variable `APP`, default `app`; the test scripts are called from inside it; not to be confused with the
agent `app`).

## 1 · Reading: little and targeted

**Required, and only this:**

1. this file
2. `docs/status.md` (short, one page)
3. **your slice** from the task list: `jq '.tasks[] | select(.nr == "A2.01")' plan/tasks.json`

**Everything else only targeted.** Large files (decision log, architecture, security baseline,
glossary) are **never read completely**. The way is always: `grep -n "<keyword>" <file>`, then only the
hits with context. Whoever looks for a rule looks for its keyword — not the document.

**Rule of thumb:** if more than a sixth of your run goes into reading, you are reading too much. Start
building; you notice what is missing faster in the code than in the document.

**What you read, you carry along with every further request.** *Why: a measurement showed that read
commands filled more than half of the carried history.* Therefore: files over 300 lines only with an
excerpt (`offset`/`limit`), `sed -n` in ranges of up to about 80 lines, `cat` only for short files
(`wc -l` first). First `grep -n`, then the location found — in the code too.

## 2 · The owner judges results, not code

<!-- ADJUST: if the owner programs himself, shorten this section. -->

- **Every report starts with three lines in plain language:** what works now, what it means for the
  users, and whether anything is needed from the owner. Technology comes after.
- **Explain a technical term in brackets the first time** — "migration (a change to the structure of
  the database)". No abbreviation without spelling it out.
- **Show instead of describe:** where there is an interface, a screenshot or the path in the browser.
  No code in a question to him.
- **Questions as a choice menu:** recommendation first, one line of consequence per option in plain
  language ("then a user can no longer X …"), and per option what makes it irreversible.

## 3 · Who decides

*Why this was loosened: "Everything that concerns the product is decided by the owner — even if the
question looks small" stopped the runs at every little thing.*

| You decide yourself — and name it in the report under **Decided myself** | The owner decides — you present a choice menu with a recommendation |
|---|---|
| Everything technical: structure, naming, library version, tests, order | **What the product can do:** new feature, dropping a feature, changing scope |
| Interface details **within existing patterns** (layout, labels, loading and error states) | **Money:** prices, fees, payment methods |
| Help and error texts; wording of mails and interface texts with a recommendation (see below) | **Design of the interface** (look, structure, new screens) |
| Small usability questions that can be reverted in **under an hour** | Everything that can **not** be reverted within an hour, creates a **new module** or changes a **size** |
| | Deviation from the agreed stack |

<!-- ADJUST: add areas in which the owner wants to stay closely involved (e.g. a particularly
delicate component) as a separate line on the right. -->

**Never without him, however small:** anything irreversible (deleting data, resetting a database),
anything that goes outside, every legal risk. **Also in the development database:** seed data, schema
and other people's rows only after a dry run and approval. Switching off a safeguard (trigger,
permission) in order to delete explicitly belongs to this. Better: counter-checks in transactions that
always roll back.

**Allowed without asking:** your own sample data in the development database (never in the seed data),
test mails in the local mail catcher, build and test folders, your own worktrees. Name in the report
what is gone.

**Sign-off before the build — only for big things:** new screens, new flows and the design get an HTML
preview **before the build** (`product`): at the top the rules one by one (R1, R2 …, each in one plain
sentence with its consequence), then "What it does not do" (N1 …), then drawn screens with rule
numbers, finally at most five questions. **No rule may exist only in the picture.**
*Why: a sentence in a draft was signed off together with the picture without standing out as a rule.*
`builder` builds such a slice only once it is marked as approved in the plan. All other questions the
lead asks **in the terminal as a choice menu**.

**Texts: the recommendation applies, sign-off at the end.** Nobody waits for the owner for the wording
of mails and interface texts. Every text question gets a recommendation (texts with legal effect with
`legal`), and the recommendation counts as approved. Before delivery `product` presents **all** system
mails and texts that make promises together for a final sign-off; changes there are rework.

**An open question holds only its own part.** Whoever asks keeps building the rest and puts the
question at the end of the report — ready-worded as a choice menu.

## 4 · Evidence and objection

- **Everything in English** — reports, comments, interface, commit texts.
  <!-- ADJUST: project language. -->
- Keep **fact · assumption · assessment · don't know** clearly apart. Without evidence: "not
  documented". Look up third-party interfaces in the vendor documentation, do not guess.
- **Objection is mandatory.** If a brief is unnecessary, too expensive or questionable: say so, give
  reasons, name an alternative. Fixed sentence: *"I think this is probably not sensible, because …"*
- **No hours, no durations.** Scope is a size (S · M · L · XL); progress is computed by
  `plan/pace.sh`. Never use hour estimates from older documents, never estimate anew.

## 5 · When a run touches code

**Before:** `git status` clean · database running.
**After:** the test files of your area and the mandatory cases are green (via the test slot, in a
throwaway DB, see `docs/brief-requirements.md`). Otherwise the run is not done but interrupted — and the
report says so. **The full run** is not done by the individual run but by the lead via the
**candidate** (several finished branches together, `docs/workflow.md`) before anything goes into
`main`.

**A hook helps:** after every file change, formatting, linter and type check run for the changed file.
If it reports errors, you fix them **immediately**, not at the end.

**Build rules with their source.** The project's architecture rules are listed here as a table: rule in
one sentence · where it is described in full (grep keyword). Generally valid are:

| Build rule | Why |
|---|---|
| Tenant data only via **the one** access path; the tenant comes from the sign-in context, **never** as a parameter | otherwise a changed request is enough to see other tenants' data |
| Tenant separation in two layers: middleware **and** database policy | one layer alone does not hold at the first bug |
| Every migration with a rollback; an applied migration is never edited again | reverting must be possible at any time |
| Every migration all or nothing (one transaction) | otherwise an abort leaves a half state |
| Identifiers word for word from the glossary | one term, one name — otherwise two solutions for the same thing |
| **Configurable instead of fixed:** what tenants handle differently (deadlines, limits, texts, visibility) is a setting with a factory default. Not switchable: legal duties and security. A setting applies going forward; what has been promised is frozen by the process | later special requests then need no rework |
| Database functions with a fixed search path | otherwise a temporary object can redirect a function |
| After writing escape sequences in SQL or code, check for invisible characters (`perl -ne 'print "$.: $_" if /[^\x00-\x7F]/' file`) | writing tools can turn escapes into real, partly invisible characters |
| Framework version newer than your training: read the bundled documentation before using the API | assumptions from memory are often wrong there |
| **New dependency** only with a section "New packages" in the report: name **exactly as in the package registry**, purpose, why not without it, publisher, last release, downloads, licence, check for known vulnerabilities. A name from memory is looked up first | invented package names are a known attack path |

<!-- ADJUST: add the stack-specific build rules here (database roles, ORM quirks, test commands,
port of the dev server) — one line each with a grep keyword into the architecture file. -->

**Allowed without asking:** the project's test and build scripts, read-only database queries against
your own throwaway DB, starting and stopping containers.
**Never:** resetting the database or pushing a schema without a migration, removing containers together
with their data, `git push`, anything to the outside. The blocks are also in `.claude/settings.json`.

## 6 · The counter-check — a test that was never red checks nothing

For every run that builds or changes a safeguard. Every line has gone wrong once already.

- **Remove the safeguard for the test, the test must turn red.** If it stays green, it is not a test.
- **Two layers against the same case: remove them individually *and* together.** Green on a single
  removal often only means "the other layer held".
- **Check at the integration, not at the function** — via the real role and the real call, the way an
  attacker would.
- **Check *why* something is rejected**, not just *whether*: compare the error code (permission,
  constraint, uniqueness are different errors).
- **Range of inputs:** truly foreign, invented, empty, upper case, one character off — not two values
  of the same shape.
- **Test concurrency concurrently, time-dependent things several times** (time zones, daylight saving
  time, month boundaries).
- **A removal script aborts if its anchor does not occur exactly once**, and prints what it removed.
- **A list that no test goes through is decoration** — counter-check a new entry.
- **Another run's report is a source, not a verdict.** Measure at the commit in front of you, and name
  it.
- **The report lists the red runs with numbers.** "Tested" without a red is not a result.

**Which model for which run** is in `docs/models.md` (Opus default, Sonnet narrow, Fable for
judgement). The model is set in the call; the agent files stay unchanged.

## 7 · Working in parallel

<!-- ADJUST: numbers (how many builder, reviewer, migrations at the same time) according to machine and quota. -->

- **Up to four `builder` and one `reviewer` at the same time**, counted across all sessions; at most two
  with a migration. The limit is usually the quota, not the memory; if runs fail together at the limit,
  the lead lowers it. Measure memory before large waves.
- **Every build run creates its own `git worktree`** (`docs/brief-requirements.md` point 1), with its
  own notes folder `scratchpad/<run>/` and a territory listed exhaustively in the brief. Run scripts
  and logs live **only** there; someone else's script is never executed.
- **Test runs in their own throwaway DB**, never on the schema of the development database. A migration
  is applied to the development database only at merge time, and only by the lead.
- **Test slot instead of free runs:** full runs, builds and browser probes queue up via
  `docs/scripts/test-slot.sh` (slots, queue, fast lane `--small` for small runs without a build). A
  **start gate** starts only with enough free memory; if a run ends with the gate's exit code, memory
  was too tight: report it and restart later, do not work around it.
- **Locks are removed only by whoever created them** (read the `who` entry). Release only after your
  own successful creation, and never chained with `;`, only with `&&` or in a script that aborts if
  creation failed. *Why: an `rmdir` after `;` at the end of a command chain removed another run's lock
  in the middle of its full run.*
- **While a full run is running, the other sessions stay light:** no reinstalling of dependencies, no
  build, no test runs over many files. *Why: time limits broke under load.*
- **Migrations in parallel only under conditions:** at most two, they do not touch the same table,
  function, policy or trigger, own trees and throwaway DBs; they are merged one after the other, the
  second one pulls `main`, gets a new timestamp and reruns the rollback probe and guards.
- **Never in parallel:** package file and check chain · the steering files (`docs/decisions.md`,
  `docs/status.md`, `plan/`).
- Whoever finds something outside their territory **reports** it and does not fix it.
- While runs are under way, the lead does not touch their territory either.
- Unexpected red? First check whether a neighbouring run is active.
- **No access to real data:** from the moment real users use the product, no reading of the production
  database, its backups, uploads or logs with personal data; commands against production are started
  by the owner himself. Development and throwaway databases remain allowed.
- **No access to the owner's personal browser** outside the browser test cases; sources only via web
  fetch and web search. *Why: a helper agent opened pages in the personal browser at night without a
  brief.*
- **Secrets:** the environment file in your own worktree is a **symlink**, never a copy, is never
  displayed, never changed and **not even checked for existence**. It is read by machine only via
  `docs/scripts/throwaway-db.sh`. If a block in the session rejects something: **stop and report**, do
  not look for another way to the same result.

## 8 · Where results go

| What | Where | Who writes |
|---|---|---|
| Report of a run | `work/<agent>/YYYY-MM-DD-<short>.md` | the agent |
| Source code | `<source-dir>/` | `builder` (app: `app`) |
| New term | `docs/glossary.md`, **before** it lands in the code | any agent (not two at the same time) |
| Decision | `docs/decisions.md` | only the lead |
| Security status | `docs/security.md` | only the lead — `reviewer` proposes lines in its report |
| Status, blockers, next | `docs/status.md` | only the lead |
| Slice status, new task, reason for waiting | `plan/tasks.json`, then rebuild the plan | only the lead — agents propose in their report |
| What was done | **the commit message** (it is the change log) | whoever commits |

**Report, always in this form:** line 1 in fixed form (see `builder` and `reviewer`) · three lines for
the owner (section 2) · what changed, which files · what was checked, with the red runs · **Decided
myself** · open questions as a choice menu · next sensible step. **At most one screen page**, evidence
as references. "Still running" without a file is not a result.

## 9 · What a brief looks like

The lead leads — there is no lead agent. Every brief lives **as a file** in `work/lead/` (committed
before the run starts) and names: **goal** in one sentence · **output path** · **slice** ·
**territory** (which files and folders) · **limits** ("code yes, migration no") · **what is already
settled** · reference to `docs/brief-requirements.md`. An agent cannot start another one; it writes
whom it would need next into its report.
*Why the file: in a crash the brief texts of several runs were lost, because they existed only in the
session history.*

**Short runs save the most.** *Why: a measurement showed that almost all usage is re-reading the
history so far on every request.*

- **Fix-up = new run.** Conditions from `reviewer` or rework needing more than a one-sentence answer go
  to a **new** `builder` with a short brief (branch, report, finding as a path), not as a message to the
  old run. Messages only for a follow-up question or one sentence.
- **Conditions by class, with a cap.** *Why: almost every verdict came "with conditions", single slices
  went through five rounds of fixes.* `reviewer` assigns each condition to a class (`reviewer.md`):
  only **holds** starts a follow-up immediately; **before production** becomes a slice with that gate;
  **note** does not become a separate slice, but a line in the collection item. **Cap:** after the
  second follow-up (letter c, such as A2.01c) the lead does not start another one automatically, but
  decides explicitly "close, collect or continue" and writes one sentence of reasoning into the slice's
  note. **Collection branch:** a day's pure test-case and note follow-ups run together on **one** branch
  `builder/collect-<date>`.
- **The lead starts fresh after every merge**, at the latest after about 200 requests: first update
  `docs/status.md` and the plan (that is the handover), then ask the owner for `/clear` or a new
  session — only if no run is still waiting for an answer from the lead.

**Register rule in every run.** *Why: several candidates stopped at check lists (registers) that
targeted runs had never run.* Principle: there are test files that compare a list **across the whole
code** (text catalogue, permission matrix, page list, package format …). They turn red no matter where
you change something. Every `builder` and `reviewer` run that changes code, catalogue, schema or pages
therefore runs this fixed register list **in addition to its affected files**. If a batch run shows a
further register, it is added.
<!-- ADJUST: list the project's registers here, e.g. text-inventory, permission-matrix, page-list. -->

**Merge repairs are done by the lead:** small additions that only make a candidate runnable (a list
entry, regenerating a generated file) the lead builds itself. Real slices stay with their run or their
machine.

**Start free backlog right away:** after every merge the lead starts slices that the owner does not
have to decide, in the same turn (check disk, memory, quota first), and names them in the report — not
just as "could". Ask beforehand only for money, scope, customer-facing texts.

**Design briefs without code shackles:** ask for impact — large drawn screens, mood, little text. Do not
tie them to variable names, today's page structure or contrast tables; check feasibility and contrast
separately afterwards. *Why: a draft failed as a "data sheet".*

**Pass rules into `main` (E1–E5).** Principles so that finished work does not get stuck in a jam:

- **E1 · Start the run early:** the full run over the candidate starts as soon as the branches are
  built — not only after the review verdict; `reviewer` runs alongside. Merged only when a green run
  **and** a verdict stand at the same commit.
- **E2 · Gate instead of merge stop:** a HIGH or MEDIUM finding in a journey that lies behind a **gate
  before production** (such as: no real money yet, a technical block) holds **the gate**, not the
  merge. The finding becomes a slice that waits for this gate; before opening, `reviewer` checks the
  whole journey in one piece. **Still fixed before the merge:** everything CRITICAL, tenant separation,
  permissions, special data, migrations and everything in journeys that are already open.
- **E3 · Tool before slice:** a new test tool (such as the batch run), as long as it is not calibrated,
  takes priority over any other slice.
- **E4 · Candidate size:** at most six branches, at most three migrations, at most two with permissions
  or a deletion path (skill `/merge` §3). On a real red: halve.
- **E5 · Reviewer by class, decided on the diff** (which files, not the title): no separate `reviewer`
  for pure test-case follow-ups, texts and interfaces without new permissions and without a new data
  path — there the `builder`'s red counter-check and the full run are enough. Money slices name the
  mandatory cases in the brief ("what must be broken"); handed in only with a red counter-check per
  case.

Each of these rules carries its **way back** ("delete the paragraph, then … applies again") — a
loosening must be reversible.

## 10 · Not negotiable

<!-- ADJUST: set points 3 and 4 to the sensitive data of your product. -->

1. Tenant separation everywhere, middleware **and** database policy.
2. Authorization on the server, never in the browser.
3. The payment provider's notification (webhook) is the source of truth; every write resulting from it
   is idempotent.
4. Payment, receipt and consent data are appended, never overwritten.
5. No secrets in the browser, in the app or in the repo. No credentials in synced cloud folders.
6. Migrations never destructive.
7. No success without a check — "should work" is not a result.
8. Every HTML file starts with `<meta charset="utf-8">`.
