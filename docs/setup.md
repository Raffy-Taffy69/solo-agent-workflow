# Setup on a new machine

Step by step from an empty machine to the first session with lead and agents. Overview
(pictures, roles, workflow): `README.html` in the root folder of this package.

Placeholders: `<package>` = this folder · `<code-dir>` = where the projects live (default
`$HOME/code`) · `<project>` = name of the project folder (default `project`) · `<source-dir>` = the
code subfolder with `package.json` (in hooks, scripts and mods the variable `APP`, default `app`).

Every file in which something has to be adjusted carries a comment `ADJUST:` at that spot. A list
of all spots: `grep -rn 'ADJUST' <package>`.

**Not everything at once.** Setup happens in four adoption stages (`docs/stages.md`): at the start only
lead, `builder`, `reviewer`, plan, status/decisions and session end; everything else once its reason
exists. Every section below names its adoption stage:

| Section | Adoption stage 1 | later |
|---|---|---|
| 1 · Tools | Claude Code, git, jq, python3, bash (+ node/npm if the project uses Node) | zsh, docker from 2 |
| 2 · Global | only `CLAUDE.md` and `settings.json` **without** mods, hooks, status line | hooks, mods from 4 |
| 3 · Project | part "Adoption stage 1" | parts "from adoption stage 2/3/4" |
| 4 · Memory | only the rules of stage 1 | more per stage |
| 5 · Check mods | — (only step 2: start a session) | 4 |
| 6 · First session | yes | — |
| 7 · Second machine | — | 4 |

---

## 1 · Install tools

| Tool | what for | Required? |
|---|---|---|
| Claude Code (current version, with mods/plugins) | lead, agents, skills, mods | yes |
| `git` | everything; one worktree per slice (`git worktree`) | yes |
| `jq` | reading and checking the plan, hooks, mods | yes |
| `python3` | `plan/build-plan.py` (standard library only) | yes |
| `bash` | hooks, plan scripts, `post.sh` (also runs with bash 3.2 on macOS) | yes |
| `zsh` | test slot, throwaway DB, start gate, batch run, night run | yes, as soon as code is checked |
| `node` + `npm` | the project's check chain (format, linter, types, tests with vitest) | if the project uses Node |
| `docker` | database container; `throwaway-db.sh` calls `psql`/`pg_dump` via `docker exec` | if the project uses Postgres |
| `timeout`, `tar` (GNU coreutils) | test slot, board, backup | yes (on macOS: install coreutils) |
| Keychain (`security` on macOS, `secret-tool` on Linux) | only `night-run.sh` (API key) | no |

On Windows with WSL2: from adoption stage 2 set the memory limit in `.wslconfig` and measure before large
waves — `template/docs/machine.md`. Node via a version manager, pin the version (section 4 there).

ADJUST: The scripts are tailored to Node, vitest, Prisma and Postgres. With another stack the
rules stay (own throwaway DB per run, sum check, legacy lock); the commands in the header lines
change — see `template/docs/infrastructure.md`.

---

## 2 · Global (once per machine, applies to all projects)

**Adoption stage 1:** only the first two rows of the table — and leave out the blocks `env` (mods),
`hooks` and `statusLine` from `settings.json`, because their files only come in adoption stage 4:

```bash
mkdir -p ~/.claude
# Existing files are never overwritten — then merge by hand.
[ -e ~/.claude/CLAUDE.md ] && echo "CLAUDE.md exists — merge by hand" \
  || cp <package>/template/global-CLAUDE.md ~/.claude/CLAUDE.md
[ -e ~/.claude/settings.json ] && echo "settings.json exists — merge by hand" \
  || jq 'del(.env, .hooks, .statusLine)' <package>/template/global-settings.json > ~/.claude/settings.json
```

**Adoption stage 4** (or as soon as a single part has its reason): the rest of this section.

| from the package | to | note |
|---|---|---|
| `template/global-CLAUDE.md` | `~/.claude/CLAUDE.md` | fill in everything in `<angle brackets>`; keep it short |
| `template/global-settings.json` | `~/.claude/settings.json` | **merge, do not overwrite**, if the file already exists |
| `template/.claude/hooks/global/guard-destructive.sh` | `~/.claude/hooks/guard-destructive.sh` | subfolder `hooks/` |
| `template/.claude/hooks/global/sound.sh` | `~/.claude/sound.sh` | directly in `~/.claude/` |
| `template/.claude/hooks/global/statusline.sh` | `~/.claude/statusline.sh` | directly in `~/.claude/` |
| `mods/<mod>/` (all six) | `~/.claude/mods/<mod>/` | without `node_modules` |

