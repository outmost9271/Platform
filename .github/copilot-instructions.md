# YIIXCRM — AI Coding Agent Guide

YIIXCRM is the foundation for an internal customer relationship management system. The current application is a full-stack base platform with accounts, posts, user administration, logs, files, settings, API tokens, and real-time administration logs. It is not a competition or team-management platform.

## Architecture

- Backend `src/Platform.Web`: ASP.NET Core 11, EF Core 11, PostgreSQL.
- Frontend `src/Platform.Web/ClientApp`: React 19, TypeScript, Vite, Mantine.
- Development orchestration `src/Platform.AppHost`: PostgreSQL, Redis, and RustFS through Aspire.
- Unit tests `src/Platform.UnitTests`.
- Integration tests `src/Platform.IntegrationTests` using Testcontainers.

The main application root namespace is `Platform.Web`. The main assembly is `Platform.Web.dll`, and the frontend package is `platform-web-client`. The platform display name is always `YIIXCRM` without a suffix.

## Current backend modules

- Controllers: `AccountController`, `AdminController`, `ApiTokenController`, `AssetsController`, `EditController`, `ErrorController`, `InfoController`, and `PasskeyController`.
- Data entities: `UserInfo`, `Post`, `Config`, `LogModel`, `LocalFile`, and `ApiToken`, plus Identity and Data Protection tables.
- Repositories follow the `IRepository` pattern and live in `Repositories/`.
- Services cover cache, configuration, captcha, mail, token handling, and health checks.
- `AdminHub` at `/hub/admin` streams administration logs.
- Local disk and S3-compatible storage are selected with `ConnectionStrings:Storage`.
- Redis is optional; without it, distributed cache uses memory.
- OpenTelemetry, Prometheus, health checks, and structured logs remain enabled through existing configuration points.

`EditController` only manages posts. `AdminController` only manages users, settings, logs, and files. Keep unrelated competition, team, challenge, submission, division, and container-domain code out of this base platform.

## Database

PostgreSQL is required. Set:

```text
YIIXCRM_ConnectionStrings__Database
```

There are currently no EF migration files. Startup calls `EnsureCreatedAsync`, which creates the retained schema on a new database. Be conservative with schema changes and test both a new database and any existing database that must be retained.

The development administrator username is lowercase `admin`. Its development password is `Admin@2022`; production uses `YIIXCRM_ADMIN_PASSWORD`.

## Runtime identifiers

- Environment variable prefix: `YIIXCRM_`
- Authentication cookie: `YIIXCRM_Token`
- Browser cache database: `yiixcrm-cache`
- Redis SignalR channel prefix: `YIIXCRM`
- OpenTelemetry service name: `YIIXCRM`
- Loki application label: `yiixcrm`
- Integration test mode: `YIIXCRM_INTEGRATION_TEST_MODE`

## Frontend

- File-based routes are under `ClientApp/src/pages`.
- Shared UI lives in `ClientApp/src/components`.
- Data access uses the generated `ClientApp/src/Api.ts` client with axios and SWR.
- `LogoHeader`, `AppFooter`, and `usePageTitle` use the configured title with no suffix.
- Preserve existing layout, theme, and interaction patterns when working on the shared base.
- Regenerate the client with `pnpm genapi` instead of manually editing generated output. Verify the axios, `apiLanguage`, and SWR imports after generation.

## Development and verification

```bash
dotnet run --project src/Platform.Web/Platform.Web.csproj
cd src/Platform.Web/ClientApp && pnpm install && pnpm dev

dotnet build src/Platform.slnx -c Release -m:1
dotnet test src/Platform.UnitTests/Platform.UnitTests.csproj -c Release -m:1
dotnet test src/Platform.IntegrationTests/Platform.IntegrationTests.csproj -c Release -m:1

cd src/Platform.Web/ClientApp
pnpm check
pnpm test
pnpm exec oxlint
pnpm exec vite build
```

For deployment changes, also verify the actual browser page, lowercase `admin` login, posts, users, logs, settings, `/healthz`, and `/api/Config`. Keep independent Docker Compose projects on separate networks and data directories.

## Licensing and attribution

Core licensing and original attribution are documented in `LICENSE.txt`, `NOTICE`, `LICENSE_ADDENDUM.txt`, and `PROPRIETARY_COMPONENTS.md`. Restricted component identifiers and license references are not ordinary branding strings; handle them separately from the YIIXCRM display name.
