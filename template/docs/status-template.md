# <project> — Status
**Status: YYYY-MM-DD, HH:MM** · One page, at most 60 lines, **exactly one item 0** (otherwise the commit hook stops). The chronicle is in git and in the handovers. Numbers: `python3 plan/build-plan.py`, `plan/pace.sh`.

<!-- Template for docs/status.md. Copy, replace the placeholders, delete this comment.
     Rules: item 0 is REPLACED, never a second one stacked on top. Whatever is no longer current goes out.
     No history notes ("until … this said …"), no number without a source.
     What is in plan/tasks.json (slice status) is NOT repeated here.
     Write the adoption stage (docs/stages.md in the package) into the header; lines for parts that do not
     exist yet at this stage (test slot, candidate/pipeline, post) are left out, not left empty. -->

## ITEM 0 — MM-DD ~HH:MM · **<one line: what the most important state is right now>** (decision log MM-DD, status file `work/lead/<file>.md`)
- **In the main branch today:** <candidate NN (`candidate/NN`, merge `<commit>`) (slices …, migration yes/no)>.
- **Running:** <agent · brief NNN · branch · worktree · report path> — or "nothing".
  Check whether a run is still alive: report and tree growing? Process on the test slot? Restart only after 10 min of standstill.
- **Next:** <two or three steps that work without the owner>.
- **For the owner:** <what he has to decide or do — put it as a choice menu, do not argue it out here>.
- **Numbers:** brief NNN, candidate NN, V-NN, post NNN. Migrations: <count> in the main branch, next `<name>`.

## Where we stand
| | |
|---|---|
| **Progress** | plan `<artifact-address>` (version N, published MM-DD HH:MM) |
| **Code** | `<main-branch>` (`<commit>`), migrations <count>. Test runs only via the test slot (`docs/infrastructure.md`) |
| **Pipeline** | candidate = up to 6 branches, migration limit per `docs/workflow.md` |
| **Backup** | <with what, where to> |

## What is blocking (all with the owner)
| Blocker | Status |
|---|---|
| **<chain, e.g. name → domain → mailbox>** | <first link, what it is stuck on> |

## The owner has to decide
- <decision, no rush / with deadline>

## Next time
```bash
cd <code-dir>/<project> && claude
# ADJUST: start commands (database, dev server, test slot)
```
