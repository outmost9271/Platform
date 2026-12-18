#!/usr/bin/env bash
# Exercise the real importer against a disposable, unpublished stack, not a branch database.
set -euo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/../.."
export PLATFORM_WORKTREE=$PWD PLATFORM_LISTEN_HOST=192.0.2.1 PLATFORM_PREVIEW_CLIENT=192.0.2.2 PLATFORM_PORT=63001
export POSTGRES_USER=platform POSTGRES_DB=platform POSTGRES_PASSWORD PLATFORM_ADMIN_PASSWORD PLATFORM_XOR_KEY
export NODE_VERSION SDK_VERSION PLATFORM_INSTANCE_NAME PLATFORM_PROJECT_NAME
NODE_VERSION=$(<.node-version); SDK_VERSION=$(jq -er .sdk.version src/global.json)
PLATFORM_INSTANCE_NAME="Platform-seed-check-$(openssl rand -hex 8)"
PLATFORM_PROJECT_NAME=${PLATFORM_INSTANCE_NAME,,}
POSTGRES_PASSWORD=$(openssl rand -hex 24); PLATFORM_XOR_KEY=$(openssl rand -hex 32)
PLATFORM_ADMIN_PASSWORD="Aa1!$(openssl rand -hex 20)"
compose=(docker compose --env-file /dev/null -p "$PLATFORM_PROJECT_NAME" -f scripts/test-deploy/compose.yml
  -f scripts/test-deploy/preview.yml -f scripts/test-deploy/seed.yml)
