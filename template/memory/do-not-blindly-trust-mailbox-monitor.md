---
name: do-not-blindly-trust-mailbox-monitor
description: "Do not blindly trust the mailbox monitor — before every \"I'm waiting\" query post.sh new yourself"
metadata:
  type: feedback
---

**Why:** Twice the second machine reported "done — waiting", the monitor showed nothing; the owner had
to ask ("check again, it's not doing anything"). After every restart the monitor showed old receipts
again, and new messages did not reliably come through.

**How to apply:** On every monitor expiry and before every "I'm waiting", additionally check
`post.sh new` and the last commit of the working branch over there. Instead of `post.sh watch`, use a
monitor that queries `post.sh new` every two minutes and prints only new IDs; tick off old receipts
with `post.sh read <ID>`. If the other side is building something small, look yourself after 20
minutes at the latest. A session-wide repetition has to be set up again after every restart. See
`docs/mailbox.md`.
