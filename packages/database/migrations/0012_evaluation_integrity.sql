-- Evaluations (M3; docs/DATABASE_SCHEMA.md, "Evaluations"). The database's own
-- guarantees for the evaluation service, whatever its code does:
-- 1. Rules and evaluations are append-only. A rule is registered by the
--    tables' owner only; its name is its content's.
-- 2. An evaluation's columns are its document's, and it cites only completed
--    counted results of the one experiment its rule prescribes for its agent,
--    each matched by a verification that another login recorded, none with a
--    mismatched verification. A decision (eligible for review, retire, no
--    decision) rests on a full sample and no findings.
-- 3. Every rule and evaluation is evidence.
-- 4. Only an evaluation retires an agent for an evaluation's reason, from
--    research, for its own agent and reason; an agent's retirement reason is
--    its retiring event's. Only an evaluation login names an evaluation.
-- 5. The evaluator role, ecosystem_evaluator: it reads the ledger, records
--    evaluations, and makes no other change than such a retirement.
-- No status, role or route exists for live execution or capital (V8).
CREATE TRIGGER evaluation_rules_append_only BEFORE UPDATE OR DELETE ON evaluation_rules
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER evaluation_rules_append_only_truncate BEFORE TRUNCATE ON evaluation_rules
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER evaluations_append_only BEFORE UPDATE OR DELETE ON evaluations
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER evaluations_append_only_truncate BEFORE TRUNCATE ON evaluations
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
ALTER TABLE agent_lifecycle_events ADD CONSTRAINT agent_lifecycle_events_evaluation_id_fk
  FOREIGN KEY (evaluation_id) REFERENCES evaluations (id);
--> statement-breakpoint
CREATE FUNCTION check_evaluation_rule() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  content jsonb;
BEGIN
  BEGIN
    content := NEW.content::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a rule is JSON' USING ERRCODE = 'check_violation';
  END;
  IF jsonb_typeof(content) <> 'object' OR content ->> 'name' IS DISTINCT FROM NEW.name THEN
    RAISE EXCEPTION 'a rule''s name is its content''s' USING ERRCODE = 'check_violation';
  END IF;
  NEW.registered_by := session_user;
  NEW.registered_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER evaluation_rules_check BEFORE INSERT ON evaluation_rules
  FOR EACH ROW EXECUTE FUNCTION check_evaluation_rule();
