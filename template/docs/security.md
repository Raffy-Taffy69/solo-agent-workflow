# <project> — Security requirements per OWASP ASVS 5.0.0 (and MASVS 2.1.0)

<!-- ADJUST: template. ALL table rows (decisions, chapters, MASVS, Conflict, Open before production) and
the deviations A1/A2 are INVENTED EXAMPLES (files, commits, numbers) — otherwise `grep` would find an
example "met" or an example Conflict as real. During setup replace them with your own lines or leave
them as `open`, but never take over an example "met". What ASVS and MASVS are, levels, chapters,
mapping to slices: `docs/owasp.md`. This file only says where the project stands. -->

`reviewer` reads targeted: `grep -n "<number>" docs/security.md` — which is why **every requirement is
a line of its own with the number in front**. Never read it in one go once the file grows.

## Header

| | |
|---|---|
| **Standard** | OWASP ASVS **v5.0.0** (web and server) · OWASP MASVS **2.1.0** (app) — numbers here without prefix, always meaning this version |
| **Target level** | level 1 complete · level 2 for authentication, permissions, tenants, money, files, especially sensitive data (reason: `docs/owasp.md` §2) |
| **Scope** | `<source-dir>/` (server and web), app folder (MASVS) — not: tools, check scripts |
| **From when** | level 1 from the first slice on · level 2 of the named areas **before production** (first real user, first real money) |
| **Not the goal** | level 3 (individual requirements only with a reason) |
| **Full text** | ASVS PDF at `<storage-location>` — when in doubt, the PDF applies |
| **Status** | YYYY-MM-DD · commit `<hash>` · level 1: met n · open n · deviation n · not applicable n · don't know n · **unlisted n** (goal 0) |

<!-- ADJUST: target level, scope, location of the PDF. The choice of level is the owner's decision. -->

**Line format** (fields explained in `docs/owasp.md` §5):

`| No. (level) | requirement in your own words | verdict | evidence (file:line) | measurement (with counter-check, commit) |`

Verdicts: **met** · **open** · **deviation** (only with an entry below) · **not applicable** (with a
reason) · **don't know**. A verdict without a measurement carries the addition *verdict, no measurement*.
If a verdict changes: `old → new`, reason, evidence — never overwrite silently.

---

## Documented decisions (ASVS `X.1`)

At these places ASVS demands a decision that is **written down**; the implementation is checked
separately. Level 1: 2.1.1 · 6.1.1 · 8.1.1 · 15.1.1. Levels 2 and 3: list in `docs/owasp.md` §7.

| No. (level) | Decision | Where it is written | Verdict |
|---|---|---|---|
| 2.1.1 (1) | validation rules per input: name 1–100 characters, phone number only digits, spaces and `+`, search term at most 50 characters | `<source-dir>/lib/rules.ts` (one place per rule) | met |
| 6.1.1 (1) | against brute force: rate limiting per account and per address, no account lockout (so nobody can lock others out of their accounts) | section V6 below | met |
| 8.1.1 (1) | permission rules: role × operation as a table in the source, plus the tenant reference per record | `<source-dir>/lib/permissions.ts` | open — table exists, record rules missing for the export |
| 15.1.1 (1) | update deadlines for third-party components by severity **and** reachability in your own build; new package versions only after a minimum age | section V15 below; procedure in `docs/supply-chain.md` | met |

<!-- ADJUST: deadlines and rules are examples. -->

---

## Requirements per chapter

Only chapters that touch the project; a chapter that does not occur gets **one** line "not applicable"
with a reason (otherwise it looks forgotten). *All lines below: invented examples.*

### V1 · Encoding and Sanitization
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 1.2.4 (1) | database queries only parameterised, no query assembled from text | met | `<source-dir>/lib/db.ts:12` (only access path) | search for unsafe raw queries in production code: 0 hits · `a1b2c3d` |
| 1.2.5 (1) | no operating-system command from user input | not applicable | — | production code calls no command (search 0 hits); revisit as soon as a background job starts outside programs |
| 1.3.1 (1) | free HTML text from editors is sanitised with a proven library | not applicable | — | no field with HTML input |

