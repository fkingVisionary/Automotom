CREATE TABLE "evaluation_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"registered_by" text NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_rules_name_format" CHECK ("evaluation_rules"."name" ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'),
	CONSTRAINT "evaluation_rules_content_hash" CHECK ("evaluation_rules"."content_hash" = encode(sha256(convert_to("evaluation_rules"."content", 'UTF8')), 'hex'))
);
--> statement-breakpoint
CREATE TABLE "evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "evaluations_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"agent_id" uuid NOT NULL,
	"strategy_version_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"experiment_id" uuid,
	"decision" text NOT NULL,
	"retirement_reason" text,
	"eligible_runs" integer NOT NULL,
	"input_hash" text NOT NULL,
	"document" text NOT NULL,
	"decision_hash" text NOT NULL,
	"evaluator" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluations_decision_known" CHECK ("evaluations"."decision" in ('eligible-for-review', 'retire', 'no-decision', 'insufficient-evidence', 'evidence-rejected', 'not-evaluable')),
	CONSTRAINT "evaluations_retirement_reason" CHECK (("evaluations"."decision" = 'retire') = ("evaluations"."retirement_reason" is not null) and ("evaluations"."retirement_reason" is null or "evaluations"."retirement_reason" in ('loss-budget-exhausted', 'failed-evaluation'))),
	CONSTRAINT "evaluations_eligible_runs" CHECK ("evaluations"."eligible_runs" >= 0),
	CONSTRAINT "evaluations_input_hash_format" CHECK ("evaluations"."input_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "evaluations_decision_hash" CHECK ("evaluations"."decision_hash" = encode(sha256(convert_to("evaluations"."document", 'UTF8')), 'hex'))
);
--> statement-breakpoint
ALTER TABLE "agent_lifecycle_events" ADD COLUMN "evaluation_id" uuid;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_strategy_version_id_strategy_versions_id_fk" FOREIGN KEY ("strategy_version_id") REFERENCES "public"."strategy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_rule_id_evaluation_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."evaluation_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."experiments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "evaluation_rules_name_key" ON "evaluation_rules" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "evaluation_rules_content_hash_key" ON "evaluation_rules" USING btree ("content_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "evaluations_sequence_key" ON "evaluations" USING btree ("sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "evaluations_agent_rule_input_key" ON "evaluations" USING btree ("agent_id","rule_id","input_hash");--> statement-breakpoint
CREATE INDEX "evaluations_agent_idx" ON "evaluations" USING btree ("agent_id");