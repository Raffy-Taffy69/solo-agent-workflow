# <project> — Architecture

<!-- ADJUST: empty template. `architect` reads it section by section (`grep -n "^## \|^### " docs/architecture.md`),
hence fixed headings and short sections. The architecture is what is in the code; if this file differs
from it, that is a finding. -->

## Stack
<!-- Framework, database, ORM, hosting — one line each with a reason. -->

## Modules and boundaries
<!-- Which modules exist, who may call whom, what never happens directly. -->

## Data model
<!-- The most important tables/objects and who owns them (tenant, user, system). -->

## States
<!-- State machines of the core objects: states, allowed transitions, who triggers them. -->

## Tenant separation and permissions
<!-- How access to other tenants' data is technically ruled out (one place, not many). -->

## Third-party services
<!-- Each service: what for, which data goes there, what happens on failure. -->

## Decisions
<!-- Forks in the road with date and reference to the line in docs/decisions.md. -->
