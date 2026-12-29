# Isolated SSO handshake only. The build context is the published lab directory, never the secrets directory.
FROM mcr.microsoft.com/dotnet/aspnet:11.0.1-alpine3.24
ENV DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false LC_ALL=en_US.UTF-8
RUN apk add --no-cache wget icu-data-full icu-libs ca-certificates tzdata krb5-libs
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID . .
USER $APP_UID
ENTRYPOINT ["dotnet", "Platform.ATrustLab.dll"]
