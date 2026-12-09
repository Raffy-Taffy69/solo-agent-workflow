---
name: dev-server-after-merge
description: "Restart the local dev server yourself after merge and migration (if approved) — stop it only via the port, never via a name pattern"
metadata:
  type: feedback
---

After merging a green candidate and applying the migration, the lead restarts the local dev server
itself and reports it in one sentence — **if the owner has given this as a standing permission**
(ADJUST). Not before the migration is applied, not without a reason.

**Why:** Asking held up the pipeline; the restart is reversible and only affects the local server.
Stopping it went wrong twice: `pkill -f <pattern>` in a command line hits its own shell (the pattern is
in its command line) — it kills itself. A pattern on the process name also hit the servers of running
test runs, and the kernel truncates process names to 15 characters.

**How to apply:** Find the process via the port (`ss -ltnpH 'sport = :<port>'` → PID → stop its
process group), in a script file. Start detached (`setsid nohup … < /dev/null &`), then check the port
with `curl`.
