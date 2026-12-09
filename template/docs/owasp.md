# Security per OWASP — ASVS (web and server) and MASVS (app)

How this project checks security. **This file explains the standard**; what is met, open or deviating
in the project is in `docs/security.md` (one truth per thing). `reviewer` reads both only targeted, via
`grep`.

<!-- ADJUST: if there is no app, delete the MASVS sections. If a newer ASVS version is adopted, fetch
version, numbers and chapter list here fresh from the source — do not update them by hand. -->

**Proven is what has a source.** Numbers and chapters below come from the official OWASP sources (list
at the end, retrieved when this template was created). What is our own assessment is marked as such.

---

## 1 · What the two standards are

| | **ASVS** — Application Security Verification Standard | **MASVS** — Mobile Application Security Verification Standard |
|---|---|---|
| applies to | web applications and services: server, interfaces, web front end | mobile apps (iOS, Android) |
| version | **5.0.0**, May 2025 | **2.1.0** |
| structure | 17 chapters (`V1` … `V17`), each split into sections; every requirement with number and level | 8 groups (`MASVS-STORAGE` …), 24 controls in total (`MASVS-STORAGE-1` …) |
| size | 345 requirements *(own count of version 5.0.0; the standard itself says "around 350")* | 24 controls |
| checked with | Cheat Sheets (how do I build it), Web Security Testing Guide (how do I test it) | MASTG — Mobile Application Security Testing Guide |
| licence | CC BY-SA 4.0 | CC BY-SA 4.0 |

Both are **lists of requirements**, not building instructions. An ASVS requirement is written so that
the check ends with "passed" or "failed". MASVS explicitly refers to ASVS for the server behind the
app — **an app with a server needs both**.

**Where the full text is:** not in this folder, but as a PDF (and machine-readable as CSV/JSON) from
OWASP — step in `docs/setup.md` of the package. When in doubt, the PDF applies, not the excerpt in
`docs/security.md`.

<!-- ADJUST: enter where the ASVS PDF is stored in the project, e.g. `docs/owasp/` — and add it to
`.gitignore` if it should not be checked in. -->

---

## 2 · The ASVS levels — and how to choose one

**Fact (ASVS 5.0.0, "What is the ASVS?"):** three levels, each builds on the previous one.

| Level | According to the standard | Requirements *(own count)* |
|---|---|---|
| **1** | the minimum; first line of defence; "around 20%" of the requirements, deliberately as few as possible | **70** |
| **2** | "Most applications should be striving to achieve this level"; together with level 1 around 70 % | **183** more (253 in total) |
| **3** | highest level, the last ~30 % | **92** more (345 in total) |

**Fact:** the standard does not prescribe a level. The organisation chooses it based on its own risk
analysis, may implement requirements of a higher level **earlier** where its risk demands it, and should
maintain its own tailored version — **with level 1 as the baseline** and without chapters that do not
occur (example in the standard: GraphQL, WebSockets, SOAP, if unused).

**Proposal for this project (assessment, not prescribed by the standard):**

| Area | Level |
|---|---|
| everything | **level 1**, complete, from the first slice on |
| authentication, permissions, tenants, money, files, especially sensitive data | **level 2** for the chapters that touch these areas (table in section 6) |
| level 3 | not the goal; individual requirements only with a reason |

**Why level 1 alone is not enough (from the count):** chapters **V16** (security logging and error
handling) and **V17** have **not a single** level-1 requirement, and the separation between tenants
(**8.4.1**) is level 2. "Level 1 everywhere" would therefore mean: no mandatory log of sign-ins and no
explicit tenant separation. Hence the level-2 areas.

<!-- ADJUST: set the level and areas and write them into the header of docs/security.md. The decision is
made by the owner (choice menu), not by an agent. -->

---

## 3 · The chapters of ASVS 5.0.0

Chapter names as in the standard; the sentence is our own short version of the chapter's goal. Numbers:
own count per level (1 · 2 · 3).

