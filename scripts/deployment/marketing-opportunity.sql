-- Existing databases only. Keep the other goal checks, stage paths and bounded JSONPath sum intact.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "MarketingPlans" IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
    -- PostgreSQL normalizes JSONPath syntax when deparsing the constraint.
    old_filter constant text := '$.opportunityItems[*] ? (@.amount.type() == "number" && @.amount.string() like_regex "^(0|[1-9][0-9]{0,5}0000)$").amount'::jsonpath::text;
    new_filter constant text := '$.opportunityItems[*] ? (@.amount.type() == "number" && @.amount >= 0
        && @.amount <= 9999999999.99 && @.amount % 0.01 == 0).amount'::jsonpath::text;
    definition text;
BEGIN
    SELECT pg_get_constraintdef(oid) INTO STRICT definition
    FROM pg_constraint
    WHERE conrelid = '"MarketingPlans"'::regclass AND conname = 'CK_MarketingPlans_Goals' AND contype = 'c';
    IF strpos(definition, new_filter) > 0 THEN RETURN; END IF;
    IF strpos(definition, old_filter) = 0 THEN
        RAISE EXCEPTION 'Unexpected CK_MarketingPlans_Goals definition; no change made';
    END IF;
    ALTER TABLE "MarketingPlans" DROP CONSTRAINT "CK_MarketingPlans_Goals";
    EXECUTE 'ALTER TABLE "MarketingPlans" ADD CONSTRAINT "CK_MarketingPlans_Goals" '
        || replace(definition, old_filter, new_filter);
END $$;
COMMIT;
