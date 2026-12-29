-- Apply once to an existing installation before enabling performance management.
BEGIN;
CREATE TABLE "PerformanceGroups" (
    "Id" uuid PRIMARY KEY,
    "Name" varchar(100) NOT NULL,
    "LeaderId" uuid NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE RESTRICT,
    "MemberIds" uuid[] NOT NULL,
    "ReviewerIds" uuid[] NOT NULL,
    "Version" integer NOT NULL,
    CONSTRAINT "CK_PerformanceGroups_Scope" CHECK (
        "Version" > 0 AND length(btrim("Name")) > 0 AND cardinality("MemberIds") <= 99
        AND cardinality("ReviewerIds") > 0 AND NOT ("MemberIds" && "ReviewerIds")
        AND "LeaderId" <> ALL("MemberIds") AND "LeaderId" <> ALL("ReviewerIds")
    )
);
CREATE UNIQUE INDEX "IX_PerformanceGroups_Name" ON "PerformanceGroups" ("Name");
CREATE INDEX "IX_PerformanceGroups_LeaderId" ON "PerformanceGroups" ("LeaderId");

CREATE TABLE "PerformanceCycles" (
    "GroupId" uuid NOT NULL REFERENCES "PerformanceGroups" ("Id") ON DELETE RESTRICT,
    "Month" date NOT NULL,
    "LeaderId" uuid NOT NULL,
    "MemberIds" uuid[] NOT NULL,
    "Version" integer NOT NULL,
    "StageVersion" integer NOT NULL,
    "PlanFinal" boolean NOT NULL,
    "PlanSubmitted" boolean NOT NULL,
    "ResultSubmitted" boolean NOT NULL,
    "Content" text NOT NULL,
    "PublishedContent" text,
    PRIMARY KEY ("GroupId", "Month"),
    CONSTRAINT "CK_PerformanceCycles_Workflow" CHECK (
        "StageVersion" BETWEEN 1 AND "Version" AND ("StageVersion" > 1 OR NOT "PlanSubmitted")
        AND (NOT "ResultSubmitted" OR "PlanFinal") AND (NOT "PlanFinal" OR "PlanSubmitted")
        AND NOT jsonb_path_exists("Content"::jsonb, '$[*].published')
        AND ("PlanSubmitted" OR NOT jsonb_path_exists("Content"::jsonb,
            '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))
    ),
    CONSTRAINT "CK_PerformanceCycles_Publication" CHECK (
        (NOT "PlanSubmitted" OR "PublishedContent" IS NOT NULL)
        AND ("PublishedContent" IS NULL OR ("StageVersion" > 1
            AND jsonb_array_length("PublishedContent"::jsonb) = cardinality("MemberIds")
            AND ("ResultSubmitted" OR NOT jsonb_path_exists("PublishedContent"::jsonb,
                '$[*].rows[*] ? (@.completion != "" || @.selfScore != null || @.leaderScore != null)'))))
    ),
    CONSTRAINT "CK_PerformanceCycles_State" CHECK (
        "Version" > 0 AND isfinite("Month") AND extract(day FROM "Month") = 1
        AND (NOT "ResultSubmitted" OR "PlanSubmitted") AND "LeaderId" = ANY("MemberIds")
        AND cardinality("MemberIds") BETWEEN 1 AND 100
        AND jsonb_array_length("Content"::jsonb) = cardinality("MemberIds")
    )
);
CREATE INDEX "IX_PerformanceCycles_MemberIds" ON "PerformanceCycles" USING gin ("MemberIds");
COMMIT;