--> statement-breakpoint
CREATE FUNCTION record_rule_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('rule-registered', NULL, NULL,
    json_build_object('ruleId', NEW.id, 'name', NEW.name, 'contentHash', NEW.content_hash,
      'registeredBy', NEW.registered_by)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER evaluation_rules_evidence AFTER INSERT ON evaluation_rules
  FOR EACH ROW EXECUTE FUNCTION record_rule_evidence();
--> statement-breakpoint
CREATE FUNCTION check_evaluation() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  generated bigint;
  doc jsonb;
  rule public.evaluation_rules%ROWTYPE;
  rule_content jsonb;
  sample_runs integer;
  experiment public.experiments%ROWTYPE;
  spec jsonb;
  item jsonb;
  counted public.execution_attempts%ROWTYPE;
  cited integer := 0;
  distinct_cited integer;
BEGIN
  BEGIN
    generated := currval(pg_get_serial_sequence('public.evaluations', 'sequence'));
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    generated := NULL;
  END;
  IF generated IS DISTINCT FROM NEW.sequence THEN
    RAISE EXCEPTION 'an evaluation''s sequence is the database''s' USING ERRCODE = 'check_violation';
  END IF;
  NEW.evaluator := session_user;
  NEW.recorded_at := now();
  BEGIN
    doc := NEW.document::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'an evaluation''s document is JSON' USING ERRCODE = 'check_violation';
  END;
  SELECT * INTO rule FROM public.evaluation_rules WHERE id = NEW.rule_id;
  rule_content := rule.content::jsonb;
  sample_runs := (rule_content -> 'experiment' ->> 'runs')::integer;
  IF doc ->> 'kind' IS DISTINCT FROM 'evaluation'
     OR doc -> 'rule' ->> 'name' IS DISTINCT FROM rule.name
     OR doc -> 'rule' ->> 'contentHash' IS DISTINCT FROM rule.content_hash
     OR doc -> 'agent' ->> 'id' IS DISTINCT FROM NEW.agent_id::text
     OR doc -> 'agent' ->> 'strategyVersionId' IS DISTINCT FROM NEW.strategy_version_id::text
     OR doc ->> 'decision' IS DISTINCT FROM NEW.decision
     OR doc ->> 'retirementReason' IS DISTINCT FROM NEW.retirement_reason
     OR doc ->> 'inputHash' IS DISTINCT FROM NEW.input_hash
     OR doc -> 'experiment' ->> 'id' IS DISTINCT FROM NEW.experiment_id::text
     OR jsonb_typeof(doc -> 'inputs') IS DISTINCT FROM 'array'
     OR jsonb_typeof(doc -> 'findings') IS DISTINCT FROM 'array'
     OR jsonb_array_length(doc -> 'inputs') <> NEW.eligible_runs THEN
    RAISE EXCEPTION 'an evaluation''s columns are its document''s' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.agents WHERE id = NEW.agent_id AND strategy_version_id = NEW.strategy_version_id
  ) THEN
    RAISE EXCEPTION 'an evaluation names its agent''s strategy version' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.experiment_id IS NOT NULL THEN
    SELECT * INTO experiment FROM public.experiments WHERE id = NEW.experiment_id;
    spec := experiment.specification::jsonb;
    IF experiment.origin IS DISTINCT FROM 'platform'
       OR doc -> 'experiment' ->> 'specificationHash' IS DISTINCT FROM experiment.specification_hash
       OR spec ->> 'methodology' IS DISTINCT FROM rule_content -> 'experiment' ->> 'methodology'
       OR spec ->> 'engineVersion' IS DISTINCT FROM rule_content -> 'experiment' ->> 'engineVersion'
       OR spec ->> 'purpose' IS DISTINCT FROM rule_content -> 'experiment' ->> 'purpose'
       OR spec ->> 'seedNamespace' IS DISTINCT FROM 'eae/' || rule.name || '/' || NEW.agent_id::text
       OR spec ->> 'runsPerMember' IS DISTINCT FROM sample_runs::text
       OR spec ->> 'resultFormat' IS DISTINCT FROM rule_content -> 'experiment' ->> 'resultFormat'
       OR spec -> 'evaluation' IS DISTINCT FROM 'null'::jsonb
       OR spec -> 'parameters' IS DISTINCT FROM rule_content -> 'experiment' -> 'parameters'
       OR jsonb_array_length(spec -> 'members') IS DISTINCT FROM 1
       OR spec -> 'members' -> 0 ->> 'agentId' IS DISTINCT FROM NEW.agent_id::text
       OR spec -> 'members' -> 0 ->> 'strategyVersionId' IS DISTINCT FROM NEW.strategy_version_id::text THEN
      RAISE EXCEPTION 'an evaluation rests on the experiment its rule prescribes for its agent'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(doc -> 'inputs') LOOP
    SELECT * INTO counted FROM public.execution_attempts WHERE id = (item ->> 'attemptId')::uuid;
    IF counted.id IS NULL OR counted.role <> 'counted' OR counted.status <> 'completed'
       OR counted.origin <> 'platform' OR counted.experiment_id IS DISTINCT FROM NEW.experiment_id
       OR counted.agent_id IS DISTINCT FROM NEW.agent_id
       OR counted.unit_index IS DISTINCT FROM (item ->> 'unitIndex')::integer
       OR counted.result_hash IS DISTINCT FROM item ->> 'resultHash'
       OR NOT EXISTS (
         SELECT 1 FROM public.execution_results r
          WHERE r.attempt_id = counted.id AND r.content_hash = counted.result_hash
            AND r.agent_id = NEW.agent_id AND r.strategy_version_id = NEW.strategy_version_id
       ) THEN
      RAISE EXCEPTION 'an evaluation cites only completed counted results of its experiment''s agent'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.execution_attempts v
       WHERE v.id = (item ->> 'verificationAttemptId')::uuid AND v.role = 'verification'
         AND v.verifies_attempt_id = counted.id AND v.status = 'completed'
         AND v.verification_outcome = 'matched' AND v.result_hash = counted.result_hash
         AND v.recorded_by IS NOT NULL AND counted.recorded_by IS NOT NULL
         AND v.recorded_by <> counted.recorded_by
    ) THEN
      RAISE EXCEPTION 'an evaluation cites only results matched by a verification another login recorded'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.execution_attempts v
       WHERE v.verifies_attempt_id = counted.id AND v.verification_outcome = 'mismatched'
    ) THEN
      RAISE EXCEPTION 'an evaluation never cites a result a verification contradicted'
        USING ERRCODE = 'check_violation';
    END IF;
    cited := cited + 1;
  END LOOP;
  SELECT count(DISTINCT value ->> 'attemptId') INTO distinct_cited FROM jsonb_array_elements(doc -> 'inputs');
  IF distinct_cited <> cited OR cited > sample_runs THEN
    RAISE EXCEPTION 'an evaluation cites each result once, and no more than its rule''s sample'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision IN ('eligible-for-review', 'retire', 'no-decision')
     AND (cited <> sample_runs OR NEW.experiment_id IS NULL OR jsonb_array_length(doc -> 'findings') > 0) THEN
    RAISE EXCEPTION 'a decision rests on a full sample of eligible results, with no findings'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision = 'insufficient-evidence' AND cited >= sample_runs THEN
    RAISE EXCEPTION 'a full sample is not insufficient evidence' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision IN ('evidence-rejected', 'not-evaluable') AND jsonb_array_length(doc -> 'findings') = 0 THEN
    RAISE EXCEPTION 'a rejection names its findings' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER evaluations_check BEFORE INSERT ON evaluations
  FOR EACH ROW EXECUTE FUNCTION check_evaluation();
