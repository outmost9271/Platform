-- One-time upgrade of existing two-copy performance tables. Never publish or discard pending edits.
BEGIN;
LOCK TABLE "PerformanceCycles" IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM "PerformanceCycles" c, jsonb_array_elements(c."Content"::jsonb) AS member
        WHERE member->'published' IS DISTINCT FROM CASE
            WHEN NOT c."PlanSubmitted" THEN 'null'::jsonb
            WHEN c."ResultSubmitted" THEN member->'rows'
            ELSE (SELECT jsonb_agg(item || '{"completion":"","selfScore":null,"leaderScore":null}'::jsonb ORDER BY ord)
                  FROM jsonb_array_elements(member->'rows') WITH ORDINALITY AS r(item, ord)) END
    ) THEN
        RAISE EXCEPTION '存在与已提交内容不一致的绩效草稿，请由组长先核对处理，未执行升级。';
    END IF;
END $$;
ALTER TABLE "PerformanceCycles" ADD COLUMN "StageVersion" integer, ADD COLUMN "PlanFinal" boolean;
UPDATE "PerformanceCycles" c SET
    "Version" = "Version" + 1,
    "StageVersion" = CASE WHEN "PlanSubmitted" THEN "Version" + 1 ELSE 1 END,
    "PlanFinal" = "ResultSubmitted",
    "Content" = (SELECT jsonb_agg(member - 'published' ORDER BY ord)::text
        FROM jsonb_array_elements(c."Content"::jsonb) WITH ORDINALITY AS m(member, ord));
ALTER TABLE "PerformanceCycles" ALTER COLUMN "StageVersion" SET NOT NULL, ALTER COLUMN "PlanFinal" SET NOT NULL,
    ADD CONSTRAINT "CK_PerformanceCycles_Workflow" CHECK (
        "StageVersion" BETWEEN 1 AND "Version" AND ("StageVersion" > 1 OR NOT "PlanSubmitted")
        AND (NOT "ResultSubmitted" OR "PlanFinal") AND (NOT "PlanFinal" OR "PlanSubmitted")
        AND NOT jsonb_path_exists("Content"::jsonb, '$[*].published')
        AND ("PlanSubmitted" OR NOT jsonb_path_exists("Content"::jsonb,
            '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))
    );
COMMIT;