### V2 · Validation and Business Logic
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 2.2.1 (1) | every input checked against the rule from 2.1.1, measured on the path, not on the function | met | `<source-dir>/lib/rules.ts:8–40` | 6 inputs, 6 test cases with a value that is too long; check removed → 6 red |
| 2.2.2 (1) | checking on the server; the one in the browser is only convenience | met | server action `create-customer.ts:22` | direct call without the interface with an invalid value → rejected |
| 2.3.1 (1) | business flow only in the intended order, no step skipped | open | — | state machine comes with slice A3.01 |

### V3 · Web Frontend Security
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 3.3.1 (1) | session cookie with `Secure` and name prefix `__Host-`/`__Secure-` | met | `<source-dir>/lib/session.ts:44` | response header read in the browser |
| 3.4.1 (1) | HSTS on all responses, at least one year | deviation → see below | — | redirect from HTTP to HTTPS without the header |
| 3.5.1 (1) | a foreign origin cannot trigger sensitive functions | met | origin check `<source-dir>/lib/origin.ts:9` | call from a foreign origin → rejected; check removed → let through (red) |

### V4 · API and Web Service
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 4.1.1 (1) | every response with content carries a matching `Content-Type` with charset | don't know | — | not measured yet |
| 4.4.1 (1) | WebSocket only over TLS | not applicable | — | no WebSocket |

### V5 · File Handling
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 5.2.1 (1) | only files up to a size the system can cope with | open | — | upload comes with slice A4.02 |
| 5.3.2 (1) | file paths never from the name the user sends | open | — | same |

### V6 · Authentication
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 6.2.1 (1) | passwords at least 8 characters (15 recommended) | met | `<source-dir>/lib/password.ts:5` | 7 characters rejected, 8 accepted |
| 6.3.1 (1) | protection against brute force as set in 6.1.1 | met | `<source-dir>/lib/throttle.ts:20` | 30 failed attempts in a row → slowed from the 11th; brake removed → all 30 answered at once (red) |
| 6.3.2 (1) | no default accounts such as `admin` | met | seed data without a fixed account | search in seed data and migrations: 0 |

### V7 · Session Management
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 7.2.4 (1) | new session identifier on every sign-in, the old one invalid | met | `<source-dir>/lib/session.ts:61` | old identifier after sign-in → rejected |
| 7.4.1 (1) | after sign-out the session is dead on the server | met | same `:88` | request with a signed-out identifier → rejected |
| 7.3.1 (2) | inactivity timeout according to a defined rule | open | — | rule still missing in 7.1.1 |

### V8 · Authorization
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 8.2.2 (1) | a record only with permission for exactly this record | met | `<source-dir>/lib/access.ts:31` | test case "other tenant sees nothing" 4/4 green; filter removed → 4 red · `a1b2c3d` |
| 8.3.1 (1) | permissions are enforced on the server, never only in the interface | met | same | call without the interface with a missing permission → rejected |
| 8.4.1 (2) | operations never act across tenant boundaries | met | database policy `<migration>/policies.sql` | two layers removed individually and together: one red each, together all red |

### V9 · Self-contained Tokens
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 9.1.1 (1) | tokens with embedded claims are verified by signature before reading | not applicable | — | sessions are reference identifiers, no JWT |
| 9.2.1 (1) | the validity period in the token is enforced when checking | not applicable | — | same; revisit if an interface for third parties issues JWTs |

### V10 · OAuth and OIDC
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 10.4.1 (1) | authorisation server checks redirect addresses exactly against a list | not applicable | — | the project is not an authorisation server |
| 10.2.1 (2) | as an OAuth client, protected against forged requests | open | — | connection to an external calendar with slice A5.03 |

### V11 · Cryptography
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 11.3.2 (1) | only approved algorithms, e.g. AES-GCM | met | `<source-dir>/lib/encryption.ts:14` | search for other algorithms in the code: only this place |
| 11.5.1 (2) | unguessable values from a secure random source, at least 128 bits | met | `<source-dir>/lib/random.ts:3` | length of the generated values checked |

### V12 · Secure Communication
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 12.1.1 (1) | only current TLS versions (1.2, 1.3) | don't know | — | measurable only on the production server |
| 12.2.1 (1) | TLS for all outward connections, no fallback to unencrypted | open | — | same |

