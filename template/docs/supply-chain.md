# Supply chain — bringing in third-party packages safely

Every third-party package runs with the project's permissions. This file says **when** a new package
version comes in, **how** to check what came with it, and how vulnerabilities are fixed without building
new ones. It is the one place for this; skill `/merge` §4b–5 and `docs/security.md` (ASVS 15.1.1,
15.2.1) refer here.

<!-- ADJUST: the commands are for npm. With another package manager the four rules stay; look up the
     matching settings in its own documentation, do not guess. -->

Applies from the first `npm install` (adoption stage 1).

---

## 1 · Minimum age: new versions only after a few days

**Rule:** a package version is only taken over once it has been published for a while (template:
14 days). **Reason:** a widely used tool was once published in a tampered version. Such versions are
only noticed after publication and are then withdrawn (assessment: usually within days). Whoever
waits never gets the withdrawn version.

In npm as a setting, in `<source-dir>/.npmrc` (checked in with the project):

```ini
# Minimum age: versions younger than 14 days are not installed.
# Urgent security fix: once on the command line, see docs/supply-chain.md §1.
min-release-age=14
```

| | |
|---|---|
| **Fact** (source: documentation shipped with npm 11.16.0, `docs/content/using-npm/config.md`, section `min-release-age`) | number in days; npm builds the tree only from versions that have been available for longer than this number of days; if there is no matching one, the command aborts |
| **Fact** (same source) | if `before` (a fixed date) is set as well in the same source, **`before` wins** — so never put `before` into `.npmrc` |
| **Fact** (measurement in the original project) | a version that is too young is rejected with `ETARGET … No matching version found … with a date before …`; a range like `^5` resolves to the newest mature version; `npm ci` with an existing lockfile runs through — the age is only checked when **resolving**, not when installing a pinned state |
| **Don't know** | from which npm version on the key exists. An npm that does not know it may skip it silently |

**Check that it takes effect** (in `<source-dir>/`):

```bash
npm config get min-release-age     # expected: 14 — with "null" or an error the rule does not apply
```

This goes together with a fixed Node/npm version on all machines (`docs/machine.md` §4) and a
network-free test case that requires the line in `.npmrc` and forbids a `before`.

**Exception — urgent security fix:** only on the owner's word, as a single command, without touching the
file (in npm the command line takes precedence over `.npmrc`):

```bash
npm install <package>@<version> --min-release-age=0
```

Afterwards note package and reason in the report and in `docs/security.md` (deadlines for 15.1.1).

## 2 · Known vulnerabilities: `npm audit` before every shipment

```bash
npm audit --omit=dev --audit-level=high    # what gets shipped; red from "high"
npm audit signatures                       # signatures and provenance attestations of the loaded packages
```

- **When:** after every merge that changes `package.json` or the lockfile, once a day, and before every
  shipment (mandatory). If it reports something: a slice of its own with a deadline by severity
  (`docs/security.md`, 15.1.1).
- **Not in the full check run:** the audit needs the network; a new vulnerability overnight would
  otherwise turn every run red without anything having changed in the code. Hence a command of its own,
  e.g. `npm run check:supply-chain`.
- `--omit=dev` looks only at what gets shipped. Once a week look at the tools without `--omit=dev` —
  they run on your own machine (assessment).
- Source of the switches: npm 11.16.0, `using-npm/config.md` (`audit-level`, `omit`) and
  `commands/npm-audit.md` (section "Audit Signatures").

## 3 · `overrides` only when tested

With `overrides` in `package.json` (it only works in the top-level one — npm docs `package-json.md`) you
force a sub-dependency to another version, for example to a fixed one.

- **Only with a counter-check:** with `overrides`, `npm audit` reports 0, **without** them the findings
  return. Both in the report, with numbers.
- Check whether the forced package is shipped at all (ends up in the bundle) or is only a tool — that
  changes the deadline, not the duty.
- **Revisit:** an `override` is a sticking plaster. As soon as the parent package pulls the fixed version
  itself, remove the `override` and repeat the audit; the date is a slice in the plan.
- Never run `npm audit fix --force` blindly: it can go **back** a major version. Read the proposal.

## 4 · Read the lockfile diff

Every change to `package-lock.json` is read before the merge, not only `package.json`:

```bash
git diff main...<branch> -- <source-dir>/package-lock.json | grep -E '^\+.*"(version|resolved)"' | head -50
grep -c '"hasInstallScript"' <source-dir>/package-lock.json   # number against the last state
```

- **New packages:** did more come in than the one that was wanted? Every new package has a reason.
- **`hasInstallScript`:** marks packages with a `preinstall`/`install`/`postinstall` script (npm docs
  `package-lock-json.md`). These scripts run during installation. If the number goes up, stop and look
  at the new package. The expected number is in skill `/merge` §4b (enter it there).
- **`resolved`:** does every address point to the expected registry? A foreign address is a finding.
- Install in the main folder with `npm install`, in the check run with `npm ci` (installs exactly the
  lockfile).

---

## Short version for the lead

| Moment | What |
|---|---|
| setting up the project | `.npmrc` with `min-release-age`, `npm config get min-release-age` = 14 |
| `builder` wants a package | allowed in the brief? version mature? lockfile diff in the report |
| before the merge (package file changed) | lockfile diff, `hasInstallScript` count, `npm audit --omit=dev` |
| before every shipment | `npm audit --omit=dev --audit-level=high` and `npm audit signatures` green |
| `override` set | counter-check without it, revisit in the plan |