--> statement-breakpoint
CREATE FUNCTION record_evaluation_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('evaluation-recorded', NEW.experiment_id, NULL,
    json_build_object('evaluationId', NEW.id, 'sequence', NEW.sequence, 'agentId', NEW.agent_id,
      'ruleId', NEW.rule_id, 'decision', NEW.decision, 'retirementReason', NEW.retirement_reason,
      'eligibleRuns', NEW.eligible_runs, 'inputHash', NEW.input_hash,
      'decisionHash', NEW.decision_hash, 'evaluator', NEW.evaluator)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER evaluations_evidence AFTER INSERT ON evaluations
  FOR EACH ROW EXECUTE FUNCTION record_evaluation_evidence();
--> statement-breakpoint
-- The evaluator role, ecosystem_evaluator: evaluation logins are its members.
DO $$
BEGIN
  CREATE ROLE ecosystem_evaluator NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END;
$$;
--> statement-breakpoint
-- Whether this session's login is an evaluation login: a member of
-- ecosystem_evaluator that inherits its privileges and is no superuser. An
-- administrator who creates evaluation logins holds the role WITH ADMIN
-- OPTION and INHERIT FALSE, and is not one.
CREATE FUNCTION is_evaluator_login() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles g ON g.oid = m.roleid
      JOIN pg_catalog.pg_roles u ON u.oid = m.member
     WHERE g.rolname = 'ecosystem_evaluator' AND u.rolname = session_user
       AND m.inherit_option AND NOT u.rolsuper
  );
