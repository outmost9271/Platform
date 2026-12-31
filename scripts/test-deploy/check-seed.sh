#!/usr/bin/env bash
# Exercise the real importer against a disposable, unpublished stack, not a branch database.
set -euo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/../.."
export PLATFORM_WORKTREE=$PWD PLATFORM_LISTEN_HOST=192.0.2.1 PLATFORM_PREVIEW_CLIENT=192.0.2.2 PLATFORM_PORT=63001 PLATFORM_HTTPS_PORT=8441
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
sql 'INSERT INTO "Suppliers" ("Id", "FullName", "CreatedAt") VALUES (gen_random_uuid(), $$青杉线缆有限公司$$, now())'
if seed; then echo '未阻止向已有供应商的工作台导入。' >&2; exit 1; fi
[[ $(sql 'SELECT "FullName" FROM "Suppliers"') == '青杉线缆有限公司' ]]
sql 'DELETE FROM "Suppliers" WHERE "FullName" = $$青杉线缆有限公司$$'

# Fail at the last SaveChanges. No identities, grants or earlier aggregates may survive.
sql 'ALTER TABLE "MarketingPlans" ADD CONSTRAINT fail_at_end CHECK (false)'
if failure=$(seed 2>&1) || [[ $failure != *fail_at_end* ]]; then echo '未触发预期的末批回滚。' >&2; exit 1; fi
sql 'ALTER TABLE "MarketingPlans" DROP CONSTRAINT fail_at_end'
[[ $(sql 'SELECT (SELECT count(*) FROM "AspNetUsers"), (SELECT count(*) FROM "DailyReports"),
    (SELECT count(*) FROM "Suppliers"), (SELECT count(*) FROM "SupplierContacts")') == '1|0|0|0' ]]
seed
# Compare the ordered snapshot with all and only the author's business-day entries, never ticket work.
[[ $(sql 'WITH calendar AS (SELECT (now() AT TIME ZONE $$Asia/Shanghai$$)::date AS today), sources AS (
    SELECT "AuthorId" AS author, "Date" AS day, "Id" AS id, "CreatedAt" AS recorded, "FollowUpType" AS kind
    FROM "CustomerFollowUps"
    UNION ALL
    SELECT (f->>$$userId$$)::uuid, (f->>$$date$$)::date, (f->>$$id$$)::uuid, (f->>$$createdAt$$)::timestamptz, $$project$$
    FROM "SalesProjects" p, jsonb_array_elements(p."Content"::jsonb->$$followUps$$) f
  ), reports AS (
    SELECT r.*, u."RealName", u."Role", today, r."FollowUps"::jsonb AS items
    FROM "DailyReports" r LEFT JOIN "AspNetUsers" u ON u."Id" = r."UserId" CROSS JOIN calendar
  )
  SELECT count(*) FILTER (WHERE "Date" = today AND "Role" = 1) = 2
    AND count(*) FILTER (WHERE "Date" = today AND "Role" = 3) = 0
    AND count(*) FILTER (WHERE "Date" < today) = CASE WHEN extract(doy FROM today) = 1 THEN 0 ELSE 2 END
    AND bool_and(("UserName" = "RealName" AND "Version" = 1 AND "Date" <= today
        AND "SubmittedAt" = "UpdatedAt" AND ("SubmittedAt" AT TIME ZONE $$Asia/Shanghai$$)::date = "Date"
        AND length(btrim("Review")) > 0 AND length(btrim("Tomorrow")) > 0 AND jsonb_array_length(items) > 0
        AND ARRAY(SELECT jsonb_build_array(item->>$$id$$, item->>$$type$$) FROM jsonb_array_elements(items) item)
            = ARRAY(SELECT jsonb_build_array(id, kind) FROM sources WHERE author = "UserId" AND day = "Date"
                ORDER BY recorded DESC, id DESC)) IS TRUE)
    AND (SELECT count(DISTINCT item->>$$type$$) = 3 FROM reports, jsonb_array_elements(items) item)
  FROM reports GROUP BY today') == t ]]
# Samples are planned in-period, never reviewed on behalf of their owner.
[[ $(sql 'SELECT bool_and(("CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date = "Start"
    AND "Start" <= (now() AT TIME ZONE $$Asia/Shanghai$$)::date
    AND "ReviewedAt" IS NULL AND "ReviewJson" IS NULL AND "Revisions"::jsonb = $$[]$$::jsonb)
    FROM "MarketingPlans"') == t ]]
# Validate recorded discounts separately; allocate sales by rounded purchase amounts only.
[[ $(sql 'WITH quotes AS (
    SELECT p."Name" AS project, q, q->$$pricing$$ AS pricing, jsonb_array_length(q->$$partners$$) AS partners
    FROM "SalesProjects" p, jsonb_array_elements(p."Content"::jsonb->$$quotes$$) AS q
  ), prices AS (
    SELECT *, pricing->>$$mode$$ AS mode, (pricing->>$$gateway$$)::numeric AS gateway,
        (pricing->>$$cloud$$)::numeric AS cloud, (pricing->>$$service$$)::numeric AS service,
        (pricing->>$$total$$)::numeric AS target,
        (pricing->$$rates$$->>$$gateway$$)::numeric AS gateway_rate,
        (pricing->$$rates$$->>$$cloud$$)::numeric AS cloud_rate,
        (pricing->$$rates$$->>$$service$$)::numeric AS service_rate FROM quotes
  ) SELECT bool_and((NOT (q ? $$discountRate$$) AND partners BETWEEN 0 AND 4 AND items BETWEEN 1 AND 100
        AND q->$$winningTier$$ = to_jsonb(partners)
        AND q->$$companyRoles$$ = CASE WHEN partners = 0 THEN $$[]$$::jsonb ELSE $$["售前支持"]$$::jsonb END
        AND (SELECT coalesce(jsonb_agg(item - $$channelId$$ ORDER BY n), $$[]$$::jsonb)
             FROM jsonb_array_elements(q->$$partners$$) WITH ORDINALITY AS t(item, n)
             JOIN "Channels" c ON item->$$channelId$$ = to_jsonb(c."Id") AND item->>$$name$$ = c."FullName"
             HAVING count(*) = partners) = CASE
            WHEN project LIKE $$%互联网出口防火墙更新$$ AND q->>$$code$$ = $$BJ0002$$ THEN
                $$[{"name":"湖南桥桐系统集成有限公司","amount":270000,"roles":["商务推进"]},{"name":"杭州森序数据技术有限公司","amount":279000,"roles":["实施交付"]}]$$::jsonb
            WHEN project LIKE $$%办公区高密无线扩容$$ AND q->>$$code$$ = $$BJ0001$$ THEN
                $$[{"name":"湖南桥桐系统集成有限公司","amount":114000,"roles":["过单垫资"]},{"name":"南京格嵩图文科技有限公司","amount":123000,"roles":["实施交付","售后维保"]}]$$::jsonb
            WHEN project LIKE $$%分支广域网改造$$ AND q->>$$code$$ = $$BJ0001$$ THEN
                $$[{"name":"杭州森序数据技术有限公司","amount":196000,"roles":["实施交付"]}]$$::jsonb
            ELSE $$[]$$::jsonb END
        AND pricing = jsonb_build_object($$mode$$, mode, $$gateway$$, round(gateway, 2), $$cloud$$, round(cloud, 2),
            $$service$$, round(service, 2), $$total$$, round(target, 2), $$rates$$, jsonb_build_object(
                $$gateway$$, round(gateway_rate, 3), $$cloud$$, round(cloud_rate, 3), $$service$$, round(service_rate, 3)))
        AND gateway_rate BETWEEN 0.001 AND 1 AND cloud_rate BETWEEN 0.001 AND 1 AND service_rate BETWEEN 0.001 AND 1
        AND CASE mode
            WHEN $$discount$$ THEN target = 0 AND gateway = 0 AND cloud = 0 AND service = 0
            WHEN $$categoryTotal$$ THEN target = 0 AND gateway = gateway_sales AND cloud = cloud_sales AND service = service_sales
            WHEN $$total$$ THEN target = sales AND gateway = 0 AND cloud = 0 AND service = 0
            ELSE false END
        AND valid AND groups = group_specs AND sales > 0 AND sales <= 1000000000000 AND cost <= 1000000000000
        AND sales = (q->>$$total$$)::numeric AND cost = (q->>$$costTotal$$)::numeric) IS TRUE)
    AND count(*) FILTER (WHERE partners > 0) = 3
    AND count(DISTINCT mode) = 3
    AND bool_or(q->>$$code$$ = $$BJ0001$$ AND q->>$$status$$ = $$draft$$ AND mode = $$discount$$
        AND gateway_rate <> cloud_rate AND cloud_rate <> service_rate AND gateway_rate <> service_rate
        AND partners >= 2 AND categories = 3 AND groups = 3 AND items > groups)
    AND min(min_rate) = 0.001 AND max(max_rate) = 1
    AND bool_or(mode = $$total$$ AND categories > 1 AND min_rate <> max_rate)
    AND bool_or(mode = $$total$$ AND sales <> rounded_sales)
    FROM prices CROSS JOIN LATERAL (
        WITH materials AS (
            SELECT l, n, l->>$$category$$ AS category, (l->>$$quantity$$)::numeric AS qty,
                (l->>$$costPrice$$)::numeric AS purchase,
                (l->>$$unitPrice$$)::numeric AS price, (l->>$$amount$$)::numeric AS amount
            FROM jsonb_array_elements(q->$$lines$$) WITH ORDINALITY AS t(l, n)
        ), weights AS (
            SELECT *, round(qty * purchase, 2) * 100 AS weight, (pricing->$$rates$$->>category)::numeric AS rate,
                CASE WHEN mode = $$total$$ THEN target ELSE (pricing->>category)::numeric END AS value,
                CASE WHEN mode <> $$total$$ THEN category END AS pool FROM materials
        ), shares AS (
            SELECT *, div(value * 100 * weight, denominator) AS base,
                row_number() OVER (PARTITION BY pool ORDER BY mod(value * 100 * weight, denominator) DESC, n) AS priority
            FROM (SELECT *, nullif(sum(weight) OVER (PARTITION BY pool), 0) AS denominator FROM weights) w
        ), allocated AS (
            SELECT *, value * 100 - sum(base) OVER (PARTITION BY pool) AS extra FROM shares
        )
        SELECT count(*) AS items, count(DISTINCT category) AS categories, count(DISTINCT l->>$$groupKey$$) AS groups,
            count(DISTINCT (l->>$$groupKey$$, l->>$$product$$, category)) AS group_specs,
            min(rate) FILTER (WHERE purchase > 0) AS min_rate, max(rate) FILTER (WHERE purchase > 0) AS max_rate,
            bool_and((category IN ($$gateway$$, $$cloud$$, $$service$$) AND qty > 0 AND qty <= 1000000 AND qty = round(qty, 3)
                AND purchase BETWEEN 0 AND 100000000 AND purchase = round(purchase, 2)
                AND NOT (l ? $$listPrice$$)
                AND price BETWEEN 0 AND 100000000 AND price = round(price, 2) AND amount >= 0 AND length(l->>$$product$$) > 0
                AND l ?& ARRAY[$$groupKey$$, $$name$$, $$specification$$, $$unit$$, $$taxRate$$, $$remark$$]
                AND jsonb_typeof(l->$$costPrice$$) = $$number$$
                AND jsonb_typeof(l->$$amount$$) = $$number$$ AND jsonb_typeof(l->$$unitPrice$$) = $$number$$
                AND CASE WHEN mode = $$discount$$ THEN amount = round(qty * price, 2)
                    ELSE price = round(amount / qty, 2) AND amount * 100 = CASE WHEN weight = 0 THEN 0
                        ELSE base + CASE WHEN priority <= extra THEN 1 ELSE 0 END END END) IS TRUE) AS valid,
            coalesce(sum(amount) FILTER (WHERE category = $$gateway$$), 0) AS gateway_sales,
            coalesce(sum(amount) FILTER (WHERE category = $$cloud$$), 0) AS cloud_sales,
            coalesce(sum(amount) FILTER (WHERE category = $$service$$), 0) AS service_sales,
            sum(amount) AS sales, sum(round(qty * price, 2)) AS rounded_sales, sum(round(qty * purchase, 2)) AS cost
        FROM allocated
    ) totals') == t ]]
# Check each independent quote and its submission snapshot before the deliberate customer rename.
[[ $(sql 'WITH quotes AS (
    SELECT p."Name" AS project, p."OwnerId" AS seller, u."RealName" AS submitter, c."FullName" AS customer,
        q, n, q->>$$status$$ AS status, q->$$steps$$ AS steps, (q->>$$submittedAt$$)::timestamptz AS submitted,
        (q->>$$withdrawnAt$$)::timestamptz AS withdrawn, r.route
    FROM "SalesProjects" p JOIN "Customers" c ON c."Id" = p."CustomerId"
        JOIN "AspNetUsers" u ON u."Id" = p."OwnerId"
        CROSS JOIN LATERAL jsonb_array_elements(p."Content"::jsonb->$$quotes$$) WITH ORDINALITY AS t(q, n)
        LEFT JOIN LATERAL jsonb_array_elements((SELECT "Content"::jsonb->$$routes$$ FROM "SalesApprovalConfigurations")) AS r(route)
            ON route->>$$id$$ = q->>$$approvalRouteId$$
  ), nodes AS (
    SELECT s, s->>$$status$$ AS state, (s->>$$decidedAt$$)::timestamptz AS decided,
        submitted, withdrawn, u."RealName" AS reviewer, seller, route->$$steps$$->(pos::int - 1) AS expected
    FROM quotes CROSS JOIN LATERAL jsonb_array_elements(steps) WITH ORDINALITY AS t(s, pos)
        LEFT JOIN "AspNetUsers" u ON u."Id" = (s->>$$userId$$)::uuid
  )
  SELECT count(*) = count(DISTINCT (q->>$$id$$)::uuid)
    AND bool_and((q->>$$code$$ = $$BJ$$ || lpad(n::text, 4, $$0$$) AND (q->>$$total$$)::numeric > 0
        AND CASE WHEN status = $$draft$$ THEN submitted IS NULL AND q->>$$submittedBy$$ IS NULL
            AND q->>$$submittedByName$$ = $$$$ AND q->>$$projectName$$ = $$$$ AND q->>$$customerName$$ = $$$$
            AND q->>$$approvalRouteId$$ IS NULL AND q->>$$approvalRouteName$$ IS NULL AND steps = $$[]$$::jsonb
        ELSE submitted IS NOT NULL AND (q->>$$submittedBy$$)::uuid = seller AND q->>$$submittedByName$$ = submitter
            AND q->>$$projectName$$ = project AND q->>$$customerName$$ = customer AND q->>$$approvalRouteName$$ = route->>$$name$$
            AND jsonb_array_length(steps) = 2 AND (status, steps->0->>$$status$$, steps->1->>$$status$$) IN (
                ($$pending$$, $$pending$$, $$waiting$$), ($$pending$$, $$approved$$, $$pending$$),
                ($$rejected$$, $$rejected$$, $$skipped$$), ($$rejected$$, $$approved$$, $$rejected$$),
                ($$withdrawn$$, $$approved$$, $$skipped$$), ($$withdrawn$$, $$approved$$, $$approved$$),
                ($$approved$$, $$approved$$, $$approved$$)) END
        AND CASE WHEN status = $$withdrawn$$ THEN withdrawn >= submitted AND (q->>$$withdrawnBy$$)::uuid = seller
            AND q->>$$withdrawnByName$$ = submitter
        ELSE withdrawn IS NULL AND q->>$$withdrawnBy$$ IS NULL AND q->>$$withdrawnByName$$ = $$$$ END) IS TRUE)
    -- Require all seven combinations above, including both withdrawal points.
    AND count(DISTINCT (status, steps->1->>$$status$$)) FILTER (WHERE status <> $$draft$$) = 7
    AND (SELECT bool_and((s->>$$userId$$ = expected->>$$userId$$ AND s->>$$label$$ = expected->>$$label$$
        AND (s->>$$userId$$)::uuid <> seller AND s->>$$userName$$ = reviewer
        AND CASE WHEN state IN ($$approved$$, $$rejected$$) THEN decided >= submitted AND (withdrawn IS NULL OR decided <= withdrawn)
            AND length(s->>$$opinion$$) > 0 ELSE decided IS NULL AND s->>$$opinion$$ = $$$$ END) IS TRUE) FROM nodes)
  FROM quotes') == t ]]
# Compare snapshots before the deliberate customer rename. Weekly performance uses the month containing Monday.
[[ $(sql 'WITH plans AS (
    SELECT "Id", "UserId", "Version", "Kind" AS period_kind, "Start" AS first_day,
        CASE "Kind" WHEN $$week$$ THEN "Start" + 6
            WHEN $$month$$ THEN ("Start" + interval $$1 month$$)::date - 1
            WHEN $$quarter$$ THEN ("Start" + interval $$3 months$$)::date - 1
            WHEN $$year$$ THEN ("Start" + interval $$1 year$$)::date - 1 END AS last_day,
        "OpportunityCount" AS n, "OpportunityAmount" AS amount, "PerformanceGoal" AS goal,
        "GrossProfitGoal" AS profit_goal, "Content"::jsonb AS targets
    FROM "MarketingPlans"
  ), items AS (
    SELECT p."Id" AS plan, p.period_kind, p.first_day, p.last_day, kind, item, ordinal
    FROM plans p, jsonb_each(p.targets) AS section(kind, entries),
        jsonb_array_elements(entries) WITH ORDINALITY AS detail(item, ordinal)
  ), projects AS (
    SELECT i.*, p."Id" AS project_id, p."Stage" AS stage, (item->>$$targetStage$$)::int AS target,
        CASE WHEN p."ProjectType" IN ($$under100k$$, $$renewal$$) THEN ARRAY[1, 4, 6] ELSE ARRAY[1, 2, 3, 4, 5, 6] END AS path,
        EXISTS (SELECT 1 FROM jsonb_array_elements(p."Content"::jsonb->$$followUps$$) f
            WHERE (f->>$$date$$)::date BETWEEN first_day AND last_day) AS followed
    FROM items i LEFT JOIN "SalesProjects" p ON p."Id" = (item->>$$id$$)::uuid
        AND (p."CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date <= last_day
    WHERE kind = $$projects$$
  ), breakthroughs AS (
    SELECT period_kind, jsonb_array_length(item->$$contacts$$) AS members, checked.*
    FROM items i CROSS JOIN LATERAL (
        SELECT count(DISTINCT c."Id") AS valid, bool_and(EXISTS (
            SELECT 1 FROM "CustomerFollowUps" f WHERE f."CustomerId" = c."CustomerId"
                AND f."FollowUpType" = $$keyContactBreakthrough$$ AND f."BreakthroughAchieved" IS TRUE
                AND f."Date" BETWEEN first_day AND last_day AND c."Id" = ANY(f."ContactIds")
        )) AS covered
        FROM jsonb_array_elements(item->$$contacts$$) person
            JOIN "CustomerContacts" c ON c."Id" = (person->>$$id$$)::uuid AND c."CustomerId" = (item->>$$customerId$$)::uuid
        WHERE c."IsEmployed" AND (c."CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date <= last_day
            AND person = jsonb_build_object($$id$$, c."Id", $$name$$, c."Name")
    ) checked WHERE kind = $$breakthroughs$$
  )
  SELECT bool_and((p."Version" > 0 AND p.goal > 0 AND p.goal <= 9999999999.99 AND p.goal = round(p.goal, 2)
        AND p.profit_goal BETWEEN round(p.goal * 0.12) AND round(p.goal * 0.19)
        AND p.profit_goal BETWEEN 1 AND 9999999999 AND p.profit_goal = trunc(p.profit_goal)
        AND p.targets - ARRAY[$$opportunityItems$$, $$projects$$, $$breakthroughs$$] = $${}$$::jsonb
        AND (p.period_kind = $$year$$ OR parent."Id" IS NOT NULL)
        AND CASE WHEN p.period_kind = $$week$$ THEN
            p.n BETWEEN 1 AND 100 AND p.n = jsonb_array_length(p.targets->$$opportunityItems$$)
            AND p.amount BETWEEN 0 AND 9999999999.99
            AND p.amount = (SELECT sum((item->>$$amount$$)::numeric) FROM items
                WHERE plan = p."Id" AND kind = $$opportunityItems$$)
            AND p.goal = round(parent.goal * 7 / extract(day FROM parent.last_day), 2)
        -- These samples use larger opportunity amounts to expose swapped or copied goals.
        ELSE p.n = 0 AND p.targets->$$opportunityItems$$ = $$[]$$::jsonb
            AND p.amount > p.goal AND p.amount <= 9999999999.99 AND p.amount = round(p.amount, 2) END
        -- Only the prior-year parents of the first week predate all customers and projects.
        AND CASE WHEN p.last_day < date_trunc($$year$$, now() AT TIME ZONE $$Asia/Shanghai$$)::date THEN
            p.targets->$$projects$$ = $$[]$$::jsonb AND p.targets->$$breakthroughs$$ = $$[]$$::jsonb
        ELSE jsonb_array_length(p.targets->$$projects$$) BETWEEN 1 AND 100
            AND jsonb_array_length(p.targets->$$breakthroughs$$) BETWEEN 1 AND 100 END) IS TRUE)
    AND (SELECT bool_and((length(item->>$$description$$) BETWEEN 1 AND 1000 AND item->>$$description$$ = btrim(item->>$$description$$)
        AND (kind <> $$opportunityItems$$ OR (length(item->>$$name$$) BETWEEN 1 AND 200 AND item->>$$name$$ = btrim(item->>$$name$$)
            AND item->$$amount$$ = to_jsonb(ordinal * 50000.01)))
        AND (kind = $$projects$$ OR ((c."CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date <= last_day
            AND item - $$description$$ - (CASE kind WHEN $$opportunityItems$$ THEN ARRAY[$$name$$, $$amount$$] ELSE ARRAY[$$contacts$$] END)
                = jsonb_build_object($$customerId$$, c."Id", $$customerName$$, c."FullName")))) IS TRUE)
        FROM items LEFT JOIN "Customers" c ON c."Id" = (item->>$$customerId$$)::uuid)
    AND (SELECT count(*) = count(DISTINCT (plan, project_id))
        AND count(DISTINCT period_kind) FILTER (WHERE followed AND target = stage) = 4
        AND count(DISTINCT period_kind) FILTER (WHERE stage < 6 AND target = 6) = 4
        AND count(DISTINCT period_kind) FILTER (WHERE stage = 6 AND target = 7) = 4
        AND bool_and((stage = ANY(path) AND target >= stage AND (target = 7 OR target = ANY(path))
            AND item - $$description$$ = jsonb_build_object($$id$$, project_id, $$currentStage$$, stage,
                $$targetStage$$, target, $$stagePath$$, path)) IS TRUE) FROM projects)
    AND (SELECT bool_and((members BETWEEN 1 AND 100 AND members = valid) IS TRUE)
        AND count(DISTINCT period_kind) FILTER (WHERE members = 1) = 4
        AND count(DISTINCT period_kind) FILTER (WHERE members > 1 AND covered) = 4 FROM breakthroughs)
  FROM plans p LEFT JOIN plans parent ON parent."UserId" = p."UserId"
    AND parent.period_kind = CASE p.period_kind WHEN $$week$$ THEN $$month$$ WHEN $$month$$ THEN $$quarter$$
        WHEN $$quarter$$ THEN $$year$$ END
    AND parent.first_day = date_trunc(parent.period_kind, p.first_day)::date') == t ]]
sql 'UPDATE "Customers" SET "FullName" = "FullName" || $$（已更名）$$ WHERE "Id" = (SELECT "Id" FROM "Customers" LIMIT 1)'
seed
[[ $(sql 'SELECT count(*) FROM "Customers" WHERE "FullName" LIKE $$%（已更名）$$') == 1 ]]
[[ $(sql 'SELECT count(*) FROM "AspNetUsers" WHERE "ProjectStageLayout" IS NOT NULL') == 0 ]]
[[ $(sql 'SELECT (SELECT count(*) FROM "AspNetUsers"), (SELECT count(*) FROM "Customers"),
    (SELECT count(*) FROM "Channels"), (SELECT count(*) FROM "CustomerContacts"),
    (SELECT count(DISTINCT "Stage") FROM "SalesProjects"), (SELECT count(DISTINCT "Result") FROM "SalesProjects"),
    (SELECT count(*) FROM (SELECT "PrimaryDepartmentId" FROM "AspNetUsers" WHERE "PrimaryDepartmentId" IS NOT NULL
        GROUP BY 1 HAVING count(*) = 4) teams)') == '8|5|5|20|7|4|2' ]]
# A reviewer sees only the latest publication, never the result fields in a working copy.
[[ $(sql 'SELECT count(*) = 6 AND count(DISTINCT "GroupId") = 2
    AND count(*) FILTER (WHERE NOT "PlanSubmitted") = 1 AND count(*) FILTER (WHERE "ResultSubmitted") = 3
    AND bool_and(cardinality("MemberIds") = 3 AND CASE
        WHEN NOT "PlanSubmitted" THEN "PublishedContent" IS NULL
        WHEN "ResultSubmitted" THEN "PublishedContent" = "Content"
        ELSE "PublishedContent" IS NOT NULL AND "PublishedContent" <> "Content"
            AND NOT EXISTS (SELECT FROM jsonb_array_elements("PublishedContent"::jsonb) m, jsonb_array_elements(m->$$rows$$) r
                WHERE r->>$$completion$$ <> $$$$ OR r->>$$selfScore$$ IS NOT NULL OR r->>$$leaderScore$$ IS NOT NULL) END)
    FROM "PerformanceCycles"') == t ]]
[[ $(sql 'SELECT bool_and("PlanFinal" = "ResultSubmitted" AND ("StageVersion" > 1) = "PlanSubmitted"
    AND NOT (m ? $$published$$) AND jsonb_array_length(m->$$rows$$) = 4
    AND CASE WHEN "PlanSubmitted" THEN r->>$$completion$$ <> $$$$ AND r->>$$selfScore$$ IS NOT NULL
        AND r->>$$selfScore$$ = r->>$$leaderScore$$
      ELSE r->>$$completion$$ = $$$$ AND r->>$$selfScore$$ IS NULL AND r->>$$leaderScore$$ IS NULL END)
    FROM "PerformanceCycles", jsonb_array_elements("Content"::jsonb) m, jsonb_array_elements(m->$$rows$$) r') == t ]]
# Suppliers have their own contacts and only the delivery team receives the supplier grant.
[[ $(sql 'SELECT count(*) = 5 AND count("SupplyScope") = 4 AND count("Address") = 4 AND count("Notes") = 4
    AND bool_and((SELECT count(*) = 2 AND bool_and(c."CreatedAt" >= s."CreatedAt" AND cardinality(c."Phones") > 0)
        FROM "SupplierContacts" c WHERE c."SupplierId" = s."Id"))
    AND (SELECT count(*) = 1 AND bool_and(d."Name" = $$渠道交付组$$)
        FROM "AspNetRoleClaims" r JOIN "DepartmentRoleGrants" g ON g."RoleId" = r."RoleId"
        JOIN "Departments" d ON d."Id" = g."DepartmentId"
        WHERE r."ClaimType" = $$platform.permission$$ AND r."ClaimValue" = $$suppliers.access$$)
    FROM "Suppliers" s') == t ]]
# Each ordered target must belong to the customer and carry the matching snapshot.
# A channel may have several contacts. Each pair must match a distinct contact owned by that channel.
[[ $(sql 'WITH follow_ups AS (
    SELECT *, cardinality("ContactIds") AS contacts, cardinality("ChannelIds") AS pairs,
        (SELECT count(DISTINCT id) FROM unnest("ChannelIds") AS id) AS channels FROM "CustomerFollowUps"
  )
  SELECT (SELECT count(*) = 15 AND count(DISTINCT "ChannelId") = 5 FROM "ChannelContacts")
    AND (SELECT count(*) = 10 AND count(DISTINCT "CustomerId") = 5 FROM "CustomerChannels")
    AND (SELECT count(*) = 5 AND bool_and(links = 2) FROM (
        SELECT "ChannelId", count(DISTINCT "CustomerId") AS links FROM "CustomerChannels" GROUP BY "ChannelId"
    ) shared_channels)
    AND count(DISTINCT (contacts > 0, channels > 0)) FILTER (WHERE "FollowUpType" = $$opportunitySource$$) = 3
    AND bool_or("FollowUpType" = $$opportunitySource$$ AND contacts > 1)
    AND bool_or("FollowUpType" = $$keyContactBreakthrough$$ AND contacts > 1)
    AND count(DISTINCT "BreakthroughAchieved") FILTER (WHERE "FollowUpType" = $$keyContactBreakthrough$$) = 2
    AND bool_or(pairs = 1) AND bool_or(channels > 1 AND pairs > channels)
    AND bool_and((contacts + channels > 0
        AND (("FollowUpType" = $$opportunitySource$$ AND "BreakthroughAchieved" IS NULL)
            OR ("FollowUpType" = $$keyContactBreakthrough$$ AND channels = 0 AND "BreakthroughAchieved" IS NOT NULL))
        AND contacts = cardinality("ContactNames") AND pairs = cardinality("ChannelNames")
        AND pairs = cardinality("ChannelContactIds") AND pairs = cardinality("ChannelContactNames")
        AND contacts = (SELECT count(DISTINCT c."Id") FROM unnest(f."ContactIds", f."ContactNames") s(id, name)
            JOIN "CustomerContacts" c ON c."Id" = s.id AND c."Name" = s.name
            WHERE c."CustomerId" = f."CustomerId" AND c."CreatedAt" <= f."CreatedAt")
        AND pairs = (SELECT count(DISTINCT p."Id")
            FROM unnest(f."ChannelIds", f."ChannelNames", f."ChannelContactIds", f."ChannelContactNames") s(id, name, contact_id, contact_name)
            JOIN "CustomerChannels" l ON l."ChannelId" = s.id
            JOIN "Channels" c ON c."Id" = s.id AND c."FullName" = s.name
            JOIN "ChannelContacts" p ON p."ChannelId" = s.id AND p."Id" = s.contact_id AND p."Name" = s.contact_name
            WHERE l."CustomerId" = f."CustomerId" AND p."CreatedAt" <= f."CreatedAt")) IS TRUE)
  FROM follow_ups f') == t ]]
# Unknown is explicit and has no contact rows. Keep all six real-contact combinations balanced.
[[ $(sql 'WITH links AS (
    SELECT "ContactsUnknown" AS unknown_contacts, cardinality("ContactIds") AS contacts, cardinality("ContactNames") AS contact_names,
        cardinality("ChannelIds") AS channels, cardinality("ChannelNames") AS channel_names,
        (SELECT count(DISTINCT c."Id") FROM unnest(p."ContactIds", p."ContactNames") t(id, name)
            JOIN "CustomerContacts" c ON c."Id" = t.id AND c."Name" = t.name
            WHERE c."CustomerId" = p."CustomerId" AND c."CreatedAt" <= p."CreatedAt") AS valid_contacts,
        (SELECT count(DISTINCT c."Id") FROM unnest(p."ChannelIds", p."ChannelNames") t(id, name)
            JOIN "CustomerChannels" l ON l."ChannelId" = t.id
            JOIN "Channels" c ON c."Id" = l."ChannelId" AND c."FullName" = t.name
            WHERE l."CustomerId" = p."CustomerId" AND c."CreatedAt" <= p."CreatedAt") AS valid_channels
    FROM "SalesProjects" p
  ), combinations AS (
    SELECT contacts, channels, count(*) AS n,
        bool_and((unknown_contacts = (contacts = 0) AND contacts IN (0, 1, 2)
            AND contacts = contact_names AND contacts = valid_contacts
            AND channels IN (0, 1, 2) AND channels = channel_names AND channels = valid_channels) IS TRUE) AS valid
    FROM links GROUP BY contacts, channels
  )
  SELECT count(*) FILTER (WHERE contacts > 0) = 6 AND sum(n) FILTER (WHERE contacts = 0) = 1
    AND max(n) FILTER (WHERE contacts > 0) - min(n) FILTER (WHERE contacts > 0) <= 1
    AND bool_and(valid) FROM combinations') == t ]]
# Visits select in project order, then in directory order within each channel. Check the stored snapshots, not just counts.
[[ $(sql 'WITH visits AS (
    SELECT p."ContactIds", p."ChannelIds", (f->>$$createdAt$$)::timestamptz AS recorded,
        f->$$contacts$$ AS contacts, f->$$channels$$ AS channels
    FROM "SalesProjects" p, jsonb_array_elements(p."Content"::jsonb->$$followUps$$) f
  ), members AS (
    SELECT "ChannelId", "CreatedAt", jsonb_build_object($$id$$, "Id", $$name$$, "Name") AS snapshot,
        row_number() OVER (PARTITION BY "ChannelId" ORDER BY "CreatedAt", "Id") AS pos
    FROM "ChannelContacts" WHERE "IsEmployed"
  ), checked AS (
    SELECT jsonb_array_length(v.contacts) AS contacts, jsonb_array_length(v.channels) AS channels,
        (SELECT count(*) FROM jsonb_array_elements(v.contacts) WITH ORDINALITY AS t(person, n)
            JOIN "CustomerContacts" c ON c."Id" = v."ContactIds"[n::int]
            WHERE c."IsEmployed" AND c."CreatedAt" <= v.recorded
                AND person = jsonb_build_object($$id$$, c."Id", $$name$$, c."Name")) AS valid_contacts,
        teams.valid_channels, teams.min_size
    FROM visits v CROSS JOIN LATERAL (
        SELECT count(*) AS valid_channels, min(jsonb_array_length(ch->$$contacts$$)) AS min_size
        FROM jsonb_array_elements(v.channels) WITH ORDINALITY AS t(ch, n)
            JOIN "Channels" c ON c."Id" = v."ChannelIds"[n::int]
        WHERE ch - $$contacts$$ = jsonb_build_object($$id$$, c."Id", $$fullName$$, c."FullName")
            AND jsonb_array_length(ch->$$contacts$$) > 0
            AND ch->$$contacts$$ = (SELECT jsonb_agg(m.snapshot ORDER BY m.pos) FROM members m
                WHERE m."ChannelId" = c."Id" AND m."CreatedAt" <= v.recorded AND m.pos <= jsonb_array_length(ch->$$contacts$$))
    ) teams
  )
  SELECT bool_and((contacts + channels > 0 AND contacts = valid_contacts AND channels = valid_channels) IS TRUE)
    AND bool_or(contacts > 1 AND channels = 0)
    AND bool_or(contacts = 0 AND channels > 0 AND min_size = 1)
    AND bool_or(contacts > 1 AND channels > 1 AND min_size > 1)
  FROM checked') == t ]]
# Both editable and completed analyses must be represented, independently of the project version.
[[ $(sql 'SELECT count(*) = (SELECT count(*) - 1 FROM "SalesProjects")
    AND count(DISTINCT (p."Stage" = 7)) = 2 AND bool_and(a."Version" > 0)
    AND bool_and(EXISTS (SELECT 1 FROM jsonb_object_keys(a."Content"::jsonb->$$items$$)))
    FROM "SalesProjectAnalyses" a JOIN "SalesProjects" p ON p."Id" = a."ProjectId"') == t ]]
# Only explicit saves produce archives. Check that summaries and stage snapshots describe the saved versions.
[[ $(sql 'WITH archives AS (
    SELECT a.*, a."Content"::jsonb->$$items$$ AS items, p."Name" AS project_name, p."Stage" AS current_stage,
        c."Version" AS current_version, c."Content" AS current_content
    FROM "SalesProjectAnalysisArchives" a JOIN "SalesProjects" p ON p."Id" = a."ProjectId"
        LEFT JOIN "SalesProjectAnalyses" c ON c."ProjectId" = a."ProjectId"
  )
  SELECT bool_and(("Name" = project_name AND "Version" <= current_version
        AND CASE WHEN "Version" = current_version THEN "Content" = current_content
            ELSE "Stage" = 1 AND "Content" <> current_content END
        AND "UserName" = "Content"::jsonb->>$$updatedByName$$
        AND abs(extract(epoch FROM ("Time" - ("Content"::jsonb->>$$updatedAt$$)::timestamptz))) < 0.001
        AND ARRAY(SELECT key FROM jsonb_each(items) WHERE (value->>$$achieved$$)::boolean ORDER BY key)
            = ARRAY(SELECT goal FROM unnest("Goals") goal ORDER BY goal)) IS TRUE)
    AND bool_or("Version" < current_version) AND count(DISTINCT (current_stage = 7)) = 2
    AND EXISTS (SELECT 1 FROM "SalesProjectAnalyses" c WHERE NOT EXISTS (
        SELECT 1 FROM archives a WHERE a."ProjectId" = c."ProjectId"))
  FROM archives') == t ]]
# The saved stages and audit trail must follow the chosen route, even when all events share a timestamp.
[[ $(sql 'WITH projects AS (
    SELECT "Id", "Name" AS name, "Stage" AS stage, "Result" AS result, "CompletedDate" AS completed,
        "ProjectType" AS project_type, "OpportunityAmount" AS amount, "EstimatedGrossProfit" AS estimate, "OwnerId" AS owner_id,
        ("CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date AS created,
        ("Content"::jsonb->>$$completedBy$$)::uuid AS completed_by, "Content"::jsonb->$$stages$$ AS stages,
        ("Content"::jsonb->>$$earlyClosingFrom$$)::int AS early_from,
        CASE WHEN "ProjectType" IN ($$under100k$$, $$renewal$$) THEN ARRAY[1, 4, 6] ELSE ARRAY[1, 2, 3, 4, 5, 6] END AS path,
        ARRAY(SELECT k::int FROM jsonb_object_keys("Content"::jsonb->$$stages$$) k ORDER BY 1) AS saved,
        ("Content"::jsonb->>$$nextQuoteNumber$$)::int AS next_number, "Content"::jsonb->$$events$$ AS events, offers.*
    FROM "SalesProjects" CROSS JOIN LATERAL (
        SELECT count(*) AS quote_count, count(*) FILTER (WHERE q->>$$status$$ IN ($$pending$$, $$approved$$)) AS active,
            count(*) FILTER (WHERE q->>$$status$$ = $$draft$$) AS drafts,
            bool_or(q->>$$status$$ = $$rejected$$) AS rejected, bool_or(q->>$$status$$ = $$pending$$) AS pending,
            max((q->>$$total$$)::numeric) FILTER (WHERE q->>$$status$$ = $$approved$$) AS approved_total,
            max((q->>$$total$$)::numeric) FILTER (WHERE q->>$$status$$ = $$draft$$) AS draft_total,
            max(n) FILTER (WHERE q->>$$status$$ = $$draft$$) > max(n) FILTER (WHERE q->>$$status$$ = $$approved$$) AS later_draft
        FROM jsonb_array_elements("Content"::jsonb->$$quotes$$) WITH ORDINALITY AS t(q, n)
    ) offers
  ), closing AS (
    SELECT *, stages->$$6$$->$$fields$$ AS fields, stages->$$6$$->$$completedTasks$$ AS tasks
    FROM projects WHERE stage IN (6, 7)
  ), history AS (
    SELECT stage, result, path, saved, early_from, n, jsonb_array_length(events) AS last_event,
        item->>$$type$$ AS kind, item->>$$description$$ AS description, item->$$stageChange$$ AS change,
        (item->>$$time$$)::timestamptz < lag((item->>$$time$$)::timestamptz) OVER w AS out_of_order,
        count(*) FILTER (WHERE item->>$$type$$ = $$advance$$) OVER w AS advances,
        count(*) FILTER (WHERE item->>$$type$$ = $$quote$$) OVER w AS quote_events,
        count(*) FILTER (WHERE item->>$$type$$ = $$stage$$) OVER w AS saves
    FROM projects, jsonb_array_elements(events) WITH ORDINALITY AS e(item, n)
    WINDOW w AS (PARTITION BY "Id" ORDER BY n)
  )
  SELECT bool_and((amount BETWEEN 0.01 AND 9999999999.99 AND scale(amount) <= 2
        AND estimate BETWEEN 0.01 AND amount AND scale(estimate) <= 2) IS TRUE)
    AND bool_or(project_type = $$other$$ AND stage = 5 AND amount = 312000.28)
    AND bool_or(project_type = $$initialContact$$ AND amount < 100000)
    AND count(DISTINCT project_type) FILTER (WHERE stage = 1) = 3
    AND count(DISTINCT project_type) FILTER (WHERE stage = 4) = 4
    AND count(DISTINCT project_type) FILTER (WHERE stage = 7) = 3
    AND count(*) FILTER (WHERE early_from IS NOT NULL) = 1
    AND bool_and(CASE WHEN early_from IS NULL THEN
        (stage = ANY(path) OR stage = 7) AND saved = ARRAY(SELECT s FROM unnest(path) s WHERE s <= stage)
        ELSE (name LIKE $$%园区网络年度巡检$$ AND early_from = 1 AND stage = 7 AND result = $$invalid$$
            AND saved = ARRAY[1, 6] AND stages->$$1$$->$$completedTasks$$ = $$[]$$::jsonb AND quote_count = 0) IS TRUE END)
    AND bool_and((CASE WHEN stage = 7 THEN result IN ($$won$$, $$lost$$, $$invalid$$) AND completed IS NOT NULL AND completed_by = owner_id
        ELSE result = $$open$$ AND completed IS NULL AND completed_by IS NULL END) IS TRUE)
    AND (SELECT bool_and((jsonb_array_length(data->$$completedTasks$$) BETWEEN CASE WHEN number::int < coalesce(early_from, stage) THEN 3 ELSE 0 END AND 3) IS TRUE)
        FROM projects, jsonb_each(stages) AS form(number, data) WHERE number::int < 6)
    -- Draft selections are not reservations; confirmed wins use the relation instead.
    AND (SELECT bool_or(stage = 6 AND name = $$麓衡传动生产网接入改造$$ AND fields->>$$项目结果$$ = $$won$$
            AND approved_total = 146800.50 AND jsonb_array_length(stages->$$6$$->$$salesOrderIds$$) = 2)
        AND bool_and((tasks = $$[]$$::jsonb
            AND fields = jsonb_build_object($$项目结果$$, CASE WHEN stage = 6 THEN $$won$$ ELSE result END)
            AND (CASE WHEN stage = 6 THEN jsonb_array_length(stages->$$6$$->$$salesOrderIds$$) > 0
                      ELSE NOT (stages->$$6$$ ? $$salesOrderIds$$) AND completed BETWEEN created AND (now() AT TIME ZONE $$Asia/Shanghai$$)::date END)) IS TRUE) FROM closing)
    AND NOT EXISTS (SELECT FROM "SalesProjects" p WHERE (p."Result" = $$won$$) IS DISTINCT FROM
        EXISTS (SELECT FROM "SalesProjectOrders" l WHERE l."ProjectId" = p."Id"))
    AND NOT EXISTS (SELECT FROM "SalesProjectOrders" l JOIN "SalesProjects" p ON l."ProjectId" = p."Id"
        JOIN "Customers" c ON p."CustomerId" = c."Id" JOIN "SalesOrders" o ON o."Id" = l."OrderId"
        WHERE NOT o."Active" OR o."CustomerName" IS DISTINCT FROM c."FullName" OR l."LinkedBy" IS DISTINCT FROM p."OwnerId")
    AND NOT EXISTS (SELECT FROM "SalesProjects" p JOIN "Customers" c ON c."Id" = p."CustomerId"
        CROSS JOIN LATERAL jsonb_array_elements_text(p."Content"::jsonb#> $${stages,6,salesOrderIds}$$) a(id)
        LEFT JOIN "SalesOrders" o ON o."Id" = a.id::uuid LEFT JOIN "SalesProjectOrders" l ON l."OrderId" = o."Id"
        WHERE p."Stage" <> 6 OR l."OrderId" IS NOT NULL OR NOT o."Active" OR o."CustomerName" IS DISTINCT FROM c."FullName")
    AND bool_and(next_number IS NOT DISTINCT FROM quote_count + 1 AND active <= 1)
    AND bool_and((4 = ANY(saved)) = (quote_count > 0))
    AND bool_or(stage = 4 AND quote_count = 1 AND drafts = 1)
    AND bool_or(stage = 4 AND drafts >= 2 AND active = 0)
    AND bool_or(stage = 4 AND rejected AND drafts > 0 AND active = 0)
    AND bool_or(stage = 4 AND pending) AND bool_or(stage = 4 AND later_draft)
    AND bool_and(early_from IS NOT NULL OR stage < 5 OR approved_total IS NOT NULL)
    AND bool_or(result = $$won$$ AND completed IS NOT NULL AND later_draft
        AND approved_total = 360500 AND approved_total <> amount AND approved_total <> draft_total)
    AND bool_and(events->0->>$$type$$ IS NOT DISTINCT FROM $$create$$)
    AND NOT EXISTS (SELECT 1 FROM history WHERE out_of_order
        OR (kind = $$stage$$ AND saves <> advances + 1)
        OR (kind IN ($$create$$, $$advance$$, $$complete$$) AND (change->$$path$$ IS DISTINCT FROM to_jsonb(path)
            OR (change->>$$stage$$)::int IS DISTINCT FROM CASE WHEN kind = $$complete$$ THEN 7 ELSE saved[advances::int + 1] END
            OR change->>$$result$$ IS DISTINCT FROM CASE WHEN kind = $$complete$$ THEN result END))
        OR (kind = $$advance$$ AND (saves <> advances OR (path = ARRAY[1, 4, 6] AND description IS DISTINCT FROM
            CASE WHEN early_from = 1 THEN $$提前完结：需求识别 → 项目完结（仅输单或无效）$$
                WHEN advances = 1 THEN $$需求识别 → 引导采购$$ ELSE $$引导采购 → 项目完结$$ END)))
        OR (kind = $$advance$$ AND saved[advances::int] = 4 AND quote_events < 2)
        OR (kind IN ($$quote$$, $$submit$$, $$approval$$, $$withdraw$$) AND (saves <> advances + 1 OR saved[saves::int] IS DISTINCT FROM 4))
        OR (kind = $$complete$$ AND n <> last_event)
        OR (n = last_event AND (saves <> cardinality(saved) OR advances <> saves - 1 OR (kind = $$complete$$) <> (stage = 7))))
  FROM projects') == t ]]
# Volume scales with the elapsed part of the year, including on the first days of January.
[[ $(sql 'WITH calendar AS (SELECT (now() AT TIME ZONE $$Asia/Shanghai$$)::date AS today)
  SELECT (SELECT count(DISTINCT ("Kind", "UserId")) = 4 * 8 FROM "MarketingPlans"
        WHERE "Version" > 0 AND "Start" = date_trunc("Kind", today)::date)
    AND (SELECT count(*) = 23 + 10 * extract(month FROM today) AND min("OpportunityAmount") >= 48000
        AND bool_and(NOT ("Content"::jsonb ? $$completionNote$$))
        AND bool_and("ProjectStatus" IS NOT NULL AND "ProjectType" IS NOT NULL AND "ExpectedSigningDate" IS NOT NULL)
        AND count(*) FILTER (WHERE "IsImportant") = 3 AND count(*) FILTER (WHERE "IsLowRisk") = 2
        AND bool_and(("IsImportant" = ("Name" IN ($$麓衡传动访客无线网隔离$$, $$澄汐材料跨楼宇万兆互联$$, $$麓衡传动生产网接入改造$$))
            AND "IsLowRisk" = ("Name" IN ($$麓衡传动访客无线网隔离$$, $$澄汐材料办公区高密无线扩容$$))
            AND (NOT "IsLowRisk" OR "ProjectStatus" = $$sprint$$)) IS TRUE)
        AND max("OpportunityAmount") <= 568000 AND min(("CreatedAt" AT TIME ZONE $$Asia/Shanghai$$)::date) = date_trunc($$year$$, today)::date
        AND bool_and((jsonb_array_length("Content"::jsonb->$$followUps$$) > 0) IS TRUE) FROM "SalesProjects")
    AND (SELECT count(*) >= 8 * extract(month FROM today) AND count(DISTINCT left("ProblemLevel", 2)) = 4 FROM "FaultHandlingTickets")
    AND (SELECT count(DISTINCT "CustomerId") = 5 FROM "CustomerFollowUps")
    AND (SELECT count(DISTINCT source) = 5 FROM "CustomerFollowUps" f, unnest(f."ChannelIds") AS source
        WHERE f."FollowUpType" = $$opportunitySource$$)
    AND NOT EXISTS (SELECT 1 FROM "CustomerFollowUps" GROUP BY "CustomerId" HAVING count(*) < least(30, greatest(1, extract(doy FROM today) - 4)))
  FROM calendar') == t ]]
# Check visible material, including localized strings encoded inside JSON documents.
for table in AspNetUsers Departments RoleGroups AspNetRoles Customers CustomerAliases CustomerContacts CustomerFollowUps Channels ChannelContacts \
    Suppliers SupplierContacts ProductLines ServiceTickets ServiceTicketFollowUps ServiceTicketLifecycleEvents SalesProjects \
    SalesOrders SalesProjectOrders SalesProjectAnalyses SalesProjectAnalysisArchives SalesApprovalConfigurations MarketingPlans DailyReports PerformanceGroups PerformanceCycles; do
  case $table in
    SalesProjects|SalesProjectAnalyses|SalesProjectAnalysisArchives|SalesApprovalConfigurations|MarketingPlans|PerformanceCycles) text='to_jsonb(t)::text || "Content"::jsonb::text' ;;
    *) text='to_jsonb(t)::text' ;;
  esac
  [[ $(sql "SELECT count(*) FROM \"$table\" t WHERE ($text) ~* '示例|演示|测试|样例|占位|模拟数据|demo|sample' ") == 0 ]] || {
    echo "$table 包含不应展示的字样。" >&2; exit 1;
  }
done
echo '空库导入、重复导入、已有数据保护、失败回滚和业务文案检查通过。'
