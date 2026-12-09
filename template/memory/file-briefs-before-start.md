---
name: file-briefs-before-start
description: "File agent briefs in work/lead/ and commit them before the start"
metadata:
  type: feedback
---

Every brief — especially in a wave with several runs — is first written and committed as a file
`work/lead/YYYY-MM-DD-brief-NNN-<topic>.md` (for waves with a territory table). Then each agent starts
with nothing but a pointer to its lines.

**Why:** When the machine crashed, the logs of four of the five running agents were empty, and the
lead's session file broke off mid-sentence. The briefs had to be rewritten from the slice plan. The
session's notes folder is emptied on restart.

**How to apply:** File first, then commit, then start. See [[crash-memory-and-git]].
