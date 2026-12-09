---
name: reports-into-the-plan
description: "The lead's reports and sign-off lists go as HTML into plan/reports/ (tab \"Reports\"), never as a separate artifact or loose file"
metadata:
  type: feedback
---

Night, daily and evening reports of the lead and the sign-off lists ("What you need to do") belong in
the *Reports* tab of the plan as `plan/reports/YYYY-MM-DD-<kind>.html`.

**Why:** A night report came as a separate artifact ("why is this separate and not under Reports in the
plan?"), another time the sign-off list lay around as a loose file. One truth per thing. And: the live
plan already listed a new report, but the web version did not load it yet — the owner saw "not
available".

**How to apply:** File following the pattern of the existing ones (starts with `<meta charset>`,
viewport, `<title>`, a subtitle paragraph with the same class as in the existing reports),
`python3 plan/build-plan.py`, and **publish every new report right away** — even if the plan is otherwise published only once per night.
See [[report-only-what-is-new]].
