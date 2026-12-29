-- Upgrade the locked-stage model without making any draft visible to reviewers.
BEGIN;
LOCK TABLE "PerformanceCycles" IN ACCESS EXCLUSIVE MODE NOWAIT;
ALTER TABLE "PerformanceCycles" ADD COLUMN "PublishedContent" text;
UPDATE "PerformanceCycles" c SET "PublishedContent" = CASE
    WHEN "ResultSubmitted" THEN "Content"
    ELSE (SELECT jsonb_agg(jsonb_set(member, '{rows}', (
        SELECT jsonb_agg(item || '{"completion":"","selfScore":null,"leaderScore":null}'::jsonb ORDER BY seq)
        FROM jsonb_array_elements(member->'rows') WITH ORDINALITY AS r(item, seq)
    )) ORDER BY ord)::text FROM jsonb_array_elements(c."Content"::jsonb) WITH ORDINALITY AS m(member, ord))
    END
WHERE "PlanSubmitted";
ALTER TABLE "PerformanceCycles" ADD CONSTRAINT "CK_PerformanceCycles_Publication" CHECK (
    (NOT "PlanSubmitted" OR "PublishedContent" IS NOT NULL)
    AND ("PublishedContent" IS NULL OR ("StageVersion" > 1
        AND jsonb_array_length("PublishedContent"::jsonb) = cardinality("MemberIds")
        AND ("ResultSubmitted" OR NOT jsonb_path_exists("PublishedContent"::jsonb,
            '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))))
);
COMMIT;
