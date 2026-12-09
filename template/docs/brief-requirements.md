# Mandatory part of builder briefs

Applies to every run whose brief points to this file (`builder`, `app`, also `reviewer` insofar as it
builds or tests). Every point has a reason — it has gone wrong once already.

<!-- ADJUST: set paths, script names, throwaway DB prefix and the list of mandatory cases (point 4) to
your project. The rules behind them stay. -->

1. **Create the tree yourself:**
   `git worktree add <code-dir>/<project>-wt-<slice> -b builder/<slice> main`.
   The environment file (`.env`) as a **symlink** to the one in the main folder — at every place where
   the project looks for it; never as a copy, never read it, never check whether it is there.
   *Why: a dangling symlink made two runs fail immediately.*
   Copy dependencies and generated files (such as `node_modules`, a generated database client) with
   `docs/scripts/clone.sh <source> <target>` and then run the generator once in the tree.
   *Why: fresh trees otherwise had a mismatched generated client.* Not into other runs' trees.
2. **No full test run.** The lead runs that bundled via the candidate. You run build and tests only via
   `docs/scripts/test-slot.sh` with your own ID (`builder-<slice>…`) and release it right afterwards.
   Counter-checks and targeted runs with a few test files **without a build** run with `--small` via
   the fast lane (limit 10 min). **Never with `--small`:** build, browser cases and the full run, not
   even inside your own script.
3. **Test runs only with a file path**, every call via `docs/scripts/throwaway-db.sh --db project_<id>
   --create …`. Never an empty pattern — that starts the whole suite. In a fresh throwaway DB, load
   the seed (sample data) first, then test, in the same call.
   *Why: without seed data, guards turned red without anything wrong in the code; two runs were lost.*
   The test runner often skips wrong test paths **silently** — check the paths beforehand.
4. **Mandatory cases in every run:** the project's code guards (architecture rules that search across
   the whole code). With a migration additionally: the lock check (migrations without long table
   locks), all schema guards, the rollback probe (every migration can be rolled back).
   <!-- ADJUST: list the project's concrete guard files here (e.g. tests/guards.test.ts). -->
5. **Counter-check: commit first**, then remove the safeguard, see red, restore via `git stash` or a
   copy. Never `git checkout` over unsaved work.
6. **Check memory as a separate step** before every run, not in the same command chain as the run.
7. **Forbidden:** `kill`/`pkill` on other processes; `rm -rf` (also in sample containers — clean up
   there with the container's own tool); self-upgrades of frameworks by agents.
   **Blocked command → stop and report, never work around it.**
8. **No browser except for the test cases** (no personal browser, no research in it).
9. **Logs with the run ID** in the name, only in your own notes folder `scratchpad/<id>/`.
   A script you did not write yourself is never executed.
   *Why: a test run executed someone else's run script from the shared notes folder.*
10. **Write the report continuously** (after every step), no emoji, no invisible formatting
    characters. First lines: what works now, what it means for the users, what is needed from the
    owner.
11. **Before "decided myself", grep `docs/decisions.md`** — the owner's earlier decisions are a
    boundary. Texts: use signed-off wordings; where none exists, build a recommendation and name it in
    the report.
12. **End:** everything committed on your branch, the tree stays, the report names commit, migrations
    and open points.
13. **New page (new first path segment):** run all guards that search across the page structure
    (headers, path names, security policy).
    *Why: only the full run turned red.*
14. **Build cases only after a build:** cases that check the built output run only after a build.
    More than one migration → rollback probe over **all** of them, not just the last.
15. **Start background runs with `</dev/null`** — tools that read stdin otherwise stop silently.
    If a run hangs: `ps -o stat` (status `T` = stopped).
16. **Build, browser or load only with a free test slot:** lock free, queue empty, no slot taken (not
    even the fast lane). No compute-heavy side work next to a full run.
    *Why: time limits broke under load.*
17. **Run scripts with `set -o pipefail`** (zsh: `setopt pipefail`), otherwise
    `… | tail -4; echo rc=$?` shows the exit code of `tail`, and a red step looks green.
    File lists from search patterns with a count check (`setopt nullglob` in zsh).
    *Why: a red lock-check run was reported as `rc=0`; a list got lost silently.*
18. **Run the text guard with every change to a visible sentence.** Fixed sentences belong in the text
    catalogue; only the lead raises the thresholds of fixed places.
    *Why: a guard had been red since the build and only surfaced in a follow-up.*
19. **Rollback tools only for your own migration**, never "regenerate all" on the test slot; the proof
    comes from the rollback probe.
    *Why: "regenerate all" held the test slot for over an hour.*