```bash
mkdir -p ~/.claude/hooks ~/.claude/mods
cp <package>/template/.claude/hooks/global/guard-destructive.sh ~/.claude/hooks/
cp <package>/template/.claude/hooks/global/{sound.sh,statusline.sh} ~/.claude/
chmod +x ~/.claude/hooks/guard-destructive.sh ~/.claude/sound.sh ~/.claude/statusline.sh
cp -r <package>/mods/* ~/.claude/mods/       # also copies mods/README.md — does no harm
```

Adjust:

1. **`~/.claude/settings.json`:** in `env.CLAUDE_CODE_PLUGIN_DIRS` replace every `<home>` with your
   own home directory (absolute paths, separated by colons). **Not on Windows with WSL?**
   Then remove `engine-room` from the list (it measures the Windows commit charge).
   Set `modelSettings` to the model your access offers.
2. **`sound.sh`:** The template plays sounds under WSL via Windows; the line for macOS is in the
   header, plus a note for Linux.
3. **`statusline.sh`:** uses `date -d` (GNU). On macOS mind the line in the header.
4. **`guard-destructive.sh`:** leave `EXEMPT_DIRS` empty (ask everywhere) or enter projects
   deliberately; `DELETE_RULES_OFF` stays `0`; add the project's mail commands to `MAIL_PATTERN`.
5. **Mods:** set the values in `~/.claude/mods/pipeline-board/hooks/config.ts` (`PROJECT_REL`,
   `APP`, `TEST_SLOT_REL`, `MAILBOX_REL`, `DEV_PORT`, `WAITING_ON_ME`, `TIME_ZONE`) and copy the file
   into every other mod that has a `hooks/config.ts` (five of the six; `limit-band` has none) — the
   command is in `mods/README.md`, "Setup". The values must match the scripts in the project
   (section 3).

---

## 3 · Project (per project)

**Adoption stage 1:**

```bash
mkdir -p <code-dir>/<project> && cd <code-dir>/<project>
git init -b main
P=<package>/template
mkdir -p .claude/agents .claude/skills docs work/lead
cp $P/.claude/agents/builder.md $P/.claude/agents/reviewer.md .claude/agents/
cp -r $P/.claude/skills/project-plan $P/.claude/skills/session-end .claude/skills/
jq 'del(.hooks)' $P/.claude/settings.json > .claude/settings.json   # permissions yes, hooks only in stage 4
cp $P/CLAUDE.md .
cp $P/gitignore .gitignore                  # before the first commit: keeps .env and node_modules out
cp $P/docs/*.md docs/                       # texts only: without docs/scripts/ and post.sh
cp -r $P/plan .
cp docs/status-template.md docs/status.md        # templates stay in place, docs/steering.md refers to them
cp docs/decisions-template.md docs/decisions.md
chmod +x plan/*.sh plan/build-plan.py
```

Do not forget: in `CLAUDE.md` shorten the agent list to `builder`, `reviewer` and set the test command in
the point "Adoption stage 1" under "Always applies" — this point is the stage-1 rule **in the project**;
the signpost rows with "from adoption stage N" stay. Note "adoption stage 1" in `docs/status.md`. With
adoption stage 2 delete the point in `CLAUDE.md`.

**From adoption stage 2** (worktrees, test slot, throwaway DB):

```bash
cd <code-dir>/<project> && P=<package>/template     # new shell: set P again
mkdir -p docs/scripts
cp $P/docs/scripts/{test-slot.sh,throwaway-db.sh,start-gate.sh,measure-memory.zsh,clone.sh} docs/scripts/
chmod +x docs/scripts/*.sh
```

**From adoption stage 3** (candidate, batch run, merge):

```bash
cd <code-dir>/<project> && P=<package>/template     # new shell: set P again
cp $P/docs/scripts/{batch-run.sh,batch-run-serial.txt,backup.sh,night-run.sh} docs/scripts/
chmod +x docs/scripts/*.sh
cp -r $P/.claude/skills/merge .claude/skills/
```

**From adoption stage 4** (hooks, second machine, consultant) — and further agents **when needed**
(`docs/stages.md`, "When needed"):

```bash
cd <code-dir>/<project> && P=<package>/template     # new shell: set P again
mkdir -p .claude/hooks
cp $P/.claude/hooks/*.sh .claude/hooks/ && chmod +x .claude/hooks/*.sh
jq --slurpfile v $P/.claude/settings.json '.hooks = $v[0].hooks' .claude/settings.json > .claude/settings.new.json \
  && mv .claude/settings.new.json .claude/settings.json
cp $P/docs/post.sh docs/ && chmod +x docs/post.sh            # only with a second machine (§7)
cp $P/.claude/agents/consultant.md .claude/agents/
cp $P/.claude/agents/<agent>.md .claude/agents/               # product, architect, legal, app — when needed
```

