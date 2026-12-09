# Machine — the foundation under Claude, agents and check runs

What has to be set on the machine so that many agents and check runs can run at the same time without
the machine crashing or git taking damage. The test slots and gates built on top of it are in
`docs/infrastructure.md`; package versions and lockfile in `docs/supply-chain.md`.

Needed from **adoption stage 2** (several runs at the same time, `docs/stages.md` in the package). In
stage 1, section 4 (Node) and section 6 (location) are enough.

<!-- ADJUST: enter the operating system, memory size and Node version of your own machine. -->

---

## 1 · Windows with WSL2: memory limit for the Linux VM

On Windows everything (Claude Code, agents, Docker, check runs) runs in a Linux VM (WSL2). Without a
limit it takes up to half of Windows' memory. The limit is set in `%UserProfile%\.wslconfig` (Windows
side, not in the Linux distribution):

```ini
[wsl2]
# ADJUST: enough that Windows keeps sufficient memory next to it (template 16 GB)
memory=16GB

[experimental]
# give the VM's cache back to Windows slowly instead of holding on to it
autoMemoryReclaim=gradual
```

Takes effect only after `wsl --shutdown` in PowerShell and a restart of the distribution — **this ends
all running agents**, so only when nothing is running.

| Fact (source: Microsoft Learn, "Advanced settings configuration in WSL", https://learn.microsoft.com/windows/wsl/wsl-config) | |
|---|---|
| `memory` | section `[wsl2]`, default 50 % of Windows' memory |
| `autoMemoryReclaim` | section `[experimental]`, values `disabled`, `gradual`, `dropCache`; default `dropCache` |
| takes effect | only after a complete stop of the VM (`wsl --shutdown`) |

**Reason:** the VM crashed twice under load, with all running agents. Beforehand Windows reported it
could not commit any more memory. The VM's memory limit was set and correct — **it did not prevent the
crash**: the host had handed out almost its entire commit limit, without the visible processes
explaining it. The limit protects Windows from the VM, but not the VM from a full Windows. That is why
the measurement in section 2 belongs with it.

---

## 2 · Measure before large waves

"Large wave" = several agents or full check runs at once. **Beforehand**, as a step of its own:

```bash
# Windows commit charge against the commit limit (from inside WSL, read-only)
powershell.exe -NoProfile -Command '$m=Get-CimInstance Win32_PerfRawData_PerfOS_Memory; "{0:N1} of {1:N1} GB committed" -f ($m.CommittedBytes/1GB), ($m.CommitLimit/1GB)'
# memory inside the VM
free -h
```

- **Above about 85 % of the commit limit** (warning threshold of the mod `engine-room`): first restart
  Windows, then the wave. A restart resets the commit charge; a VM limit alone does not.
- Inside the VM, `docs/scripts/measure-memory.zsh` measures pressure, free share and swap;
  `start-gate.sh` starts a run only when enough is free. Calibrate the thresholds there on your own
  machine (`docs/infrastructure.md`).
- The number of simultaneous runs is set by the lead (`docs/agent-ground-rules.md`, "Working in
  parallel").

## 3 · After a crash: check git

A crash in the middle of a commit can leave empty object files behind. After **every** crash, before
work continues, in the project folder and in every worktree:

```bash
find .git/objects -type f -empty      # must be empty
git fsck --no-dangling                # must finish without errors
```

Repair without data loss, and the reason: memory rule `crash-memory-and-git`. Briefs that only existed
in the chat are gone after a crash — which is why they are committed as a file before the start
(`docs/workflow.md` §2).

---

## 4 · Node and npm

- Node via a version manager (e.g. `nvm`), not via the system's package source — then all machines
  get the same version.
- **Fact:** the template was operated with Node 24.18.1 and npm 11.16.0. The original project did not
  pin the version anywhere (no `.nvmrc`, no `engines`).
- **Assessment:** pinning is worth it — in `<source-dir>/.nvmrc` and as `engines` in `package.json`.
  Reason: the minimum age for packages (`docs/supply-chain.md`) depends on an npm version that knows the
  key; an older npm on the second machine might skip it silently.

<!-- ADJUST: enter your own version, e.g. `.nvmrc` with `24`. -->

## 5 · Docker

- **Fact:** in the original setup the Docker engine ran directly in the WSL distribution (Ubuntu), not
  via Docker Desktop. Database containers and throwaway databases therefore count against the VM's
  memory limit from section 1.
- The agents' throwaway containers carry the prefixes `builder-*`/`reviewer-*`; only those may an agent
  remove without asking (permissions in `.claude/settings.json`). The development database and its
  volumes are in `deny`.

## 6 · Location of the project

Do **not** put the project folder into a synchronised folder (cloud storage, e.g. "Documents" with
sync), but e.g. into `<code-dir>/<project>`.
**Reason:** a sync service once damaged a `.git`; on top of that, cloud storage copes with neither
`node_modules` nor credential files (`.env`). A sync is not a backup anyway — the backup is done by
`docs/scripts/backup.sh` (`docs/infrastructure.md`).

Under WSL the folder belongs in the Linux file system (`~/…`), not in `/mnt/c/…` (assessment: file
access across the boundary is slow, and permissions/executable bits behave differently there).

---

## 7 · Second machine with macOS — what is different

Only the overview here; the details are each in **one** place:

| Topic | on macOS | written in |
|---|---|---|
| memory limit | no `.wslconfig`, no VM limit; sections 1–2 do not apply | — |
| measuring memory | `memory_pressure`, `vm_stat`, `sysctl` instead of `/proc` | `docs/scripts/measure-memory.zsh`, `docs/infrastructure.md` |
| GNU tools | `timeout`, `tar`, `date -d` missing or behaving differently → install coreutils; mind the header line of `statusline.sh` | `docs/setup.md` §1–2 (in the package) |
| bash | the system bash is 3.2; the plan scripts and `post.sh` run with it | `docs/setup.md` §1 (in the package) |
| sounds | `sound.sh`: line for macOS in the header | `docs/setup.md` §2 (in the package) |
| mod `engine-room` | leave it out — it measures the Windows commit charge | `mods/README.md` (in the package) |
| exchange | only via the mailbox branch, never via a shared folder | `docs/mailbox.md` |
| crashes | `git fsck` after a crash applies just the same (section 3) | — |
