-- Apply manually to an existing, isolated Platform PostgreSQL database before enabling management.
-- Id, Enabled and Revision are supplied by the application, as in AppDbContext.
BEGIN;

CREATE TABLE IF NOT EXISTS "ATrustBindings" (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "DirectoryName" character varying(128) COLLATE "C" NOT NULL,
    "LoginName" character varying(128) COLLATE "C" NOT NULL,
    "Enabled" boolean NOT NULL,
    "Revision" uuid NOT NULL,
    CONSTRAINT "PK_ATrustBindings" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_ATrustBindings_AspNetUsers_UserId" FOREIGN KEY ("UserId")
        REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
    CONSTRAINT "CK_ATrustBindings_Identity" CHECK (
        "DirectoryName" <> '' AND "DirectoryName" !~ '^ | $|[\u0001-\u001f\u007f-\u009f]' AND
        "LoginName" <> '' AND "LoginName" !~ '^ | $|[\u0001-\u001f\u007f-\u009f]'
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "IX_ATrustBindings_UserId_DirectoryName_LoginName"
    ON "ATrustBindings" ("UserId", "DirectoryName", "LoginName");
CREATE INDEX IF NOT EXISTS "IX_ATrustBindings_DirectoryName_LoginName"
    ON "ATrustBindings" ("DirectoryName", "LoginName");

COMMIT;
