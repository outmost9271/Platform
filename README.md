# Platform

Platform is an internal customer management system with customers, contacts, independent product lines, service tickets and follow-ups, daily/weekly reports, and platform capabilities for accounts, organization, roles, posts, logs, files, settings, and API tokens.

[中文说明](README.zh.md) · [日本語](README.ja.md)

## Stack

- .NET 11, ASP.NET Core, EF Core, PostgreSQL
- React, TypeScript, Vite, Mantine
- Redis, SignalR; local disk, S3, or RustFS storage
- xUnit, Testcontainers, Vitest, Playwright

## Development and maintenance

The versioned guides below are the authoritative sources (currently in Chinese). Keep runtime and verification commands there rather than duplicating them in translated entry points.

- [Agent instructions](AGENTS.md)
- [Architecture and module map](docs/architecture.md)
- [Development, verification, and API generation](docs/development.md)
- [Frontend design and component reuse](frontend-design-style.md)
- [Deployment and data boundaries](docs/deployment.md)
- [Documentation ownership and update workflow](docs/documentation.md)

Release builds require an ImageSharp license. The independent local test deployment currently publishes Debug builds while running in Production; see the guides for the distinction. Existing database passwords are not reset by changing initialization variables.

Repository: <https://github.com/outmost9271/Platform>. Build-only credentials for private contributor data must not use browser-exposed `VITE_*` variables.

## License

See [LICENSE.txt](LICENSE.txt), [NOTICE](NOTICE), [LICENSE_ADDENDUM.txt](LICENSE_ADDENDUM.txt), and [PROPRIETARY_COMPONENTS.md](PROPRIETARY_COMPONENTS.md) for licensing and original attribution.
