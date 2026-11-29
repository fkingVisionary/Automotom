CREATE TABLE "mandate_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "mandate_events_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mandate_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"member_id" uuid,
	"details" jsonb NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mandate_events_kind_known" CHECK ("mandate_events"."kind" in ('registered', 'activated', 'paused', 'resumed', 'terminated', 'completed', 'exhausted', 'expired', 'member-added', 'selected-for-validation', 'selected-for-variation', 'attention-required'))
);
--> statement-breakpoint
CREATE TABLE "mandate_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mandate_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"role" text NOT NULL,
	"generation" integer NOT NULL,
	"parent_member_id" uuid,
	"strategy_version_id" uuid NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mandate_members_role_known" CHECK ("mandate_members"."role" in ('explorer', 'validator', 'baseline')),
	CONSTRAINT "mandate_members_generation" CHECK ("mandate_members"."generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "provider_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mandate_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"experiment_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"provider" text NOT NULL,
	"request" text NOT NULL,
	"status" text NOT NULL,
	"cost_usd" double precision NOT NULL,
	"http_status" integer,
	"response" text,
	"response_hash" text,
	"bytes" integer,
	"duration_ms" integer,
	"error_code" text,
	"recorded_by" text NOT NULL,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "provider_calls_provider_known" CHECK ("provider_calls"."provider" in ('openalex', 'crossref')),
	CONSTRAINT "provider_calls_status_known" CHECK ("provider_calls"."status" in ('reserved', 'completed', 'failed')),
	CONSTRAINT "provider_calls_sequence" CHECK ("provider_calls"."sequence" >= 0),
	CONSTRAINT "provider_calls_cost" CHECK ("provider_calls"."cost_usd" >= 0),
	CONSTRAINT "provider_calls_response_hash" CHECK ("provider_calls"."response" is null or "provider_calls"."response_hash" = encode(sha256(convert_to("provider_calls"."response", 'UTF8')), 'hex')),
	CONSTRAINT "provider_calls_request_length" CHECK (length("provider_calls"."request") between 1 and 4000)
);
--> statement-breakpoint
CREATE TABLE "research_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "research_evaluations_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mandate_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"experiment_id" uuid NOT NULL,
	"phase" text NOT NULL,
	"decision" text NOT NULL,
	"mean_precision" double precision,
	"input_hash" text NOT NULL,
	"document" text NOT NULL,
	"decision_hash" text NOT NULL,
	"evaluator" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_evaluations_decision_known" CHECK ("research_evaluations"."decision" in ('incomplete', 'evidence-rejected', 'insufficient-evidence', 'objective-not-met', 'eligible-for-investigation', 'validation-failed', 'validated')),
	CONSTRAINT "research_evaluations_phase_known" CHECK ("research_evaluations"."phase" in ('exploration', 'validation')),
	CONSTRAINT "research_evaluations_input_hash_format" CHECK ("research_evaluations"."input_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "research_evaluations_decision_hash" CHECK ("research_evaluations"."decision_hash" = encode(sha256(convert_to("research_evaluations"."document", 'UTF8')), 'hex'))
);
--> statement-breakpoint
CREATE TABLE "research_mandates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"version" integer NOT NULL,
	"supersedes" uuid,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"status" text NOT NULL,
	"supervisor_id" uuid NOT NULL,
	"registered_by" text NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_by" text,
	"activated_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	CONSTRAINT "research_mandates_name_format" CHECK ("research_mandates"."name" ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'),
	CONSTRAINT "research_mandates_content_hash" CHECK ("research_mandates"."content_hash" = encode(sha256(convert_to("research_mandates"."content", 'UTF8')), 'hex')),
	CONSTRAINT "research_mandates_status_known" CHECK ("research_mandates"."status" in ('registered', 'active', 'paused', 'completed', 'exhausted', 'expired', 'terminated')),
	CONSTRAINT "research_mandates_version_positive" CHECK ("research_mandates"."version" >= 1),
	CONSTRAINT "research_mandates_end_reason_length" CHECK ("research_mandates"."end_reason" is null or length("research_mandates"."end_reason") between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "execution_results" DROP CONSTRAINT "execution_results_kind_known";--> statement-breakpoint
ALTER TABLE "strategy_versions" DROP CONSTRAINT "strategy_versions_kind_known";--> statement-breakpoint
ALTER TABLE "agent_lifecycle_events" ADD COLUMN "research_evaluation_id" uuid;--> statement-breakpoint
ALTER TABLE "mandate_events" ADD CONSTRAINT "mandate_events_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_events" ADD CONSTRAINT "mandate_events_member_id_mandate_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."mandate_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_members" ADD CONSTRAINT "mandate_members_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_members" ADD CONSTRAINT "mandate_members_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_members" ADD CONSTRAINT "mandate_members_strategy_version_id_strategy_versions_id_fk" FOREIGN KEY ("strategy_version_id") REFERENCES "public"."strategy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_member_id_mandate_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."mandate_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_attempt_id_execution_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."execution_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_evaluations" ADD CONSTRAINT "research_evaluations_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_evaluations" ADD CONSTRAINT "research_evaluations_member_id_mandate_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."mandate_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_evaluations" ADD CONSTRAINT "research_evaluations_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_evaluations" ADD CONSTRAINT "research_evaluations_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_mandates" ADD CONSTRAINT "research_mandates_supervisor_id_users_id_fk" FOREIGN KEY ("supervisor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mandate_events_sequence_key" ON "mandate_events" USING btree ("sequence");--> statement-breakpoint
CREATE INDEX "mandate_events_mandate_idx" ON "mandate_events" USING btree ("mandate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mandate_members_agent_key" ON "mandate_members" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "mandate_members_mandate_idx" ON "mandate_members" USING btree ("mandate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_calls_attempt_sequence_key" ON "provider_calls" USING btree ("attempt_id","sequence");--> statement-breakpoint
CREATE INDEX "provider_calls_mandate_idx" ON "provider_calls" USING btree ("mandate_id");--> statement-breakpoint
CREATE INDEX "provider_calls_member_idx" ON "provider_calls" USING btree ("member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_evaluations_sequence_key" ON "research_evaluations" USING btree ("sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "research_evaluations_member_input_key" ON "research_evaluations" USING btree ("member_id","input_hash");--> statement-breakpoint
CREATE INDEX "research_evaluations_mandate_idx" ON "research_evaluations" USING btree ("mandate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_mandates_name_key" ON "research_mandates" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "research_mandates_content_hash_key" ON "research_mandates" USING btree ("content_hash");--> statement-breakpoint
ALTER TABLE "execution_results" ADD CONSTRAINT "execution_results_kind_known" CHECK ("execution_results"."kind" in ('single-agent-run', 'cohort-run', 'evaluation', 'historical-file', 'research-unit'));--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_kind_known" CHECK ("strategy_versions"."kind" in ('synthetic-return-v1', 'moving-average-crossover-v1', 'literature-search-v1'));