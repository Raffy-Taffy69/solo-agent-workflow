---
name: no-access-to-real-personal-data
description: "From the first real user on, Claude has no access to production data, backups or logs containing personal data"
metadata:
  type: feedback
---

Working with test data and the test environment is allowed **until the first real people use the
product**. From then on: no reading of the production database, backups, uploads or logs containing
personal data. Commands against production are started by the owner himself. Debugging only with
sample data or with excerpts he has redacted.

**Why:** Data protection for end users. The product processes their data on behalf of customers; Claude
is not an authorised recipient.

**How to apply:** Before every production command, every backup, every log read, check whether there
are already real users. When in doubt, do not read, and ask. Belongs in every agent brief that touches
production. Never read `.env` or keys.
