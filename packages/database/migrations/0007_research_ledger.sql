CREATE TABLE "evidence_records" (
	"sequence" bigint PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"experiment_id" uuid,
	"attempt_id" uuid,
	"payload" text NOT NULL,
	"payload_hash" text NOT NULL,
	"previous_hash" text NOT NULL,
	"record_hash" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_records_sequence_positive" CHECK ("evidence_records"."sequence" > 0),
	CONSTRAINT "evidence_records_kind_format" CHECK ("evidence_records"."kind" ~ '^[a-z][a-z0-9-]{0,60}$'),
	CONSTRAINT "evidence_records_payload_hash" CHECK ("evidence_records"."payload_hash" = encode(sha256(convert_to("evidence_records"."payload", 'UTF8')), 'hex')),
	CONSTRAINT "evidence_records_record_hash" CHECK ("evidence_records"."previous_hash" ~ '^[0-9a-f]{64}$' and "evidence_records"."record_hash" = encode(sha256(convert_to("evidence_records"."previous_hash" || ':' || "evidence_records"."sequence"::text || ':' || "evidence_records"."kind" || ':' || "evidence_records"."payload_hash", 'UTF8')), 'hex'))
);
--> statement-breakpoint
CREATE TABLE "execution_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"experiment_id" uuid NOT NULL,
	"unit_index" integer NOT NULL,
	"unit_kind" text NOT NULL,
	"job_id" uuid,
	"role" text NOT NULL,
	"verifies_attempt_id" uuid,
	"retry_of" uuid,
	"origin" text NOT NULL,
	"agent_id" uuid,
	"run_index" integer,
	"seed" text,
	"worker" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"result_hash" text,
	"error_code" text,
	"verification_outcome" text,
	CONSTRAINT "execution_attempts_unit_index" CHECK ("execution_attempts"."unit_index" >= 0),
	CONSTRAINT "execution_attempts_unit_kind_known" CHECK ("execution_attempts"."unit_kind" in ('run', 'evaluation')),
	CONSTRAINT "execution_attempts_role_known" CHECK ("execution_attempts"."role" in ('counted', 'verification')),
	CONSTRAINT "execution_attempts_origin_known" CHECK ("execution_attempts"."origin" in ('platform', 'imported')),
	CONSTRAINT "execution_attempts_status_known" CHECK ("execution_attempts"."status" in ('running', 'completed', 'failed', 'interrupted')),
	CONSTRAINT "execution_attempts_verification_target" CHECK (("execution_attempts"."role" = 'verification') = ("execution_attempts"."verifies_attempt_id" is not null)),
	CONSTRAINT "execution_attempts_retry_counted" CHECK ("execution_attempts"."retry_of" is null or "execution_attempts"."role" = 'counted'),
	CONSTRAINT "execution_attempts_platform_job" CHECK (("execution_attempts"."origin" = 'platform') = ("execution_attempts"."job_id" is not null)),
	CONSTRAINT "execution_attempts_outcome" CHECK (("execution_attempts"."status" = 'completed') = ("execution_attempts"."result_hash" is not null)
        and ("execution_attempts"."status" = 'failed') = ("execution_attempts"."error_code" is not null)
        and ("execution_attempts"."status" = 'running') = ("execution_attempts"."ended_at" is null)
        and ("execution_attempts"."verification_outcome" is not null) = ("execution_attempts"."role" = 'verification' and "execution_attempts"."status" = 'completed')),
	CONSTRAINT "execution_attempts_result_hash_format" CHECK ("execution_attempts"."result_hash" is null or "execution_attempts"."result_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "execution_attempts_error_code_format" CHECK ("execution_attempts"."error_code" is null or "execution_attempts"."error_code" ~ '^[a-z][a-z0-9-]{0,60}$'),
	CONSTRAINT "execution_attempts_outcome_known" CHECK ("execution_attempts"."verification_outcome" is null or "execution_attempts"."verification_outcome" in ('matched', 'mismatched')),
	CONSTRAINT "execution_attempts_lease" CHECK ("execution_attempts"."status" <> 'running' or "execution_attempts"."lease_expires_at" is not null),
	CONSTRAINT "execution_attempts_worker_length" CHECK (length("execution_attempts"."worker") between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "execution_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"experiment_id" uuid NOT NULL,
	"unit_index" integer NOT NULL,
	"unit_kind" text NOT NULL,
	"role" text NOT NULL,
	"verifies_attempt_id" uuid,
	"state" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"attempts_made" integer DEFAULT 0 NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "execution_jobs_unit_index" CHECK ("execution_jobs"."unit_index" >= 0),
	CONSTRAINT "execution_jobs_unit_kind_known" CHECK ("execution_jobs"."unit_kind" in ('run', 'evaluation')),
	CONSTRAINT "execution_jobs_role_known" CHECK ("execution_jobs"."role" in ('counted', 'verification')),
	CONSTRAINT "execution_jobs_state_known" CHECK ("execution_jobs"."state" in ('pending', 'running', 'done', 'failed', 'blocked')),
	CONSTRAINT "execution_jobs_verification_target" CHECK (("execution_jobs"."role" = 'verification') = ("execution_jobs"."verifies_attempt_id" is not null)),
	CONSTRAINT "execution_jobs_reason_format" CHECK ("execution_jobs"."reason" is null or "execution_jobs"."reason" ~ '^[a-z][a-z0-9-]{0,60}$')
);
--> statement-breakpoint
CREATE TABLE "execution_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"experiment_id" uuid NOT NULL,
	"unit_index" integer NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"specification_hash" text NOT NULL,
	"engine_version" text NOT NULL,
	"methodology" text NOT NULL,
	"agent_id" uuid,
	"strategy_version_id" uuid,
	"strategy_content_hash" text,
	"seed" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "execution_results_kind_known" CHECK ("execution_results"."kind" in ('single-agent-run', 'cohort-run', 'evaluation', 'historical-file')),
	CONSTRAINT "execution_results_content_hash" CHECK ("execution_results"."content_hash" = encode(sha256(convert_to("execution_results"."content", 'UTF8')), 'hex')),
	CONSTRAINT "execution_results_hashes_format" CHECK ("execution_results"."specification_hash" ~ '^[0-9a-f]{64}$'
        and ("execution_results"."strategy_content_hash" is null or "execution_results"."strategy_content_hash" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
CREATE TABLE "experiments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"purpose" text NOT NULL,
	"origin" text NOT NULL,
	"methodology" text NOT NULL,
	"engine_version" text NOT NULL,
	"specification" text NOT NULL,
	"specification_hash" text NOT NULL,
	"unit_count" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "experiments_slug_format" CHECK ("experiments"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
	CONSTRAINT "experiments_name_length" CHECK ("experiments"."name" = btrim("experiments"."name") and length("experiments"."name") between 1 and 100),
	CONSTRAINT "experiments_description_length" CHECK ("experiments"."description" is null or length("experiments"."description") between 1 and 500),
	CONSTRAINT "experiments_purpose_known" CHECK ("experiments"."purpose" in ('exploratory', 'confirmatory', 'engineering', 'historical')),
	CONSTRAINT "experiments_origin_known" CHECK ("experiments"."origin" in ('platform', 'imported')),
	CONSTRAINT "experiments_historical_imported" CHECK (("experiments"."origin" = 'imported') = ("experiments"."purpose" = 'historical')),
	CONSTRAINT "experiments_specification_hash" CHECK ("experiments"."specification_hash" = encode(sha256(convert_to("experiments"."specification", 'UTF8')), 'hex')),
	CONSTRAINT "experiments_unit_count" CHECK ("experiments"."unit_count" between 0 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "research_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_ledger_singleton" CHECK ("research_ledger"."singleton")
);
--> statement-breakpoint
ALTER TABLE "execution_attempts" ADD CONSTRAINT "execution_attempts_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_attempts" ADD CONSTRAINT "execution_attempts_job_id_execution_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."execution_jobs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_attempts" ADD CONSTRAINT "execution_attempts_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_attempts" ADD CONSTRAINT "execution_attempts_verifies_attempt_id_execution_attempts_id_fk" FOREIGN KEY ("verifies_attempt_id") REFERENCES "public"."execution_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_attempts" ADD CONSTRAINT "execution_attempts_retry_of_execution_attempts_id_fk" FOREIGN KEY ("retry_of") REFERENCES "public"."execution_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_jobs" ADD CONSTRAINT "execution_jobs_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_jobs" ADD CONSTRAINT "execution_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_results" ADD CONSTRAINT "execution_results_attempt_id_execution_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."execution_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_results" ADD CONSTRAINT "execution_results_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_results" ADD CONSTRAINT "execution_results_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evidence_records_attempt_idx" ON "evidence_records" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "evidence_records_experiment_idx" ON "evidence_records" USING btree ("experiment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "execution_attempts_one_counted_key" ON "execution_attempts" USING btree ("experiment_id","unit_index") WHERE "execution_attempts"."role" = 'counted' and "execution_attempts"."status" in ('running', 'completed');--> statement-breakpoint
CREATE INDEX "execution_attempts_experiment_idx" ON "execution_attempts" USING btree ("experiment_id","unit_index");--> statement-breakpoint
CREATE INDEX "execution_attempts_agent_idx" ON "execution_attempts" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "execution_attempts_verifies_idx" ON "execution_attempts" USING btree ("verifies_attempt_id");--> statement-breakpoint
CREATE INDEX "execution_attempts_running_idx" ON "execution_attempts" USING btree ("lease_expires_at") WHERE "execution_attempts"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "execution_jobs_counted_unit_key" ON "execution_jobs" USING btree ("experiment_id","unit_index") WHERE "execution_jobs"."role" = 'counted';--> statement-breakpoint
CREATE INDEX "execution_jobs_queue_idx" ON "execution_jobs" USING btree ("state","requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "execution_results_attempt_key" ON "execution_results" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "execution_results_unit_idx" ON "execution_results" USING btree ("experiment_id","unit_index");--> statement-breakpoint
CREATE UNIQUE INDEX "experiments_slug_key" ON "experiments" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "experiments_specification_hash_key" ON "experiments" USING btree ("specification_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "research_ledger_singleton_key" ON "research_ledger" USING btree ("singleton");