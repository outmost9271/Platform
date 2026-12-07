# Platform

Platform は社内向け顧客管理システムです。顧客、連絡先、独立した製品ライン、サービスチケットと対応記録、日報・週報に加え、アカウント、組織、ロール、投稿、ログ、ファイル、設定、API トークンを提供します。

[中文说明](README.zh.md) · [English](README.md)

## 技術スタック

- .NET 11、ASP.NET Core、EF Core、PostgreSQL
- React、TypeScript、Vite、Mantine
- Redis、SignalR、ローカルディスク・S3・RustFS
- xUnit、Testcontainers、Vitest、Playwright

## 開発と保守

以下のバージョン管理された文書を正本とします（現在は中国語）。環境、コマンド、業務ルールを各言語の入口に重複して記載しません。

- [開発エージェント向け規約](AGENTS.md)
- [構成とモジュール](docs/architecture.md)
- [開発・検証・API 生成](docs/development.md)
- [フロントエンド設計とコンポーネント再利用](frontend-design-style.md)
- [デプロイとデータ保持](docs/deployment.md)
- [文書の管理方法](docs/documentation.md)

Release ビルドには ImageSharp ライセンスが必要です。独立したローカルテスト環境では現在 Debug ビルドを Production 環境で実行します。詳細は上記ガイドを参照してください。

## ライセンス

[LICENSE.txt](LICENSE.txt)、[NOTICE](NOTICE)、[LICENSE_ADDENDUM.txt](LICENSE_ADDENDUM.txt)、[PROPRIETARY_COMPONENTS.md](PROPRIETARY_COMPONENTS.md) を参照してください。