Why `chmod +x`: skills and hooks call the scripts directly. The Stop hook (from adoption stage 4) only
calls `plan/check-plan.sh` if it is executable — otherwise it stays silent, and the plan goes out of
date unnoticed.

Then adjust, in this order:

| File | what |
|---|---|
| `CLAUDE.md` | two sentences about the project, stack, lines for your own domain documents |
| `docs/status.md`, `docs/decisions.md` | fill in the header; item 0 = "project set up" |
| `.claude/agents/*.md` | every `ADJUST` spot (goal of the project, security standard, legal questions, stack) |
| `docs/architecture.md`, `docs/glossary.md`, `docs/legal-open.md` | empty templates — fill them as far as something already exists |
| `docs/security.md`, `docs/owasp.md` | security standard per OWASP — a step of its own directly below this table |
| `docs/models.md` | set the model names to your own access |
| `<source-dir>/.npmrc` | create the minimum age for packages as soon as there is a `package.json` — content and check in `docs/supply-chain.md` §1 |
| `.claude/settings.json` | container names, npm scripts, paths. **If the code subfolder is not called `app`:** also rewrite the patterns `./app/.env`, `app/.next` etc. in `allow` and `deny` — otherwise `deny` no longer protects the credentials |
| `.claude/hooks/*.sh` (from stage 4) | `APP=` (code subfolder), check tools, short name for lock files (`SHORT=`) |
| `docs/scripts/*.sh` (from stage 2) | header block "Configuration" per script: project folder, container, database prefix (`DB_PREFIX`), port; `APP=` only in `backup.sh` and `night-run.sh` (the check scripts are called from the code subfolder) |
| `plan/build-plan.py` | header block: project name, milestone, stages, waiting kinds, name of the domain expert |
| `plan/tasks.json` | replace the example with your own modules (form: `plan/README.md`); delete `plan/A2-customer-management.md` and the example files in `plan/reports/` and `plan/signoff/` |
| `plan/journeys-template.json` | rename to `journeys.json` only once the first journey exists (`docs/workflow.md` §7) |

**Security standard per OWASP** (background: `docs/owasp.md`):

1. **Fetch the full text.** The ASVS PDF is not in the package. From the release page
   https://github.com/OWASP/ASVS/releases download the file
   `OWASP_Application_Security_Verification_Standard_5.0.0_en.pdf` — ideally with the `.csv` of the same
   version, from which numbers and levels can be pulled with `grep`. Store it e.g. under `docs/owasp/`;
   write the location into the header of `docs/security.md`. With an app: MASVS 2.1.0 at
   https://mas.owasp.org/MASVS/ (controls also as single files at
   https://github.com/OWASP/owasp-masvs/tree/v2.1.0).
   Licence of both standards: CC BY-SA 4.0 — whoever checks the PDF into a **public** repo has to name
   source and licence; otherwise add the folder to `.gitignore`.
2. **Set the level** — a decision of the owner, presented as a choice. Proposal from `docs/owasp.md` §2:
   level 1 everywhere, level 2 for authentication, permissions, tenants, money, files and especially
   sensitive data. Write the result into the header of `docs/security.md` and as a decision into
   `docs/decisions.md`.
3. **Create the excerpt.** In `docs/security.md` **delete the example lines** (they are invented) and
   enter one line per requirement of the target level with verdict `open` or `not applicable` (with a
   reason); chapters that do not occur (e.g. V17 without real-time audio/video) get one line. Goal in the
   header: **unlisted 0**. Then write down the `X.1` decisions of the target level (`docs/owasp.md` §7) —
   a first `reviewer` run can propose them; the lead enters them.
4. In `docs/owasp.md` §6 update the rows for the product's areas (`ADJUST`).

**Same values in several places** (never change only one side):

