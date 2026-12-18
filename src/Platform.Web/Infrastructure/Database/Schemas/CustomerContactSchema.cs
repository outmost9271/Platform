using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class CustomerContactSchema
{
    internal const string NameCheck = "length(btrim(\"Name\")) > 0";
    internal const string PhonesCheck = """
        cardinality("Phones") BETWEEN 1 AND 10 AND array_position("Phones", NULL) IS NULL
        """;
    internal const string GenderCheck = "\"Gender\" IN ('male', 'female')";
    internal const string EmailsCheck = """
        cardinality("Emails") <= 10 AND array_position("Emails", NULL) IS NULL AND array_position("Emails", '') IS NULL
        """;

    private const string Schema = $"""
        SELECT pg_advisory_xact_lock(1789402234);
        CREATE TABLE IF NOT EXISTS "CustomerContacts" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id") ON DELETE CASCADE,
            "Name" varchar(100) NOT NULL,
            "Position" varchar(100) NULL,
            "Phones" text[] NOT NULL,
            "Salutation" varchar(100) NULL,
            "Notes" varchar(1000) NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            CONSTRAINT "CK_CustomerContacts_Name" CHECK ({NameCheck})
        );
        CREATE INDEX IF NOT EXISTS "IX_CustomerContacts_CustomerId_CreatedAt_Id" ON "CustomerContacts" ("CustomerId", "CreatedAt", "Id");
        ALTER TABLE "CustomerContacts"
            ADD COLUMN IF NOT EXISTS "Phones" text[] NOT NULL DEFAULT ARRAY[]::text[],
            ADD COLUMN IF NOT EXISTS "Salutation" varchar(100) NULL,
            ADD COLUMN IF NOT EXISTS "Gender" varchar(6) NULL,
            ADD COLUMN IF NOT EXISTS "IsEmployed" boolean NULL,
            ADD COLUMN IF NOT EXISTS "Emails" text[] NOT NULL DEFAULT ARRAY[]::text[],
            ADD COLUMN IF NOT EXISTS "Attitude" varchar(1000) NULL;
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'CustomerContacts' AND column_name = 'Phone') THEN
                UPDATE "CustomerContacts" SET "Phones" = ARRAY[btrim("Phone")]
                    WHERE "Phone" IS NOT NULL AND length(btrim("Phone")) > 0 AND cardinality("Phones") = 0;
                ALTER TABLE "CustomerContacts" DROP COLUMN "Phone";
            END IF;
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'CustomerContacts' AND column_name = 'Email') THEN
                -- A NOT VALID check still applies to updates of legacy contacts without a phone.
                IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerContacts"'::regclass
                    AND conname = 'CK_CustomerContacts_Phones' AND NOT convalidated) THEN
                    ALTER TABLE "CustomerContacts" DROP CONSTRAINT "CK_CustomerContacts_Phones";
                END IF;
                WITH legacy AS (
                    SELECT "Id", regexp_replace("Email", '^[[:space:]]+|[[:space:]]+$', '', 'g') AS address
                    FROM "CustomerContacts" WHERE "Email" IS NOT NULL
                )
                UPDATE "CustomerContacts" c SET "Emails" = array_append(c."Emails", legacy.address)
                    FROM legacy WHERE c."Id" = legacy."Id" AND legacy.address <> ''
                    AND NOT EXISTS (SELECT 1 FROM unnest(c."Emails") email WHERE lower(email) = lower(legacy.address));
                ALTER TABLE "CustomerContacts" DROP COLUMN "Email";
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerContacts"'::regclass AND conname = 'CK_CustomerContacts_Phones') THEN
                -- Preserve legacy contacts without a phone, but require phones for every new or updated row.
                ALTER TABLE "CustomerContacts" ADD CONSTRAINT "CK_CustomerContacts_Phones" CHECK ({PhonesCheck}) NOT VALID;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerContacts"'::regclass AND conname = 'CK_CustomerContacts_Gender') THEN
                ALTER TABLE "CustomerContacts" ADD CONSTRAINT "CK_CustomerContacts_Gender" CHECK ({GenderCheck});
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerContacts"'::regclass AND conname = 'CK_CustomerContacts_Emails') THEN
                ALTER TABLE "CustomerContacts" ADD CONSTRAINT "CK_CustomerContacts_Emails" CHECK ({EmailsCheck});
            END IF;
        END $$;
        DROP INDEX IF EXISTS "IX_CustomerContacts_Primary";
        ALTER TABLE "CustomerContacts" DROP COLUMN IF EXISTS "IsPrimary";
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