| Chapter | what it is about | 1 · 2 · 3 |
|---|---|---|
| **V1** Encoding and Sanitization | outside data is never read as a command: encode output to fit, parameterise queries, sanitise HTML, deserialise safely | 8 · 19 · 3 |
| **V2** Validation and Business Logic | check input against the domain expectation, on the server; business flows in the right order, with limits and against automation | 4 · 7 · 2 |
| **V3** Web Frontend Security | browser protection: cookies, security headers (HSTS, CORS), origin separation, content not rendered the wrong way | 8 · 11 · 12 |
| **V4** API and Web Service | interfaces: correct content type, clean HTTP messages, GraphQL and WebSocket | 2 · 8 · 6 |
| **V5** File Handling | limit uploads by size and type, store them non-executable, paths never from user input, name downloads safely | 4 · 5 · 4 |
| **V6** Authentication | passwords, protection against brute force, credential life cycle, second factor, external identity providers | 13 · 22 · 12 |
| **V7** Session Management | sessions unique, not guessable, new after sign-in, with time limits and an effective sign-out | 6 · 12 · 1 |
| **V8** Authorization | permissions documented, enforced on the server per function and per record, tenants separated | 4 · 3 · 6 |
| **V9** Self-contained Tokens | tokens with embedded claims (e.g. JWT): signature, allowed algorithms, validity period | 4 · 3 · 0 |
| **V10** OAuth and OIDC | sign-in and access via OAuth/OpenID Connect — client, resource server, authorisation server, consent | 5 · 24 · 7 |
| **V11** Cryptography | key management documented, only approved algorithms, secure random values | 3 · 11 · 10 |
| **V12** Secure Communication | TLS everywhere, current versions, also between your own services | 3 · 6 · 3 |
| **V13** Configuration | secure defaults, secrets in a vault, no debug modes and no `.git` in what is shipped | 1 · 12 · 8 |
| **V14** Data Protection | name and classify sensitive data, not in URLs, caches or to third parties, clear leftovers in the browser | 2 · 7 · 4 |
| **V15** Secure Coding and Architecture | third-party libraries with update deadlines, return only the fields needed, program defensively and safely under concurrency | 3 · 10 · 8 |
| **V16** Security Logging and Error Handling | log security events, protect logs, report errors generically and fail securely | 0 · 16 · 1 |
| **V17** WebRTC | real-time audio/video/data: TURN servers, media, signalling | 0 · 7 · 5 |
| **Total** | | **70 · 183 · 92 = 345** |

**Number format (fact, ASVS):** `<chapter>.<section>.<requirement>`, e.g. `8.2.2`. Because numbers
change between versions, the standard recommends the form with the version: **`v5.0.0-8.2.2`**.
In the project: the version **once** in the header of `docs/security.md`, in a finding `(ASVS v5.0.0-8.2.2)`.

---

## 4 · MASVS 2.1.0 — groups and controls

| Group | what it is about | Controls |
|---|---|---|
| **MASVS-STORAGE** | store sensitive data on the device securely, do not let it leak | -1, -2 |
| **MASVS-CRYPTO** | strong, current cryptography; manage keys according to best practice | -1, -2 |
| **MASVS-AUTH** | secure authentication and authorisation, local authentication (e.g. biometric), additional authentication for sensitive operations | -1, -2, -3 |
| **MASVS-NETWORK** | secure all network traffic; pin the identity of your own endpoints (pinning) | -1, -2 |
| **MASVS-PLATFORM** | secure inter-process communication, WebViews, user interface | -1, -2, -3 |
| **MASVS-CODE** | current platform, enforceable updates, no components with known vulnerabilities, validate input | -1 … -4 |
| **MASVS-RESILIENCE** | platform integrity, protection against tampering, static and dynamic analysis | -1 … -4 |
| **MASVS-PRIVACY** | minimal access, no re-identification, transparency, user control over their data | -1 … -4 |

**Levels in MASVS — different from ASVS (fact):** the former levels L1, L2 and R are **no longer part of
MASVS** since version 2. They were turned into "MAS Testing Profiles" and moved to the MASTG. The
profiles are called **L1, L2, R** (resilience) and **P** (privacy).
**How the profiles are delimited exactly today: not proven** — OWASP's profile page could not be
retrieved when this template was created; read up there before deciding.
*Only for orientation, historical (MASVS 1.5.0):* L1 "Standard Security" for every app, L2
"Defense-in-Depth" for apps with highly sensitive data, R additionally against tampering and reverse
engineering — never as a replacement for security controls.

**Proposal (assessment):** go through all 24 controls and give each one line in `docs/security.md`
(applies / not applicable with a reason); `RESILIENCE` only if tampering with the app is a real risk.

---

## 5 · How `reviewer` proves a requirement

A verdict is only a verdict once it can be checked. For **every** line in `docs/security.md`:

| Field | what goes in | Example (invented) |
|---|---|---|
| **Number** | ASVS or MASVS number, at the start of the line, so that `grep -n "8.2.2" docs/security.md` finds it | `8.2.2` |
| **Requirement** | in your own words, one sentence; the wording is in the PDF | a record can only be reached with permission for exactly this record |
| **Verdict** | `met` · `open` · `deviation` · `not applicable` · `don't know` | met |
| **Evidence** | **file:line** of the place that enforces it — not "is implemented" | `<source-dir>/lib/access.ts:31` |
| **Measurement** | what ran, with a number, and the **counter-check**: safeguard removed → which test case red | test case "other tenant" 4/4 green; filter removed → 4 red |
| **Status** | commit and date of the measurement | `a1b2c3d`, YYYY-MM-DD |

Rules:
- **Listed is not checked.** A number without a verdict is a gap, not a tick. Unlisted requirements of
  the target level are the worst situation — they look like "no problem".
- Say **measured or carried over**: did this run measure, or does the verdict come from an earlier
  report?
- **A verdict without a measurement** is called "verdict, no measurement" — allowed, but marked as such.
- **Deviation** only with reason, limit and conditions in the section "Justified deviations" — a
  well-built deviation that is recorded nowhere fails every review.
- If a verdict changes: old → new rating, reason, evidence. Never overwrite silently.

**How a finding carries the number** (finding format from `.claude/agents/reviewer.md`):

```
[HIGH] <source-dir>/lib/customers.ts:58 — search does not filter by tenant     (ASVS v5.0.0-8.2.2)
Attack path: signed-in user of tenant A calls the search with names from tenant B
Fix:         query via the one access path with the tenant reference
Proof:       test case "other tenant sees nothing" must turn red if the filter is missing
```

App findings carry the control: `(MASVS-STORAGE-1)`. If no number fits, it says `(no number)` — and
the finding still counts.

---

## 6 · Which slices trigger which chapters

Meant are **kinds of slices** (by what the diff touches). When `reviewer` is required at all is set by
`docs/agent-ground-rules.md` (E5, decided on the diff); this table says **what** it then checks against.
*The mapping is our own assessment based on the chapter contents.*

| Slice touches … | ASVS chapters (level 1 always; **bold** = level-2 area) | App in addition |
|---|---|---|
| sign-in, password, second factor, sign-in link | **V6**, **V7**, 2.4 (rate limiting), 14.2.1 (nothing sensitive in the URL), **16.3** (log sign-ins) | MASVS-AUTH, -STORAGE |
| roles and permissions | **V8**, 15.3.1 (only the fields needed), **16.3** (log denied access) | MASVS-AUTH |
| tenants | **8.2.2**, **8.4.1**, 15.3.1, database policy; counter-check "other tenant" mandatory | — |
| input, forms, search | V1, V2.2, 3.2.2 | MASVS-CODE-4 |
| business flow, states | V2.3 (order, limits, transactions, locks), 15.4 | — |
| money | **V2.3**, **2.4**, **15.4**, V11 (verify signatures), **V16** | MASVS-NETWORK |
| files, uploads, downloads | **V5**, 3.2.1 | MASVS-STORAGE, -PLATFORM |
| especially sensitive data | **V14**, **V11**, **13.3** (secrets), **16.2.5** (log by protection level) | MASVS-STORAGE, -CRYPTO, -PRIVACY |
| web front end | V3, 14.3.1 (leftovers in the browser) | — |
| outward interface, webhook | V4, V12, 13.1.1 (connections documented), 13.2 | MASVS-NETWORK |
| external sign-in (OAuth, OIDC), tokens | V10, V9 | MASVS-AUTH-1 |
| operations, roll-out, configuration | V13 (13.4.1: no `.git` shipped), V12 | MASVS-CODE-1, -2 |
| new dependency | 15.1.1, 15.2.1 (update deadlines) | MASVS-CODE-3 |
| logging, error pages | **V16** (16.5: report generically, fail securely) | MASVS-STORAGE-2 |
| real-time audio/video | V17 | — |

<!-- ADJUST: add or delete lines for the product's areas; update "bold" according to the level chosen
in section 2. -->

---

## 7 · Documented decisions — mandatory, not decoration

**Fact (ASVS 5.0.0):** some requirements demand that the project **writes down** a decision (rules for
input, permissions, rate limiting, update deadlines …). They are always in the first section of a
chapter (`X.1`), and for each there is an implementation requirement — document and implementation are
checked separately.