| Value | Places |
|---|---|
| Code subfolder | `APP` in mods (`config.ts`), hooks, `backup.sh`, `night-run.sh`; `SOURCE_DIR` in `plan/pace.sh`; patterns in `.claude/settings.json`; where the check scripts are called from |
| Test-slot folder | `TEST_SLOT_REL` (mods) = `SLOT_DIR` (`docs/scripts/test-slot.sh`) |
| "waiting for the owner" | `WAITING_ON_ME` (mods) = key in `REASON_TEXT` (`build-plan.py`) = value in `plan/tasks.json`; default everywhere `owner` |
| Mailbox | folders `to-pc/`, `to-mac/` from the defaults of `docs/post.sh` — the board reads exactly these names (`docs/mailbox.md`, "Coupling to the board (mod `pipeline-board`)") |
| Main branch | `main` in skills (`/merge`, `/session-end`), mods (`guardrail`, `pipeline-board`), `git init -b main` |

Check without triggering anything:

```bash
python3 plan/build-plan.py           # builds plan/project-plan.html; first line <meta charset="utf-8">
plan/check-plan.sh --form            # "Form all right — <n> modules, <m> tasks."
                                     # (without --form: "PLAN OUT OF DATE" until /project-plan has
                                     #  published once — expected)
(cd <source-dir> && npm config get min-release-age)    # 14, once the .npmrc is in place
for f in .claude/hooks/*.sh; do bash -n "$f"; done      # only from adoption stage 4
```

First commit: `git add -A && git commit -m "Project set up from template"`. Add a remote only if
the owner wants one — `git remote add` is in `deny` on purpose; the owner sets it up personally.

---

## 4 · Memory

Only the rules of the adoption stage reached (list in `docs/stages.md`, "Memory rules per adoption
stage"); `MEMORY.md` gets only their lines.

The rules in `template/memory/` belong in Claude Code's memory folder for this project:
`~/.claude/projects/<project-key>/memory/`. The key is the absolute path of the project folder with
every `/` replaced by `-` — `_` has also been observed to become `-`, so do not build it by hand.
Easiest: start `claude` once in the project folder and quit, then `ls ~/.claude/projects/` — the
new folder is the key.

```bash
M=~/.claude/projects/<project-key>/memory
mkdir -p $M
STAGE=1                                   # adoption stage reached; the row "when needed" by hand
RULES=$(sed -n "/^| $STAGE | /p" <package>/docs/stages.md | grep -o '`[a-z-]*`' | tr -d '`')
for r in $RULES; do cp <package>/template/memory/$r.md $M/; done
# Index: header comment plus exactly the lines of the copied rules
{ sed -n '1,2p' <package>/template/memory/MEMORY.md
  for r in $RULES; do grep "($r.md)" <package>/template/memory/MEMORY.md; done; } > $M/MEMORY.md
```

In a later stage the same commands with the new number — for the index `>>` instead of `>` and without
the `sed` line for the header. Links `[[…]]` to rules of a later stage point nowhere until then; that is
intended. Delete rules that do not fit, together with their line in `MEMORY.md`.

---

## 5 · Check the mods and start a session

Steps 1 and 3 only from adoption stage 4 (with mods); step 2 always.

1. In every mod folder run `claude plugin validate` and `claude plugin test` once — the test cases
   passed when this edition was prepared; run them on first setup and after every change.
2. **New session in the project folder:** `cd <code-dir>/<project> && claude`. Only then does Claude
   find the agents from `.claude/agents/` (otherwise "Agent type not found").
3. You should see: the limit band above the input, the status line, `/board` opens the pipeline
   board, `/guardrail show` answers.

---

## 6 · First session

1. The lead reads `CLAUDE.md` and `docs/status.md` (item 0).
2. Have the first module planned: `product` writes slices with **done when**, size and the field
   `journey`; the lead enters them in `plan/tasks.json`.
3. `/project-plan` builds the plan and publishes it to a fixed address (then enter the address in
   `plan/README.md`).
4. First slice: brief as a file under `work/lead/`, commit, start `builder` — the whole path is in
   `docs/workflow.md`.
5. At the end `/session-end`: status, decision log, plan, commit.

---

## 7 · Optional: second machine (adoption stage 4)

Only if part of the work has to run on a second machine (e.g. app builds). What is different on
macOS: `template/docs/machine.md` §7.

1. On the shared remote create a branch `post`, with `docs/post.sh` as its first file.
2. On both machines a worktree of its own for it: `git worktree add <code-dir>/<project>-post post`
   (on the second machine run `git fetch origin post` first). `post.sh` runs only there.
3. Keep `POST_SIDE_A`/`POST_SIDE_B` at `pc`/`mac`, otherwise the board's section stays grey
   (`docs/mailbox.md`). Set `MAILBOX_REL` in the mods to the post worktree.
4. Both sides keep a monitor on `post.sh new` (with a time limit, see `docs/mailbox.md`).

Nobody tested the live exchange between two clones while building the package — on first setup,
send a test message there and back.
