-- One-time upgrade after native-projects.sql. No defaults or business data writes.
-- A database with manual projects needs verified estimates supplied separately first.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "SalesProjects" ADD COLUMN IF NOT EXISTS "EstimatedGrossProfit" numeric;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_attribute WHERE attrelid = '"SalesProjects"'::regclass
            AND attname = 'EstimatedGrossProfit' AND atttypid = 'numeric'::regtype
            AND atttypmod = -1 AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped
    ) THEN
        RAISE EXCEPTION '预估毛利列必须为可空、无默认值、未限定精度的 numeric，已中止升级';
    END IF;
    IF EXISTS (SELECT FROM "SalesProjects" WHERE "SourceId" IS NULL AND "EstimatedGrossProfit" IS NULL) THEN
        RAISE EXCEPTION '存在未填写预估毛利的手工项目，已中止升级。请先按真实资料补齐手工项目的预估毛利，不可代填或推算';
    END IF;
END;
$$;
ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_EstimatedGrossProfit" CHECK (
    ("EstimatedGrossProfit" IS NULL AND "SourceId" IS NOT NULL) OR
    ("EstimatedGrossProfit" IS NOT NULL AND "OpportunityAmount" IS NOT NULL
        AND "EstimatedGrossProfit" BETWEEN 0.01 AND "OpportunityAmount" AND scale("EstimatedGrossProfit") <= 2));
COMMIT;
