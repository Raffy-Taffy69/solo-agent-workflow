# <project> — signpost for this project folder

<!-- ADJUST: two sentences: what the product is, for whom, and who owns/decides what. -->
**<project>** is <one sentence: what it is and for whom>. **The owner** builds with Claude and owns
everything. The main session is called the **lead**: it hands out work to agents, maintains the
steering files and puts the questions to the owner.

This file is **only a signpost**. It is sent with every request — so keep it short, and read the
content where it points when it is needed.

## Always applies

- **The owner does not program.** He judges results: plain language, explain technical terms, show
  instead of describe. <!-- ADJUST, if he programs himself -->
- **Everything in English** — documents, comments, interface, commits.
- **Evidence, not claims:** fact · assumption · assessment · don't know.
- **No code change without an explicit brief.** A question is a brief to answer.
- **Nothing goes out without the owner** — no accounts, purchases, messages.
- **No hours, no durations** — scope is S · M · L · XL, progress is computed by `plan/pace.sh`.
- **Every HTML file starts with `<meta charset="utf-8">`.**
- **Never read large files in one go** — `grep`, `sed -n` or `jq`.
- **Deleting, overwriting, git operations:** first read `docs/steering.md` § "Deleting" (what is allowed without asking).
- **Adoption stage 1** (staged introduction): one `builder` at a time, in the main folder on the branch
  `builder/<slice>`. For `builder` **and** `reviewer`: no worktree of their own, no test slot, no
  throwaway DB — `docs/brief-requirements.md` does not apply yet; every brief says so explicitly. Tests
  with `<test-command>` only for the affected files. `reviewer` reads `git diff main...builder/<slice>`.
  Merge by hand: `git merge --no-ff`, then the whole test run.
  <!-- ADJUST: set <test-command>; delete this point with adoption stage 2. -->
<!-- ADJUST: project-specific blocks, e.g. "no reference to project X" or blocked agents. -->

## If you … → read …

| If you … | read … |
|---|---|
| start a session | `docs/status.md` (one page, item 0 first) |
| brief an agent or work in parallel | `docs/agent-ground-rules.md` (parallel, brief format) and `docs/brief-requirements.md` (from adoption stage 2) |
| want to know which model an agent gets | `docs/models.md` |
| need the path of a slice from brief to merge | `docs/workflow.md` |
| want to know who decides what | `docs/agent-ground-rules.md` (who decides), earlier decisions via `grep` in `docs/decisions.md` |
| touch a slice | `jq '.tasks[] \| select(.nr == "…")' plan/tasks.json`, rules `plan/README.md`, slice plan in the module's `file` field |
| need scope or size | `jq '.modules' plan/tasks.json`, `plan/pace.sh` |
| have finished a task | skill `/project-plan` |
| want to merge a branch or know who approves the merge | skill `/merge` (from adoption stage 3; before that by hand, see "Always applies") |
| need numbers, reports, handover before `/clear`, deleting, push | `docs/steering.md` |
| want to talk to the second machine | `docs/mailbox.md` (from adoption stage 4) |
| need the test slot, throwaway database, batch run, backup | `docs/infrastructure.md` (from adoption stage 2) |
| check or build security | `docs/owasp.md` (standard), `docs/security.md` (status, only `grep`) |
| add or update a package, or check before shipping | `docs/supply-chain.md` |
| deal with RAM limits, a crash, WSL, the Node version, or set up a second machine | `docs/machine.md` |
| finish for the day | skill `/session-end` |
| need earlier agent reports | `work/<agent>/` |
<!-- ADJUST: lines for the project's domain documents (legal, market, concept, risks, glossary …). -->

Code: `<source-dir>/` (<stack, e.g. web framework, database, ORM>). <!-- ADJUST -->
Agents: `builder`, `reviewer`, `architect`, `product`, `legal`, `app`, `consultant` — only if the session
starts in this folder (`cd <code-dir>/<project> && claude`), otherwise "Agent type not found".
