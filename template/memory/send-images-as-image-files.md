---
name: send-images-as-image-files
description: "Send images for sign-off as individual image files, not as HTML with embedded images"
metadata:
  type: feedback
---

**Why:** Two image reports (HTML, images embedded) were sent to the owner as files. His viewer showed
only the source ("I only see code, no images").

**How to apply:** For the sign-off, extract the embedded images (e.g. Python `re` + `base64`) and send a
few meaningful pairs with telling names (`1a-…-BEFORE.jpg`, `1b-…-AFTER.jpg`) as image files. Keep
using the HTML report for the plan tab ([[reports-into-the-plan]]).
