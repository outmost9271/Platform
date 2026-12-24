# Only for the isolated workbench, not a release image.
# Compose supplies both from the worktree. Fail closed on a bare build without arguments.
ARG NODE_VERSION=version-required
ARG SDK_VERSION=version-required
FROM node:${NODE_VERSION}-bookworm-slim AS vite
WORKDIR /client
COPY src/Platform.Web/ClientApp/package.json src/Platform.Web/ClientApp/pnpm-lock.yaml src/Platform.Web/ClientApp/pnpm-workspace.yaml ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" && chown node:node /client
USER node
RUN pnpm install --frozen-lockfile
COPY src/Platform.Web/ClientApp/*.html src/Platform.Web/ClientApp/tsconfig*.json src/Platform.Web/ClientApp/vite.config.mts src/Platform.Web/ClientApp/postcss.config.mjs ./
COPY src/Platform.Web/ClientApp/plugins/ ./plugins/
# /client/src and the per-instance TLS secrets are read-only. Dependencies live in the image.
# Cookies span ports. Match the API's 32 KiB header limit when several workbenches are signed in.
CMD ["node", "--max-http-header-size=32768", "node_modules/vite/bin/vite.js", "--mode", "workbench", "--configLoader", "runner"]

FROM mcr.microsoft.com/dotnet/sdk:${SDK_VERSION} AS publish
WORKDIR /src
COPY src/global.json src/Directory.Packages.props ./
COPY src/Platform.Web/Platform.Web.csproj Platform.Web/
RUN dotnet restore Platform.Web/Platform.Web.csproj
COPY src/Platform.Web/ Platform.Web/
RUN dotnet publish Platform.Web/Platform.Web.csproj --no-restore -c Debug -p:PlatformPreview=true -o /publish

# An explicit seed command builds the importer. Neither the app nor Vite ships it.
FROM publish AS seed-build
COPY src/Platform.Workbench/ Platform.Workbench/
RUN dotnet publish Platform.Workbench/Platform.Workbench.csproj -c Debug -p:PlatformPreview=true --source /root/.nuget/packages -o /seed

FROM mcr.microsoft.com/dotnet/aspnet:11.0.1-alpine3.24 AS runtime
ENV DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false LC_ALL=en_US.UTF-8
RUN apk add --no-cache wget icu-data-full icu-libs ca-certificates tzdata krb5-libs
WORKDIR /app

FROM runtime AS seed
COPY --from=seed-build /seed .
USER $APP_UID
ENTRYPOINT ["dotnet", "Platform.Workbench.dll"]

FROM runtime AS api
COPY --from=publish /publish .
ENTRYPOINT ["dotnet", "Platform.Web.dll"]
