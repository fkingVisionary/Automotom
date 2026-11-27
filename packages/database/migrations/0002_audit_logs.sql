CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "audit_logs_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" uuid,
	"outcome" text NOT NULL,
	"correlation_id" uuid NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_logs_actor_type_known" CHECK ("audit_logs"."actor_type" in ('user', 'anonymous', 'system')),
	CONSTRAINT "audit_logs_actor_id_matches_type" CHECK (("audit_logs"."actor_type" = 'user') = ("audit_logs"."actor_id" is not null)),
	CONSTRAINT "audit_logs_outcome_known" CHECK ("audit_logs"."outcome" in ('succeeded', 'refused')),
	CONSTRAINT "audit_logs_action_format" CHECK ("audit_logs"."action" ~ '^[a-z][a-z0-9-]*([.][a-z][a-z0-9-]*)+$' and length("audit_logs"."action") <= 100),
	CONSTRAINT "audit_logs_resource_type_format" CHECK ("audit_logs"."resource_type" ~ '^[a-z][a-z0-9-]*$' and length("audit_logs"."resource_type") <= 50),
	CONSTRAINT "audit_logs_metadata_object" CHECK (jsonb_typeof("audit_logs"."metadata") = 'object'),
	CONSTRAINT "audit_logs_metadata_size" CHECK (pg_column_size("audit_logs"."metadata") <= 4096)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_logs_sequence_key" ON "audit_logs" USING btree ("sequence");--> statement-breakpoint
CREATE INDEX "audit_logs_resource_idx" ON "audit_logs" USING btree ("resource_type","resource_id");