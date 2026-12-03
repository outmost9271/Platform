# YIIXCRM

YIIXCRM は、社内顧客管理システムの基盤です。現在のコードは、アカウント、投稿、ユーザー管理、ログ、ファイル保存、システム設定、API トークンなどの共通機能を提供します。

## 技術スタック

- .NET 11、ASP.NET Core、EF Core、PostgreSQL
- React、TypeScript、Vite、Mantine
- Redis、SignalR
- ローカルディスク、S3、RustFS
- xUnit、Testcontainers、Playwright

## プロジェクト構成

```text
src/
├── Platform.Web/              # 主アプリケーションと React フロントエンド
├── Platform.AppHost/          # Aspire 開発環境
├── Platform.UnitTests/        # 単体テスト
└── Platform.IntegrationTests/ # 統合テスト
```

## 開発環境

.NET SDK 11、Node.js 24 以降、pnpm、PostgreSQL が必要です。

```bash
export YIIXCRM_ConnectionStrings__Database='Host=localhost;Database=yiixcrm;Username=postgres;Password=postgres'
dotnet run --project src/Platform.Web/Platform.Web.csproj
```

バックエンドは `8080`、Vite 開発サーバーは `63000`、ヘルスチェックとメトリクスは `3000` を使用します。

開発環境の管理者は `xiaoshae`、初期パスワードは `Admin@2022` です。本番環境では `YIIXCRM_ADMIN_PASSWORD` を設定します。表示名は接尾辞のない `YIIXCRM` です。

## フロントエンド

```bash
cd src/Platform.Web/ClientApp
pnpm install
pnpm dev
```

開発用バックエンドの起動後、`pnpm genapi` で API クライアントを再生成できます。

## 検証

```bash
dotnet build src/Platform.slnx -c Release -m:1
dotnet test src/Platform.UnitTests/Platform.UnitTests.csproj -c Release -m:1
dotnet test src/Platform.IntegrationTests/Platform.IntegrationTests.csproj -c Release -m:1

cd src/Platform.Web/ClientApp
pnpm check
pnpm exec oxlint
pnpm exec vite build
```

ライセンスと原本の attribution については、`LICENSE.txt`、`NOTICE`、`LICENSE_ADDENDUM.txt` などを参照してください。
