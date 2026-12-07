FROM mcr.microsoft.com/dotnet/aspnet:11.0-alpine AS build
ARG TARGETPLATFORM
COPY publish /build
RUN cp -r /build/${TARGETPLATFORM} /publish

FROM mcr.microsoft.com/dotnet/aspnet:11.0-alpine AS final
ARG TARGETPLATFORM
ARG INSTALL_SATORI=true
LABEL io.platform.install-satori=$INSTALL_SATORI

ENV DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false \
    LC_ALL=en_US.UTF-8

WORKDIR /app
RUN apk add --update --no-cache wget icu-data-full icu-libs \
    ca-certificates tzdata krb5-libs && \
    update-ca-certificates

RUN if [ "$INSTALL_SATORI" = "true" ]; then \
        apk add --no-cache unzip && \
        ARCH=$(echo ${TARGETPLATFORM} | cut -d'/' -f2) && \
        if [ "$ARCH" = "amd64" ]; then ARCH="x64"; fi && \
        wget https://github.com/hez2010/Satori/releases/download/20261120.1-net11.0/linux_musl_${ARCH}.zip && \
        unzip linux_musl_${ARCH}.zip -d satori && \
        chmod +x satori/* && \
        mv satori/*.so satori/*.dll /usr/share/dotnet/shared/Microsoft.NETCore.App/$(ls /usr/share/dotnet/shared/Microsoft.NETCore.App)/ && \
        rm linux_musl_${ARCH}.zip && rm -rf satori; \
    fi

COPY --from=build --chown=$APP_UID:$APP_UID /publish .

EXPOSE 8080

HEALTHCHECK --interval=5m --timeout=3s --start-period=10s --retries=1 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/healthz || exit 1

ENTRYPOINT ["dotnet", "Platform.Web.dll"]
