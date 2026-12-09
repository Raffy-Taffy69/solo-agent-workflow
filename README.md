# solo-agent-workflow

A working method for building software alone with Claude Code agents.

One person, the **owner**, talks to one main session, the **lead**. The lead does not build itself: it
cuts the work into small **slices**, writes a brief for each as a file, hands it to an agent
(`builder`, `reviewer`, `architect`, …) and keeps the project plan, the status page and the decision log
up to date. Every slice takes the same path: brief → `builder` in its own branch → counter-check (remove
the safeguard, the test must turn red) → `reviewer` where needed → merge → plan.

This repository is a **starter package**: templates for the agents, skills, hooks, settings, the project
plan and the check scripts, plus the rules behind them and the incident each rule came from. All
examples are invented. Places you have to adapt carry the comment `ADJUST:` — list them with
`grep -rn ADJUST .`.

**For the illustrated overview** (roles, path of a slice, models, mods, plan, working day, security,
stages) open [`README.html`](README.html) in a browser. GitHub shows only its source; download the file
or open it locally.

## What is in the package

| Path | What |
|---|---|
| `README.html` | illustrated overview for people |
| `docs/setup.md` | step by step from an empty machine to the first session |
| `docs/stages.md` | what to set up in which adoption stage — start small |
| `mods/` | six Claude Code mods (board, limit band, alarms, guards); `mods/README.md` |
| `template/CLAUDE.md` | the project's signpost: "if you … → read …" |
| `template/global-CLAUDE.md`, `template/global-settings.json` | templates for `~/.claude/` |
| `template/.claude/` | agents, skills (`/merge`, `/project-plan`, `/session-end`), hooks, permissions |
| `template/docs/` | workflow, ground rules for agents, models, steering, security per OWASP, supply chain, machine setup, check infrastructure |
| `template/docs/scripts/` | test slot, throwaway database, start gate, batch run, backup, night run |
| `template/plan/` | the project plan: `tasks.json` (example), build script, checks, progress |
| `template/memory/` | 30 working rules for Claude's project memory, each with its reason |
| `template/gitignore` | `.gitignore` for the project, from the first commit |

## Getting started

1. Read [`docs/stages.md`](docs/stages.md). **Adoption stage 1** is enough for the first week: lead,
   `builder`, `reviewer`, plan, status and decision log, session end — nothing else.
2. Follow [`docs/setup.md`](docs/setup.md): tools (§1), global files (§2), project (§3, the block
   "Adoption stage 1"), memory (§4), start a session in the project folder (§5, step 2), first session
   (§6).
3. Move up a stage only when one of its triggers occurs (for example: you keep waiting for a `builder`
   while a second slice is free). Every part of the package exists because something once went wrong;
   without that reason it only adds upkeep.

Requirements: Claude Code, `git`, `jq`, `python3`, `bash`; later `zsh`, Docker and Node depending on the
stack. The check scripts are tailored to Node, vitest, Prisma and Postgres — with another stack the
rules stay and the commands in their header lines change.
