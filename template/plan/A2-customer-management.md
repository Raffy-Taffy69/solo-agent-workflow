# A2 · Customer management — slice plan (invented example)

<!-- Slice plan of a module (field `file` in plan/tasks.json): order, gates,
scope. The slices themselves live only in tasks.json. -->

## Goal
Staff find, create and maintain the customers of their own tenant.

## Order and gates
1. A2.01 Customer list with search — gate: separation test case "another tenant sees nothing".
2. A2.02 Create and edit a customer.
3. A2.03 Detect duplicates — waits for the domain expert's rule.
4. A2.04 Customer card — only after sign-off (`plan/signoff/A2.04.html`).

## Not in this module
Import from spreadsheets (backlog V-01), roles and permissions (B1).