| Level | Documentation requirements |
|---|---|
| 1 | **2.1.1** (validation rules for input) · **6.1.1** (protection against brute force) · **8.1.1** (permission rules) · **15.1.1** (update deadlines for third-party components) |
| 2 | 2.1.2 · 2.1.3 · 5.1.1 · 6.1.2 · 6.1.3 · 7.1.1 · 7.1.2 · 7.1.3 · 8.1.2 · 11.1.1 · 11.1.2 · 13.1.1 · 14.1.1 · 14.1.2 · 15.1.2 · 15.1.3 · 16.1.1 |
| 3 | 3.1.1 · 8.1.3 · 8.1.4 · 11.1.3 · 11.1.4 · 13.1.2 · 13.1.3 · 13.1.4 · 15.1.4 · 15.1.5 |

*(own count of the `X.1` sections; in the standard 11.1 is called "Cryptographic Inventory and
Documentation".)* The place for them is `docs/security.md` — the decision is where `reviewer` looks for
it, not in a report.

---

## 8 · OWASP Top 10 as a quick view

The Top 10 are **not a checklist**, but a ranking of the most common risk classes — good for telling a
person in one sentence what a finding protects against. Checking is done against ASVS.

**Fact:** edition 2025 (page `top10.owasp.org/2025/`, as of when this template was created; whether the
edition counts as final there, the page does not say). **Mapping to ASVS chapters: own assessment**, not
from OWASP.

| Top 10:2025 | in plain language | ASVS chapters (assessment) |
|---|---|---|
| A01 Broken Access Control | someone sees or changes what is not theirs | V8, 3.5, V4 |
| A02 Security Misconfiguration | insecure defaults, debug on, headers missing | V13, 3.4, V12 |
| A03 Software Supply Chain Failures | a third-party library brings the vulnerability with it | V15.1, V15.2, 3.6 |
| A04 Cryptographic Failures | weak or wrongly used encryption | V11, V12, V14 |
| A05 Injection | input is executed as a command | V1, V2.2 |
| A06 Insecure Design | the flow itself can be attacked | V2.3, V15, all `X.1` decisions |
| A07 Authentication Failures | sign-in can be bypassed or brute-forced | V6, V7, V9, V10 |
| A08 Software or Data Integrity Failures | unchecked data or packages are trusted | 1.5, V9, 3.6, 15.2 |
| A09 Security Logging and Alerting Failures | an attack goes unnoticed | V16.1 – V16.4 |
| A10 Mishandling of Exceptional Conditions | in the error case a door opens or too much is revealed | V16.5, 2.3.3 |

---

## 9 · Cheat Sheets and further sources

- **How do I build a requirement?** OWASP Cheat Sheet Series — one page per topic (e.g.
  Authentication, Authorization, Session Management, Input Validation, File Upload, Logging):
  https://cheatsheetseries.owasp.org/ — `builder` looks things up there, targeted, instead of from memory.
- **How do I test it?** Web: OWASP Web Security Testing Guide. App: MASTG, https://mas.owasp.org/
- **Machine-readable:** ASVS is also published as CSV and JSON — handy for building an excerpt for
  `docs/security.md` (`grep` on number and level) instead of copying by hand.

## Sources (official, retrieved when this template was created)

| What | Address |
|---|---|
| ASVS, project page | https://owasp.org/www-project-application-security-verification-standard/ |
| ASVS 5.0.0, source per chapter (release tag) | https://github.com/OWASP/ASVS/tree/v5.0.0_release/5.0/en |
| ASVS 5.0.0, PDF/CSV/JSON | https://github.com/OWASP/ASVS/releases — file `OWASP_Application_Security_Verification_Standard_5.0.0_en.pdf` |
| MASVS 2.1.0 | https://github.com/OWASP/owasp-masvs/tree/v2.1.0 · https://mas.owasp.org/MASVS/ |
| MAS profiles (names) | https://github.com/OWASP/maswe (`.github/instructions/maswe.instructions.md`) · profile page https://mas.owasp.org/Profiles/ |
| Top 10:2025 | https://top10.owasp.org/2025/ |
| Cheat Sheets | https://cheatsheetseries.owasp.org/ |

Licence of ASVS and MASVS: Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0). This file takes
over no wording except chapter and group names and short, marked quotes.