cleanup() {
  "${compose[@]}" down --volumes >/dev/null
  docker image rm "$PLATFORM_PROJECT_NAME-app:local" "$PLATFORM_PROJECT_NAME-seed:local" >/dev/null 2>&1 || true
}
trap cleanup EXIT
sql() { "${compose[@]}" exec -T db psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"; }
seed() { "${compose[@]}" run --rm --no-deps -T seed; }
"${compose[@]}" config --format json | jq -e 'all(.services | del(.vite)[]; .ports == null)' >/dev/null
"${compose[@]}" build app seed
"${compose[@]}" up -d --wait --no-build app

# Refuse to mix manual work with the initial data, even if only one catalog was edited.
sql 'INSERT INTO "ProductLines" ("Id", "Name", "Description") VALUES (gen_random_uuid(), $$数据归档$$, $$离线保留$$)'
if seed; then echo '未阻止向非空库导入。' >&2; exit 1; fi
[[ $(sql 'SELECT count(*) FROM "ProductLines"') == 1 ]]
sql 'DELETE FROM "ProductLines" WHERE "Name" = $$数据归档$$'

# Fail at the last SaveChanges. No identities, grants or earlier aggregates may survive.
sql 'ALTER TABLE "WeeklyReports" ADD CONSTRAINT fail_at_end CHECK (false)'
if failure=$(seed 2>&1) || [[ $failure != *fail_at_end* ]]; then echo '未触发预期的末批回滚。' >&2; exit 1; fi
sql 'ALTER TABLE "WeeklyReports" DROP CONSTRAINT fail_at_end'
[[ $(sql 'SELECT count(*) FROM "AspNetUsers"') == 1 ]]
seed
sql 'UPDATE "Customers" SET "FullName" = "FullName" || $$（已更名）$$ WHERE "Id" = (SELECT "Id" FROM "Customers" LIMIT 1)'
seed
[[ $(sql 'SELECT count(*) FROM "Customers" WHERE "FullName" LIKE $$%（已更名）$$') == 1 ]]
[[ $(sql 'SELECT (SELECT count(*) FROM "AspNetUsers"), (SELECT count(*) FROM "Customers"),
    (SELECT count(*) FROM "Channels"), (SELECT count(*) FROM "CustomerContacts"),
    (SELECT count(DISTINCT "Stage") FROM "SalesProjects"), (SELECT count(DISTINCT "Result") FROM "SalesProjects"),
    (SELECT count(*) FROM (SELECT "PrimaryDepartmentId" FROM "AspNetUsers" WHERE "PrimaryDepartmentId" IS NOT NULL
        GROUP BY 1 HAVING count(*) = 4) teams)') == '8|5|5|20|6|4|2' ]]
# Quote revisions and decisions belong between the third and fourth advances, even on a single day.
[[ $(sql 'WITH projects AS (
    SELECT "Id", "Stage" AS stage, "Content"::jsonb->$$quotes$$-> -1 AS latest, "Content"::jsonb->$$events$$ AS events
    FROM "SalesProjects"
  ), history AS (
    SELECT item->>$$type$$ AS kind, count(*) FILTER (WHERE item->>$$type$$ = $$advance$$)
        OVER (PARTITION BY "Id" ORDER BY n) AS advances
    FROM projects, jsonb_array_elements(events) WITH ORDINALITY AS e(item, n)
  )
  SELECT bool_or(stage = 4 AND latest IS NULL)
    AND count(DISTINCT latest->>$$status$$) FILTER (WHERE stage = 4 AND latest->>$$status$$ IN ($$draft$$, $$pending$$, $$rejected$$)) = 3
    AND NOT EXISTS (SELECT 1 FROM projects WHERE stage >= 5 AND (latest->>$$status$$ IS DISTINCT FROM $$approved$$
        OR coalesce(jsonb_array_length(latest->$$steps$$), 0) < 2
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(latest->$$steps$$) s WHERE s->>$$status$$ IS DISTINCT FROM $$approved$$)))
    AND NOT EXISTS (SELECT 1 FROM history WHERE kind IN ($$quote$$, $$submit$$, $$approval$$) AND advances <> 3)
  FROM projects') == t ]]
# Volume scales with the elapsed part of the year, including on the first days of January.
[[ $(sql 'WITH calendar AS (SELECT (now() AT TIME ZONE $$Asia/Shanghai$$)::date AS today)
  SELECT (SELECT count(DISTINCT "Kind") = 4 AND count(DISTINCT "UserId") = 8 FROM "MarketingPlans" WHERE "Version" > 0)
    AND (SELECT count(*) >= 8 FROM "DailyReports" WHERE "Date" = today)
    AND (SELECT count(*) >= 8 FROM "WeeklyReports")
    AND (SELECT count(*) >= 10 * extract(month FROM today) AND min("OpportunityAmount") >= 48000
        AND bool_and("ProjectStatus" IS NOT NULL AND "ProjectType" IS NOT NULL AND "ExpectedSigningDate" IS NOT NULL)
        AND max("OpportunityAmount") <= 568000 AND min(("CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date) = date_trunc($$year$$, today)::date
        AND min(jsonb_array_length("Content"::jsonb->$$followUps$$)) > 0 FROM "SalesProjects")
    AND (SELECT count(*) >= 8 * extract(month FROM today) AND count(DISTINCT left("ProblemLevel", 2)) = 4 FROM "FaultHandlingTickets")
    AND (SELECT count(DISTINCT "CustomerId") = 5 FROM "CustomerFollowUps")
    AND (SELECT count(DISTINCT "ChannelId") = 5 FROM "ChannelFollowUps")
    AND NOT EXISTS (SELECT 1 FROM "CustomerFollowUps" GROUP BY "CustomerId" HAVING count(*) < least(30, greatest(1, extract(doy FROM today) - 4)))
    AND NOT EXISTS (SELECT 1 FROM "ChannelFollowUps" GROUP BY "ChannelId" HAVING count(*) < least(25, greatest(1, extract(doy FROM today) - 12)))
  FROM calendar') == t ]]
# Check visible material, including localized strings encoded inside JSON documents.
for table in AspNetUsers Departments RoleGroups AspNetRoles Customers CustomerAliases CustomerContacts CustomerFollowUps Channels ChannelFollowUps \
    ProductLines ServiceTickets ServiceTicketFollowUps ServiceTicketLifecycleEvents SalesProjects SalesLeads \
    SalesApprovalConfigurations MarketingPlans DailyReports WeeklyReports; do
  case $table in
    SalesProjects|SalesApprovalConfigurations|MarketingPlans) text='to_jsonb(t)::text || "Content"::jsonb::text' ;;
    *) text='to_jsonb(t)::text' ;;
  esac
  [[ $(sql "SELECT count(*) FROM \"$table\" t WHERE ($text) ~* '示例|演示|测试|样例|占位|模拟数据|demo|sample' ") == 0 ]] || {
    echo "$table 包含不应展示的字样。" >&2; exit 1;
  }
done
echo '空库导入、重复导入、已有数据保护、失败回滚和业务文案检查通过。'
