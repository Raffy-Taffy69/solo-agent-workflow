---
name: third-party-test-accounts
description: "The owner creates test accounts for third-party services when a run needs them — test environment free after approval, live never"
metadata:
  type: feedback
---

If a module needs a third-party service (payment, accounting, shipping …), its test or sandbox access is
enough for building and checking. **The owner creates it himself** (nothing goes out without him). Once
he has approved calls against the test environment, they need no individual approval any more; the
lead records in `docs/decisions.md` who called what.

**Why:** Modules depended on a long chain (business registration → account → service), although the
test environment was enough for building. Asking for every test call slowed things down; nothing real
flows in the test environment.

**How to apply:** When planning a slice, report which test account is needed from when; request
time-limited test access only when a run actually uses it. Never live keys, never real money, no
settings on the real account. Never put keys in synced folders, never in reports. Briefs to `builder`
name the approval explicitly.
