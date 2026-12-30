-- One-time upgrade for existing projects. Retain all real contacts and their snapshots.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "SalesProjects"
    ADD COLUMN "ContactsUnknown" boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT "CK_SalesProjects_Contacts",
    ADD CONSTRAINT "CK_SalesProjects_Contacts" CHECK (
        "ContactsUnknown" = (cardinality("ContactIds") = 0)
        AND cardinality("ContactIds") = cardinality("ContactNames")
        AND array_position("ContactIds", NULL) IS NULL
        AND array_position("ContactIds", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("ContactNames", NULL) IS NULL
        AND array_position("ContactNames", '') IS NULL
    );
COMMIT;