### V13 · Configuration
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 13.4.1 (1) | no `.git` in what is shipped | met | roll-out script `<script>:30` | request for `/.git/HEAD` on the test server → 404 |
| 13.3.1 (2) | secrets in a vault, not in environment files | open | — | today an environment variable; gate before production |

### V14 · Data Protection
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 14.2.1 (1) | nothing sensitive in the URL or query parameters | deviation → see below | — | search term of the customer search is in the URL |
| 14.1.1 (2) | sensitive data named and assigned to protection levels | open | — | list missing |

### V15 · Secure Coding and Architecture
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 15.2.1 (1) | no third-party component past its update deadline from 15.1.1 | met | own command outside the check run (`docs/supply-chain.md` §2) | package audit 0 open findings · YYYY-MM-DD |
| 15.3.1 (1) | return only the fields of a record that are needed | open | — | customer list returns the whole object — finding in `work/reviewer/YYYY-MM-DD-customer-list.md` |

### V16 · Security Logging and Error Handling
*(no level-1 requirement — hence level 2 here for the level-2 areas)*
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| 16.3.1 (2) | every sign-in logged, successful and failed | met | `<source-dir>/lib/event.ts:17` | one success, one failed attempt → two entries, without the password |
| 16.5.1 (2) | on an unexpected error a generic message, no internals | met | error page `<source-dir>/error.tsx` | forced error → no stack trace in the response |
| 16.1.1 (2) | inventory: what is logged where, how long it is kept | open | — | missing |

### V17 · WebRTC
| No. (level) | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| V17 (2) | whole chapter | not applicable | — | no real-time audio/video feature |

### MASVS 2.1.0 — app
<!-- ADJUST: delete if there is no app. -->
| Control | Requirement | Verdict | Evidence | Measurement |
|---|---|---|---|---|
| MASVS-STORAGE-1 | session key only in the secure device storage | met | `<app-dir>/lib/storage.ts:9` | plain storage searched after sign-in: no key |
| MASVS-NETWORK-1 | all network traffic encrypted | met | network settings of the app | unencrypted address → rejected by the platform |
| MASVS-RESILIENCE-2 | protection against tampering with the app | not applicable | — | no secret and no rule in the app that would make tampering worthwhile |

---

## Justified deviations

A deviation is decided, not overlooked. Per deviation: **requirement · what deviates · why · limit
(what keeps it small) · conditions · who decided · revisit**.

### A1 · 14.2.1 — search term of the customer search in the URL *(invented example)*
- **Deviation:** the customer search (slice A2.01) puts the search term — often a name — into the
  query parameter, so that the back button and bookmarks work.
- **Why:** usability; the alternative (search only via form submission) loses the history.
- **Limit:** only the search term, never an identifier or a key; the page sends no referrer to outside
  addresses (`Referrer-Policy: no-referrer`).
- **Conditions:** the server's access log cuts off query parameters; test case "search term is not in
  the log" must turn red if the cutting is missing.
- **Decided:** owner, YYYY-MM-DD · **Revisit:** when the search gets more fields.

### A2 · 3.4.1 — HSTS missing on the redirect *(invented example)*
- Limited until production; condition: set and measured in the slice "set up server".

---

## Conflict

Where two requirements contradict each other, or a requirement contradicts a product wish: both sides,
who decides, what applies until then. `reviewer` searches for the word "Conflict" and never resolves one
silently — it presents it to the owner as a choice.

| No. | Conflict | applies until decided | decides |
|---|---|---|---|
| Conflict 1 *(example)* | 7.3.1 inactivity timeout ↔ wish to stay signed in on a shared device | 30 minutes | owner |

---

## Open before production

Findings of the class **before production** (`.claude/agents/reviewer.md`) and open lines of the target
level, each with a slice number. **Empty before real data or real money arrives.**

| No. | what is missing | Slice | Gate |
|---|---|---|---|
| 13.3.1 | secrets into a vault | A9.02 *(example)* | before the first real user |
| 16.1.1 | log inventory with retention period | A9.03 *(example)* | same |
| 12.1.1 · 12.2.1 | measure TLS on the production server | A9.01 *(example)* | same |
