CREATE TABLE "confirmation_windows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mandate_id" uuid NOT NULL,
	"window_from" date NOT NULL,
	"window_to" date NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "confirmation_windows_order" CHECK ("confirmation_windows"."window_from" <= "confirmation_windows"."window_to")
);
--> statement-breakpoint
CREATE TABLE "hypotheses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "hypotheses_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mandate_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"family" text NOT NULL,
	"claim" text NOT NULL,
	"claim_hash" text NOT NULL,
	"proposer_member_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"proposal_experiment_id" uuid NOT NULL,
	"information" jsonb NOT NULL,
	"parents" jsonb NOT NULL,
	"forward_only" boolean NOT NULL,
	"rationale" text NOT NULL,
	"registered_by" text NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hypotheses_family_known" CHECK ("hypotheses"."family" in ('thin-competition', 'premium')),
	CONSTRAINT "hypotheses_claim_hash" CHECK ("hypotheses"."claim_hash" = encode(sha256(convert_to("hypotheses"."claim", 'UTF8')), 'hex')),
	CONSTRAINT "hypotheses_ordinal" CHECK ("hypotheses"."ordinal" >= 1),
	CONSTRAINT "hypotheses_generation" CHECK ("hypotheses"."generation" >= 0),
	CONSTRAINT "hypotheses_rationale_length" CHECK (length("hypotheses"."rationale") between 0 and 400)
);
--> statement-breakpoint
CREATE TABLE "hypothesis_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "hypothesis_batches_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mandate_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"document" text NOT NULL,
	"document_hash" text NOT NULL,
	"evaluator" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hypothesis_batches_kind_known" CHECK ("hypothesis_batches"."kind" in ('confirmation', 'forward-registration', 'forward-scoring')),
	CONSTRAINT "hypothesis_batches_document_hash" CHECK ("hypothesis_batches"."document_hash" = encode(sha256(convert_to("hypothesis_batches"."document", 'UTF8')), 'hex'))
);
--> statement-breakpoint
CREATE TABLE "hypothesis_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "hypothesis_decisions_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mandate_id" uuid NOT NULL,
	"hypothesis_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"batch_id" uuid,
	"document" text NOT NULL,
	"document_hash" text NOT NULL,
	"counters" jsonb NOT NULL,
	"evaluator" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hypothesis_decisions_kind_known" CHECK ("hypothesis_decisions"."kind" in ('nominated', 'refuted-in-exploration', 'confirmed', 'rejected', 'refuted', 'not-forward-testable', 'forward-registered', 'forward-extended', 'forward-validated', 'forward-failed', 'incomplete')),
	CONSTRAINT "hypothesis_decisions_document_hash" CHECK ("hypothesis_decisions"."document_hash" = encode(sha256(convert_to("hypothesis_decisions"."document", 'UTF8')), 'hex'))
);
--> statement-breakpoint
ALTER TABLE "execution_results" DROP CONSTRAINT "execution_results_kind_known";--> statement-breakpoint
ALTER TABLE "mandate_events" DROP CONSTRAINT "mandate_events_kind_known";--> statement-breakpoint
ALTER TABLE "mandate_members" DROP CONSTRAINT "mandate_members_role_known";--> statement-breakpoint
ALTER TABLE "provider_calls" DROP CONSTRAINT "provider_calls_provider_known";--> statement-breakpoint
ALTER TABLE "strategy_versions" DROP CONSTRAINT "strategy_versions_kind_known";--> statement-breakpoint
ALTER TABLE "confirmation_windows" ADD CONSTRAINT "confirmation_windows_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypotheses" ADD CONSTRAINT "hypotheses_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypotheses" ADD CONSTRAINT "hypotheses_proposer_member_id_mandate_members_id_fk" FOREIGN KEY ("proposer_member_id") REFERENCES "public"."mandate_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypotheses" ADD CONSTRAINT "hypotheses_proposal_experiment_id_experiments_id_fk" FOREIGN KEY ("proposal_experiment_id") REFERENCES "public"."experiments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypothesis_batches" ADD CONSTRAINT "hypothesis_batches_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypothesis_decisions" ADD CONSTRAINT "hypothesis_decisions_mandate_id_research_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."research_mandates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypothesis_decisions" ADD CONSTRAINT "hypothesis_decisions_hypothesis_id_hypotheses_id_fk" FOREIGN KEY ("hypothesis_id") REFERENCES "public"."hypotheses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypothesis_decisions" ADD CONSTRAINT "hypothesis_decisions_batch_id_hypothesis_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."hypothesis_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "confirmation_windows_mandate_key" ON "confirmation_windows" USING btree ("mandate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hypotheses_sequence_key" ON "hypotheses" USING btree ("sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "hypotheses_mandate_claim_key" ON "hypotheses" USING btree ("mandate_id","claim_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "hypotheses_mandate_ordinal_key" ON "hypotheses" USING btree ("mandate_id","ordinal");--> statement-breakpoint
CREATE UNIQUE INDEX "hypothesis_batches_sequence_key" ON "hypothesis_batches" USING btree ("sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "hypothesis_batches_mandate_kind_key" ON "hypothesis_batches" USING btree ("mandate_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "hypothesis_decisions_sequence_key" ON "hypothesis_decisions" USING btree ("sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "hypothesis_decisions_hypothesis_kind_key" ON "hypothesis_decisions" USING btree ("hypothesis_id","kind");--> statement-breakpoint
CREATE INDEX "hypothesis_decisions_mandate_idx" ON "hypothesis_decisions" USING btree ("mandate_id");--> statement-breakpoint
ALTER TABLE "execution_results" ADD CONSTRAINT "execution_results_kind_known" CHECK ("execution_results"."kind" in ('single-agent-run', 'cohort-run', 'evaluation', 'historical-file', 'research-unit', 'procurement-day', 'procurement-package', 'hypothesis-proposals', 'hypothesis-test', 'hypothesis-placebo'));--> statement-breakpoint
ALTER TABLE "mandate_events" ADD CONSTRAINT "mandate_events_kind_known" CHECK ("mandate_events"."kind" in ('registered', 'activated', 'paused', 'resumed', 'terminated', 'completed', 'exhausted', 'expired', 'member-added', 'selected-for-validation', 'selected-for-variation', 'attention-required', 'nominations-frozen', 'forward-registration-closed'));--> statement-breakpoint
ALTER TABLE "mandate_members" ADD CONSTRAINT "mandate_members_role_known" CHECK ("mandate_members"."role" in ('explorer', 'validator', 'baseline', 'collector', 'proposer', 'challenger'));--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_provider_known" CHECK ("provider_calls"."provider" in ('openalex', 'crossref', 'ted', 'ted-packages', 'anthropic'));--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_kind_known" CHECK ("strategy_versions"."kind" in ('synthetic-return-v1', 'moving-average-crossover-v1', 'literature-search-v1', 'procurement-collector-v1', 'hypothesis-generator-v1', 'hypothesis-challenger-v1'));