$$;
--> statement-breakpoint
CREATE FUNCTION check_evaluated_retirement() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  evaluation public.evaluations%ROWTYPE;
BEGIN
  IF NEW.evaluation_id IS NOT NULL THEN
    IF NOT public.is_evaluator_login() THEN
      RAISE EXCEPTION 'only an evaluation login records a retirement an evaluation decided'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO evaluation FROM public.evaluations WHERE id = NEW.evaluation_id;
    IF evaluation.id IS NULL OR evaluation.agent_id <> NEW.agent_id OR evaluation.decision <> 'retire'
       OR NEW.kind <> 'retire' OR NEW.from_status IS DISTINCT FROM 'researching'
       OR NEW.retirement_reason IS DISTINCT FROM evaluation.retirement_reason
       OR NEW.actor_type <> 'system' THEN
      RAISE EXCEPTION 'an evaluation retires only its own agent, from research, for its own reason'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.retirement_reason IN ('failed-evaluation', 'loss-budget-exhausted') THEN
    RAISE EXCEPTION 'only an evaluation retires an agent for an evaluation''s reason'
      USING ERRCODE = 'check_violation';
  END IF;
  IF public.is_evaluator_login() AND NEW.evaluation_id IS NULL THEN
    RAISE EXCEPTION 'the evaluator records no lifecycle event but a retirement its evaluation decided'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER agent_lifecycle_events_evaluated_retirement BEFORE INSERT ON agent_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION check_evaluated_retirement();
--> statement-breakpoint
CREATE FUNCTION check_evaluator_agent_change() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF public.is_evaluator_login() AND NOT (
       OLD.status = 'researching' AND NEW.status = 'retired'
       AND NEW.retirement_reason IN ('failed-evaluation', 'loss-budget-exhausted')
     ) THEN
    RAISE EXCEPTION 'the evaluator changes an agent only to retire it from research for an evaluation''s reason'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER agents_evaluator_changes BEFORE UPDATE ON agents
  FOR EACH ROW EXECUTE FUNCTION check_evaluator_agent_change();
--> statement-breakpoint
-- An agent's retirement reason is its retiring event's, checked at commit.
CREATE FUNCTION check_agent_retirement_recorded() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  subject uuid;
  agent public.agents%ROWTYPE;
  latest public.agent_lifecycle_events%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'agents' THEN
    subject := NEW.id;
  ELSE
    subject := NEW.agent_id;
  END IF;
  SELECT * INTO agent FROM public.agents WHERE id = subject;
  SELECT * INTO latest FROM public.agent_lifecycle_events
   WHERE agent_id = subject ORDER BY sequence DESC LIMIT 1;
  IF agent.status = 'retired' AND (
       latest.kind IS DISTINCT FROM 'retire'
       OR latest.retirement_reason IS DISTINCT FROM agent.retirement_reason
     ) THEN
    RAISE EXCEPTION 'an agent''s retirement reason is its retiring event''s'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER agents_retirement_recorded
  AFTER UPDATE OF retirement_reason ON agents
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_agent_retirement_recorded();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER agent_lifecycle_events_retirement_recorded
  AFTER INSERT ON agent_lifecycle_events
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_agent_retirement_recorded();
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO ecosystem_evaluator;
--> statement-breakpoint
GRANT SELECT ON agents, strategies, strategy_versions, agent_lifecycle_events, experiments,
  execution_attempts, execution_results, evidence_records, research_ledger, evaluation_rules,
  evaluations TO ecosystem_evaluator;
--> statement-breakpoint
GRANT INSERT ON evaluations TO ecosystem_evaluator;
--> statement-breakpoint
GRANT UPDATE (status, status_changed_at, retired_at, retirement_reason) ON agents TO ecosystem_evaluator;
--> statement-breakpoint
GRANT INSERT ON agent_lifecycle_events, audit_logs TO ecosystem_evaluator;
--> statement-breakpoint
CREATE POLICY experiments_evaluator_read ON experiments FOR SELECT TO ecosystem_evaluator USING (true);
--> statement-breakpoint
CREATE POLICY execution_attempts_evaluator_read ON execution_attempts FOR SELECT TO ecosystem_evaluator USING (true);
--> statement-breakpoint
CREATE POLICY execution_results_evaluator_read ON execution_results FOR SELECT TO ecosystem_evaluator USING (true);
--> statement-breakpoint
-- The API reads rules and evaluations.
GRANT SELECT ON evaluation_rules, evaluations TO ecosystem_runtime;
