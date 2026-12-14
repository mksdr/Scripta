CREATE TABLE "abuse_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"reason" varchar(32) NOT NULL,
	"details" text,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_abuse_reports_status" CHECK ("abuse_reports"."status" IN ('open', 'reviewed', 'actioned', 'dismissed'))
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"nonce" "bytea" NOT NULL,
	"salt" "bytea",
	"encryption_mode" smallint NOT NULL,
	"crypto_version" smallint NOT NULL,
	"key_version" smallint,
	"kdf_params" jsonb,
	"management_token_hash" "bytea" NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "notes_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_notes_slug_format" CHECK ("notes"."slug" ~ '^[a-z0-9_-]{3,64}$'),
	CONSTRAINT "chk_notes_nonce_len" CHECK (octet_length("notes"."nonce") = 12),
	CONSTRAINT "chk_notes_salt_len" CHECK ("notes"."salt" IS NULL OR octet_length("notes"."salt") >= 16),
	CONSTRAINT "chk_notes_token_hash_len" CHECK (octet_length("notes"."management_token_hash") = 32),
	CONSTRAINT "chk_notes_ciphertext_len" CHECK (octet_length("notes"."ciphertext") >= 16 AND octet_length("notes"."ciphertext") <= 266256),
	CONSTRAINT "chk_notes_encryption_mode" CHECK ("notes"."encryption_mode" IN (1, 2, 3)),
	CONSTRAINT "chk_notes_crypto_version" CHECK ("notes"."crypto_version" >= 1),
	CONSTRAINT "chk_notes_revision" CHECK ("notes"."revision" >= 1),
	CONSTRAINT "chk_notes_expires_after_created" CHECK ("notes"."expires_at" > "notes"."created_at"),
	CONSTRAINT "chk_notes_mode_fields" CHECK ((
        ("notes"."encryption_mode" = 1 AND "notes"."key_version" IS NOT NULL AND "notes"."key_version" >= 1 AND "notes"."salt" IS NULL AND "notes"."kdf_params" IS NULL)
        OR ("notes"."encryption_mode" = 2 AND "notes"."key_version" IS NULL AND "notes"."salt" IS NOT NULL AND "notes"."kdf_params" IS NOT NULL)
        OR ("notes"."encryption_mode" = 3 AND "notes"."key_version" IS NULL AND "notes"."salt" IS NULL AND "notes"."kdf_params" IS NULL)
      ))
);
--> statement-breakpoint
CREATE TABLE "slug_tombstones" (
	"slug" varchar(64) PRIMARY KEY NOT NULL,
	"reason" varchar(16) NOT NULL,
	"deleted_token_hash" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reusable_after" timestamp with time zone NOT NULL,
	CONSTRAINT "chk_slug_tombstones_reason" CHECK ("slug_tombstones"."reason" IN ('deleted', 'expired', 'removed')),
	CONSTRAINT "chk_slug_tombstones_token_hash_len" CHECK ("slug_tombstones"."deleted_token_hash" IS NULL OR octet_length("slug_tombstones"."deleted_token_hash") = 32)
);
--> statement-breakpoint
CREATE INDEX "idx_abuse_reports_status_created" ON "abuse_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_abuse_reports_slug" ON "abuse_reports" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_notes_expires_at" ON "notes" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_notes_public_key_version" ON "notes" USING btree ("encryption_mode","key_version");--> statement-breakpoint
CREATE INDEX "idx_slug_tombstones_reusable_after" ON "slug_tombstones" USING btree ("reusable_after");