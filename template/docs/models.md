# Which model when

Short version: **Opus is the default.** Fable only where a run is rare, has wide impact and needs
judgement rather than diligence. Sonnet only for small things with a duty of evidence. Other vendors'
models not at all.

<!-- ADJUST: set the model names (opus, fable, sonnet) to the models your access offers. -->

## Table

| Role / task | Model | Where set | Why |
|---|---|---|---|
| Lead (main session) | Opus | session | keeps overview, order, approvals — needs depth, runs long |
| `builder`, `app` | Opus | frontmatter `model: opus` | code with a check chain; aborts cost more than the model |
| `builder` size S without risk | Sonnet | **only in the call** (`model: sonnet`) | measured about a third cheaper — but only with a duty of evidence, see below |
| `reviewer` first review (authentication, permissions, tenants, money, files, special data) | Opus | frontmatter | this is where things get broken, not just read |
| `reviewer` re-check of conditions, interfaces without new permissions | Sonnet | in the call | narrowly scoped, the finding already exists |
| `product` design, slice planning | Opus | frontmatter | impact and scope |
| `product` small research (S), without design | Sonnet | in the call | pure fact-finding |
| data file for a sign-off preview from a fixed template | Sonnet | in the call | copying into a fixed format |
| `architect` | **Fable** | frontmatter `model: fable` | rare, wide impact, judgement on trade-offs |
| `legal` | **Fable** | frontmatter `model: fable` | reading and weighing primary sources; every engagement question costs money |
| `consultant` | **Fable** | frontmatter `model: fable` | fresh view without history; second opinion before big forks in the road |
| decisions during absence (reversible matters, wordings) | **Fable** as `consultant` | the lead's brief, granted anew for each absence | work continues without anyone signing off sentences one by one |

**A model in the call beats the frontmatter.** That is why the base models are in the frontmatter, and
the downward deviation (Sonnet) is only in the call — the agent file stays unchanged.

<!-- ADJUST: if `architect` should not always run on Fable, set the frontmatter to opus and assign
Fable per call. Originally architect was set to Fable per call, legal and consultant in the
frontmatter; here uniformly in the frontmatter, so that nobody forgets it. -->

## Opus — the default

Everything not explicitly listed below. Reason: an aborted or half-finished run costs more than the
price difference, because it has to be restarted and re-checked.

## Fable — judgement, not diligence

- Costs about twice as much as Opus per unit of usage. Therefore only for roles that **run rarely and
  have wide impact**: `architect`, `legal`, `consultant`.
- **Not for checking.** Checking is diligence (building cases, seeing red) and stays with Opus.
- **Cut briefs narrowly** and keep caution rules in the brief short: Fable follows accumulated caution
  very precisely and becomes slow and hesitant as a result.
- **Let it decide during absence:** if the owner is away for longer (night, a whole day), he can allow
  the lead to hand open questions to `consultant` (Fable). Fable then decides **reversible matters and
  wordings** (sentences in the interface and in mails are catalogue lines, swappable at any time).
  **Never:** money, legal, scope, deletion, image sign-offs — those are collected on a **morning
  list**. The permission applies **per absence** and is granted anew each time, never continued
  silently. Every Fable decision comes with one sentence in `docs/decisions.md`.

## Sonnet — narrow, with a duty of evidence

Allowed **only** for:

- `builder` slices of size **S without** migration, permissions, tenant separation, policies, security
  functions, money, files, special data and **without tools of the check chain or the migrations** —
  that is, follow-ups to review conditions, pure test cases, texts into the catalogue, small interface
  corrections;
- small `product` research (S) without design;
- `reviewer` re-checks (see table).

The brief of a Sonnet run says word for word:

> Hand in only with the result of your own test run, a red counter-check and a green format and type
> run.

If a Sonnet run hands in **without** these three pieces of evidence, a **new Opus run** takes over — no
continuation via message. If three or more runs are waiting at the test slot, the lead does not start a
new Sonnet `builder` (it would only wait there and then hand in without evidence).

**Why:** a two-week measurement showed savings of about a third, take-overs already included. But
almost every fifth Sonnet run handed in before its own test result, with Opus about every
twenty-fifth. Hence the narrow rule instead of "Sonnet for everything small".

## Other vendors' models — rejected

Two other vendors' models were tried for design and as second readers, and rejected: small quota,
and **every foreign finding costs Claude usage to verify** — no net gain. Cutting the work and
integrating it cost the most, not the generation. No briefs to other vendors' models unless the owner
raises it anew.

## Save on history, not on the model

The biggest saving does not lie in the choice of model: a measurement showed that **almost all usage**
is re-reading the history so far on every request; the cost grows roughly with the square of the run
length. Therefore (details in `agent-ground-rules.md` §1 and §9):

- short runs; fix-ups as a **new** run, not via message to the old one;
- the lead starts fresh after every merge (handover via `docs/status.md`);
- read files only in excerpts (`grep -n`, then the location found).
