# AI Coding Agent Guide

Use the versioned [repository instructions](../AGENTS.md) as the primary development entry point. Read the guides relevant to the task rather than keeping a separate copy of architecture, credentials, or commands here.

- [Architecture and current modules](../docs/architecture.md)
- [Development and verification](../docs/development.md)
- [Frontend design entry](../frontend-design-style.md)
- [Documentation ownership](../docs/documentation.md)
- [Deployment and data boundaries](../docs/deployment.md)

For frontend changes, choose an existing page pattern and inspect the component index and real usage before implementing. Reuse existing components instead of copying near-identical UI. Keep visual/interaction contracts separate from business rules.

For business changes, consult the relevant guide: [customers](../docs/business/customers.md), [tickets and product lines](../docs/business/service-tickets.md), [reports](../docs/business/reports.md), or [permissions](../docs/business/permissions.md). Authentication alone does not imply fine-grained role authorization.

Generated API output and hand-written module clients coexist; do not assume every endpoint is covered by the generated client. Follow the development guide for regeneration and verification.

Do not overwrite versioned instructions with files from another worktree or a machine-local directory. Machine-specific deployment credentials remain outside this guide. Preserve licensing and attribution identifiers documented in the repository.
