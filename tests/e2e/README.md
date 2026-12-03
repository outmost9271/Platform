# 浏览器端到端测试

从仓库根目录运行。需要与 `src/global.json` 匹配的 .NET SDK、Node.js、pnpm 和 Docker Compose。镜像发布命令与持续集成一样，面向 Linux AMD64。

```bash
(cd src/Platform.Web && dotnet publish Platform.Web.csproj -c Release -o publish/linux/amd64 --no-self-contained -m:1)
docker build --build-arg INSTALL_SATORI=false -t yiixcrm/app:e2e src/Platform.Web
docker compose -f tests/e2e/compose.yml up -d --wait --wait-timeout 120
(cd src/Platform.Web/ClientApp && pnpm install --frozen-lockfile && pnpm test:e2e:install && pnpm test:e2e)
docker compose -f tests/e2e/compose.yml down -v
```

应用只监听宿主机的 `127.0.0.1:18080`，数据库和 Redis 不映射宿主机端口。测试会写入用户与文章数据，只应对独立测试环境运行。若要覆盖测试管理员口令，启动 Compose 和运行 Playwright 前都设置 `YIIXCRM_TEST_ADMIN_PASSWORD`。测试截图保存在 `src/Platform.Web/ClientApp/test-results/`。

测试失败时，可在清理前运行 `docker compose -f tests/e2e/compose.yml logs` 查看服务日志。`down -v` 会删除该测试项目的数据卷。
