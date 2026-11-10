CREATE TABLE "login_attempt_counters" (
	"scope" text NOT NULL,
	"key_hash" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	CONSTRAINT "login_attempt_counters_pkey" PRIMARY KEY("scope","key_hash","window_start"),
	CONSTRAINT "login_attempt_counters_scope_known" CHECK ("login_attempt_counters"."scope" in ('client', 'account', 'account-client')),
	CONSTRAINT "login_attempt_counters_key_hash_format" CHECK ("login_attempt_counters"."key_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "login_attempt_counters_attempts_positive" CHECK ("login_attempt_counters"."attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"authentication_methods" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	CONSTRAINT "sessions_token_hash_format" CHECK ("sessions"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "sessions_authentication_methods_known" CHECK (cardinality("sessions"."authentication_methods") > 0 and "sessions"."authentication_methods" <@ array['password']::text[]),
	CONSTRAINT "sessions_expires_after_creation" CHECK ("sessions"."expires_at" > "sessions"."created_at"),
	CONSTRAINT "sessions_revocation_complete" CHECK (("sessions"."revoked_at" is null) = ("sessions"."revocation_reason" is null)),
	CONSTRAINT "sessions_revocation_reason_known" CHECK ("sessions"."revocation_reason" is null or "sessions"."revocation_reason" in ('signed-out', 'signed-out-everywhere', 'replaced', 'password-changed'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text,
	"display_name" text NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_normalised" CHECK ("users"."email" = lower(btrim("users"."email")) and length("users"."email") between 3 and 254 and position('@' in "users"."email") > 1),
	CONSTRAINT "users_display_name_length" CHECK ("users"."display_name" = btrim("users"."display_name") and length("users"."display_name") between 1 and 100),
	CONSTRAINT "users_role_known" CHECK ("users"."role" in ('supervisor')),
	CONSTRAINT "users_status_known" CHECK ("users"."status" in ('active', 'disabled')),
	CONSTRAINT "users_password_hash_format" CHECK ("users"."password_hash" is null or "users"."password_hash" ~ '^\$scrypt\$ln=[0-9]{1,2},r=[0-9]{1,2},p=[0-9]{1,2}\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'),
	CONSTRAINT "users_updated_after_created" CHECK ("users"."updated_at" >= "users"."created_at")
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "login_attempt_counters_window_start_idx" ON "login_attempt_counters" USING btree ("window_start");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree ("email");