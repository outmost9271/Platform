-- Run once after backing up and pausing writes. A pending date must not be used in period totals.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "SalesProjects"
    DROP CONSTRAINT "CK_SalesProjects_State",
    ADD CONSTRAINT "CK_SalesProjects_State" CHECK (
        ("Stage" BETWEEN 1 AND 6 AND "Result" = 'open' AND "CompletedDate" IS NULL AND NOT ("Content"::jsonb ? 'closingReview'))
        OR ("Stage" = 7 AND "Result" IN ('won','lost','invalid') AND (
            ("CompletedDate" IS NOT NULL AND NOT ("Content"::jsonb ? 'closingReview'))
            OR ("CompletedDate" IS NULL AND (jsonb_typeof("Content"::jsonb->'closingReview') = 'object') IS TRUE)))
    );
COMMIT;
