# YIIXCRM

YIIXCRM is the foundation for an internal customer relationship management system. The current codebase provides accounts, posts, user administration, logs, file storage, platform settings, and API tokens.

## Stack

- .NET 11, ASP.NET Core, EF Core, PostgreSQL
- React, TypeScript, Vite, Mantine
- Redis and SignalR
- Local disk, S3, or RustFS storage
- xUnit, Testcontainers, and Playwright

## Projects

```text
src/
├── Platform.Web/              # Application and React client
├── Platform.AppHost/          # Aspire development orchestration
├── Platform.UnitTests/        # Unit tests
└── Platform.IntegrationTests/ # Integration tests
```

## Development

Requirements: .NET SDK 11, Node.js 24+, pnpm, and PostgreSQL.

```bash
export YIIXCRM_ConnectionStrings__Database='Host=localhost;Database=yiixcrm;Username=postgres;Password=postgres'
dotnet run --project src/Platform.Web/Platform.Web.csproj
```

The application listens on `8080`, the Vite development server on `63000`, and health checks and metrics on `3000`.

Development administrator:

```text
Username: xiaoshae
Password: Admin@2022
```

Set `YIIXCRM_ADMIN_PASSWORD` in production. The platform display name is `YIIXCRM` without a suffix.

## Client

```bash
cd src/Platform.Web/ClientApp
pnpm install
pnpm dev
```

With the development backend running, regenerate the API client using `pnpm genapi`.

Repository: https://github.com/outmost9271/Platform. For private-repository contributor data,
set `GH_TOKEN` (or `GITHUB_TOKEN`) with repository read access in the build environment.
Do not use a `VITE_*` variable for this credential: it is only consumed by the build plugin.
Without access, contributor fetching logs a warning and the application still builds.

The image publishing workflows use `GHCR_PACKAGE: platform/yiixcrm` for both publishing
and cleanup (`ghcr.io/outmost9271/platform/yiixcrm`). Existing images under the previous
repository path are not migrated by these workflows. Docker Hub remains `outmost9271/yiixcrm`.

## Verification

```bash
dotnet build src/Platform.slnx -c Release -m:1
dotnet test src/Platform.UnitTests/Platform.UnitTests.csproj -c Release -m:1
dotnet test src/Platform.IntegrationTests/Platform.IntegrationTests.csproj -c Release -m:1

cd src/Platform.Web/ClientApp
pnpm check
pnpm test
pnpm exec oxlint
pnpm exec vite build
```

Browser checks should cover rendering, administrator login, posts, users, logs, settings, and health checks.

## License

See `LICENSE.txt`, `NOTICE`, `LICENSE_ADDENDUM.txt`, and the related license files for core licensing and original attribution.
