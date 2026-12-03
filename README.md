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
├── YIIXCRM/                  # Application and React client
├── YIIXCRM.AppHost/          # Aspire development orchestration
├── YIIXCRM.Test/             # Unit tests
└── YIIXCRM.Integration.Test/ # Integration tests
```

## Development

Requirements: .NET SDK 11, Node.js 24+, pnpm, and PostgreSQL.

```bash
export YIIXCRM_ConnectionStrings__Database='Host=localhost;Database=yiixcrm;Username=postgres;Password=postgres'
dotnet run --project src/YIIXCRM/YIIXCRM.csproj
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
cd src/YIIXCRM/ClientApp
pnpm install
pnpm dev
```

With the development backend running, regenerate the API client using `pnpm genapi`.

## Verification

```bash
dotnet build src/YIIXCRM.slnx -c Release -m:1
dotnet test src/YIIXCRM.Test/YIIXCRM.Test.csproj -c Release -m:1
dotnet test src/YIIXCRM.Integration.Test/YIIXCRM.Integration.Test.csproj -c Release -m:1

cd src/YIIXCRM/ClientApp
pnpm check
pnpm test
pnpm exec oxlint
pnpm exec vite build
```

Browser checks should cover rendering, administrator login, posts, users, logs, settings, and health checks.

## License

See `LICENSE.txt`, `NOTICE`, `LICENSE_ADDENDUM.txt`, and the related license files for core licensing and original attribution.
