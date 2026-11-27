CREATE TABLE "agent_lifecycle_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"note" text,
	"retirement_reason" text,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"correlation_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_lifecycle_events_sequence_positive" CHECK ("agent_lifecycle_events"."sequence" > 0),
	CONSTRAINT "agent_lifecycle_events_kind_known" CHECK ("agent_lifecycle_events"."kind" in ('created', 'register', 'reject', 'start-research', 'stop-research', 'suspend', 'resume', 'retire')),
	CONSTRAINT "agent_lifecycle_events_statuses_known" CHECK (("agent_lifecycle_events"."from_status" is null or "agent_lifecycle_events"."from_status" in ('proposed', 'rejected', 'registered', 'researching', 'suspended', 'retired')) and "agent_lifecycle_events"."to_status" in ('proposed', 'rejected', 'registered', 'researching', 'suspended', 'retired')),
	CONSTRAINT "agent_lifecycle_events_creation_first" CHECK (("agent_lifecycle_events"."kind" = 'created') = ("agent_lifecycle_events"."from_status" is null) and ("agent_lifecycle_events"."kind" = 'created') = ("agent_lifecycle_events"."sequence" = 1)),
	CONSTRAINT "agent_lifecycle_events_retirement_reason" CHECK (("agent_lifecycle_events"."kind" = 'retire') = ("agent_lifecycle_events"."retirement_reason" is not null)),
	CONSTRAINT "agent_lifecycle_events_actor_known" CHECK ("agent_lifecycle_events"."actor_type" in ('user', 'anonymous', 'system') and ("agent_lifecycle_events"."actor_type" = 'user') = ("agent_lifecycle_events"."actor_id" is not null)),
	CONSTRAINT "agent_lifecycle_events_note_length" CHECK ("agent_lifecycle_events"."note" is null or length("agent_lifecycle_events"."note") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ordinal" bigint GENERATED ALWAYS AS IDENTITY (sequence name "agents_ordinal_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"strategy_version_id" uuid NOT NULL,
	"parent_agent_id" uuid,
	"generation" integer NOT NULL,
	"status" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	"retirement_reason" text,
	CONSTRAINT "agents_slug_format" CHECK ("agents"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
	CONSTRAINT "agents_name_length" CHECK ("agents"."name" = btrim("agents"."name") and length("agents"."name") between 1 and 100),
	CONSTRAINT "agents_status_known" CHECK ("agents"."status" in ('proposed', 'rejected', 'registered', 'researching', 'suspended', 'retired')),
	CONSTRAINT "agents_generation_matches_parent" CHECK (("agents"."parent_agent_id" is null and "agents"."generation" = 0) or ("agents"."parent_agent_id" is not null and "agents"."generation" > 0)),
	CONSTRAINT "agents_not_own_parent" CHECK ("agents"."parent_agent_id" is null or "agents"."parent_agent_id" <> "agents"."id"),
	CONSTRAINT "agents_retirement_complete" CHECK (("agents"."status" = 'retired') = ("agents"."retired_at" is not null) and ("agents"."retired_at" is null) = ("agents"."retirement_reason" is null)),
	CONSTRAINT "agents_retirement_reason_known" CHECK ("agents"."retirement_reason" is null or "agents"."retirement_reason" in ('supervisor-decision', 'superseded', 'failed-evaluation', 'loss-budget-exhausted')),
	CONSTRAINT "agents_status_changed_after_created" CHECK ("agents"."status_changed_at" >= "agents"."created_at")
);
--> statement-breakpoint
CREATE TABLE "strategies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "strategies_slug_format" CHECK ("strategies"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
	CONSTRAINT "strategies_name_length" CHECK ("strategies"."name" = btrim("strategies"."name") and length("strategies"."name") between 1 and 100),
	CONSTRAINT "strategies_description_length" CHECK ("strategies"."description" is null or length("strategies"."description") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "strategy_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"strategy_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"kind" text NOT NULL,
	"definition" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"parent_version_id" uuid,
	"notes" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "strategy_versions_version_number_positive" CHECK ("strategy_versions"."version_number" > 0),
	CONSTRAINT "strategy_versions_kind_known" CHECK ("strategy_versions"."kind" in ('synthetic-return-v1', 'moving-average-crossover-v1')),
	CONSTRAINT "strategy_versions_definition_matches_kind" CHECK (jsonb_typeof("strategy_versions"."definition") = 'object' and "strategy_versions"."definition" ->> 'kind' = "strategy_versions"."kind"),
	CONSTRAINT "strategy_versions_content_hash_format" CHECK ("strategy_versions"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "strategy_versions_first_has_no_parent" CHECK (("strategy_versions"."version_number" = 1) = ("strategy_versions"."parent_version_id" is null)),
	CONSTRAINT "strategy_versions_notes_length" CHECK ("strategy_versions"."notes" is null or length("strategy_versions"."notes") between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "agent_lifecycle_events" ADD CONSTRAINT "agent_lifecycle_events_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_strategy_version_id_strategy_versions_id_fk" FOREIGN KEY ("strategy_version_id") REFERENCES "public"."strategy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_parent_agent_id_agents_id_fk" FOREIGN KEY ("parent_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_strategy_id_strategies_id_fk" FOREIGN KEY ("strategy_id") REFERENCES "public"."strategies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_parent_version_id_strategy_versions_id_fk" FOREIGN KEY ("parent_version_id") REFERENCES "public"."strategy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_lifecycle_events_agent_sequence_key" ON "agent_lifecycle_events" USING btree ("agent_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_ordinal_key" ON "agents" USING btree ("ordinal");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_slug_key" ON "agents" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "agents_status_idx" ON "agents" USING btree ("status");--> statement-breakpoint
CREATE INDEX "agents_strategy_version_id_idx" ON "agents" USING btree ("strategy_version_id");--> statement-breakpoint
CREATE INDEX "agents_parent_agent_id_idx" ON "agents" USING btree ("parent_agent_id");--> statement-breakpoint
CREATE INDEX "agents_generation_idx" ON "agents" USING btree ("generation");--> statement-breakpoint
CREATE UNIQUE INDEX "strategies_slug_key" ON "strategies" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "strategy_versions_strategy_version_key" ON "strategy_versions" USING btree ("strategy_id","version_number");--> statement-breakpoint
CREATE UNIQUE INDEX "strategy_versions_content_hash_key" ON "strategy_versions" USING btree ("content_hash");