-- Evaluation hardening, second round (after the independent check of 0013;
-- docs/DATABASE_SCHEMA.md, "Evaluations"):
-- 1. A prescription's salt is the database's: drawn when the row is inserted,
--    whatever the creator sent, and the API's own login cannot read a
--    prescription it created until its transaction commits. A creator can no
--    longer try salts and keep a favourable one: once committed, the
--    prescription is final (one per rule and agent).
-- 2. An experiment's columns (methodology, engine, purpose, unit count) are
--    its specification's.
-- 3. An evaluation login is any member of ecosystem_evaluator, by any path,
--    that neither administers the role nor is a superuser.
-- 4. An evaluation's document has exactly the contract's shape, and its
--    rationale is its clause's fixed text. A rejection that says the
--    experiment is not the prescription must be right; one that names no
--    experiment needs several; insufficient evidence needs none, or leaves out
--    no eligible result. A full sample's statistics are the cited results' to
--    within their rounding (1e-9).
CREATE FUNCTION has_exact_keys(obj jsonb, keys text[]) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(jsonb_typeof(obj) = 'object' AND obj ?& keys
    AND (SELECT count(*) FROM jsonb_object_keys(obj)) = cardinality(keys), false);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_platform_experiment() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  spec jsonb;
  pins jsonb;
  pin jsonb;
  parts text[];
  rule public.evaluation_rules%ROWTYPE;
  rule_content jsonb;
  agent public.agents%ROWTYPE;
  cost jsonb;
  needle text;
  drawn text;
BEGIN
  IF NEW.origin <> 'platform' THEN
    RETURN NEW;
  END IF;
  BEGIN
    spec := NEW.specification::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a specification is JSON' USING ERRCODE = 'check_violation';
  END;
  -- The row's columns are its specification's.
  IF coalesce(NEW.methodology IS DISTINCT FROM spec ->> 'methodology'
       OR NEW.engine_version IS DISTINCT FROM spec ->> 'engineVersion'
       OR NEW.purpose IS DISTINCT FROM spec ->> 'purpose'
       OR NEW.unit_count IS DISTINCT FROM CASE spec ->> 'methodology'
            WHEN 'r1-single-agent-v1' THEN jsonb_array_length(spec -> 'members') * (spec ->> 'runsPerMember')::integer
                                          + CASE WHEN spec -> 'evaluation' = 'null'::jsonb THEN 0 ELSE 1 END
            WHEN 'r1-cohort-v1' THEN (spec ->> 'runs')::integer + 1
          END, true) THEN
    RAISE EXCEPTION 'an experiment''s columns are its specification''s' USING ERRCODE = 'check_violation';
  END IF;
  IF spec ->> 'methodology' = 'r1-single-agent-v1' THEN
    pins := spec -> 'members';
  ELSIF spec -> 'population' ->> 'source' = 'registry' THEN
    pins := spec -> 'population' -> 'members';
  ELSE
    pins := '[]'::jsonb;
  END IF;
  IF jsonb_typeof(pins) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'a platform experiment''s members are a list' USING ERRCODE = 'check_violation';
  END IF;
  FOR pin IN SELECT value FROM jsonb_array_elements(pins) LOOP
    IF NOT public.pin_matches_registry(pin) OR NOT EXISTS (
      SELECT 1 FROM public.agents WHERE id = (pin ->> 'agentId')::uuid AND status = 'researching'
    ) THEN
      RAISE EXCEPTION 'a platform experiment pins each member, researching, as the registry holds it'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF NEW.slug LIKE 'eae-%' OR coalesce(spec ->> 'seedNamespace', '') LIKE 'eae/%' THEN
    parts := regexp_match(spec ->> 'seedNamespace',
      '^eae/([a-z][a-z0-9-]*-v[1-9][0-9]{0,3})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{16}$');
    IF parts IS NOT NULL THEN
      SELECT * INTO rule FROM public.evaluation_rules WHERE name = parts[1];
      SELECT * INTO agent FROM public.agents WHERE id = parts[2]::uuid;
      rule_content := rule.content::jsonb;
      SELECT v.definition -> 'parameters' -> 'costPerYear' INTO cost
        FROM public.strategy_versions v WHERE v.id = agent.strategy_version_id;
    END IF;
    IF coalesce(parts IS NULL OR rule.id IS NULL OR agent.id IS NULL
       OR spec ->> 'methodology' IS DISTINCT FROM 'r1-single-agent-v1'
       OR NEW.slug IS DISTINCT FROM 'eae-' || left(rule.content_hash, 12) || '-agent-' || agent.ordinal::text
       OR spec ->> 'methodology' IS DISTINCT FROM rule_content -> 'experiment' ->> 'methodology'
       OR spec ->> 'engineVersion' IS DISTINCT FROM rule_content -> 'experiment' ->> 'engineVersion'
       OR spec ->> 'purpose' IS DISTINCT FROM rule_content -> 'experiment' ->> 'purpose'
       OR spec -> 'runsPerMember' IS DISTINCT FROM rule_content -> 'experiment' -> 'runs'
       OR spec ->> 'resultFormat' IS DISTINCT FROM rule_content -> 'experiment' ->> 'resultFormat'
       OR spec -> 'evaluation' IS DISTINCT FROM 'null'::jsonb
       OR spec -> 'parameters' IS DISTINCT FROM rule_content -> 'experiment' -> 'parameters'
       OR jsonb_array_length(pins) <> 1
       OR pins -> 0 ->> 'agentId' IS DISTINCT FROM agent.id::text
       OR jsonb_typeof(cost) IS DISTINCT FROM 'number'
       OR (cost #>> '{}')::float8 < (rule_content -> 'strategy' ->> 'minimumCostPerYear')::float8, true) THEN
      RAISE EXCEPTION 'eae- slugs and eae/ namespaces name only the experiments registered rules prescribe'
        USING ERRCODE = 'check_violation';
    END IF;
    -- The salt is the database's, whatever the creator sent: drawn here, from a strong random
    -- source, into the specification (canonical JSON stays canonical: hex for hex), whose hash
    -- follows. The creator's own login cannot read the row before it commits (the policy below),
    -- and after that the prescription is final: one per rule and agent.
    needle := '"seedNamespace":"' || (spec ->> 'seedNamespace') || '"';
    IF (length(NEW.specification) - length(replace(NEW.specification, needle, ''))) / length(needle) <> 1 THEN
      RAISE EXCEPTION 'a prescription''s specification is canonical JSON' USING ERRCODE = 'check_violation';
    END IF;
    drawn := left(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 16);
    NEW.specification := replace(NEW.specification, needle,
      '"seedNamespace":"eae/' || parts[1] || '/' || parts[2] || '/' || drawn || '"');
    NEW.specification_hash := encode(sha256(convert_to(NEW.specification, 'UTF8')), 'hex');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- The API's login reads a prescription only once the transaction that created it has committed:
-- created_at is the creating transaction's now(), stamped by the database, and the same in every
-- savepoint of it.
DROP POLICY experiments_runtime_read ON experiments;
--> statement-breakpoint
CREATE POLICY experiments_runtime_read ON experiments FOR SELECT TO ecosystem_runtime
  USING (slug NOT LIKE 'eae-%' OR created_at <> now());
--> statement-breakpoint
CREATE OR REPLACE FUNCTION is_evaluator_login() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce((
    SELECT NOT r.rolsuper
       AND NOT pg_catalog.pg_has_role(r.oid, 'ecosystem_evaluator', 'MEMBER WITH ADMIN OPTION')
       AND pg_catalog.pg_has_role(r.oid, 'ecosystem_evaluator', 'MEMBER')
      FROM pg_catalog.pg_roles r WHERE r.rolname = session_user
  ), false);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_evaluation() RETURNS trigger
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
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  cost jsonb;
  unfit boolean;
  experiment public.experiments%ROWTYPE;
  spec jsonb;
  item jsonb;
  counted public.execution_attempts%ROWTYPE;
  verification public.execution_attempts%ROWTYPE;
  cited integer := 0;
  distinct_cited integer;
  stats jsonb;
  tally record;
  expected_decision text;
  expected_reason text;
  prefix text;
  prescribed boolean;
  claims_not_prescribed boolean;
  under_prefix integer;
BEGIN
  IF NOT public.is_evaluator_login() THEN
    RAISE EXCEPTION 'only an evaluation login records an evaluation' USING ERRCODE = 'insufficient_privilege';
  END IF;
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
  -- The document is exactly the contract's shape: its keys, its parts' keys, and the codes it may use.
  IF NOT coalesce(public.has_exact_keys(doc, ARRAY['kind', 'procedure', 'rule', 'agent', 'experiment', 'inputHash',
                      'inputs', 'exclusions', 'findings', 'statistics', 'decision', 'retirementReason', 'rationale'])
     AND public.has_exact_keys(doc -> 'rule', ARRAY['name', 'contentHash'])
     AND public.has_exact_keys(doc -> 'agent', ARRAY['id', 'slug', 'strategyVersionId', 'strategyContentHash'])
     AND (doc -> 'experiment' = 'null'::jsonb OR public.has_exact_keys(doc -> 'experiment', ARRAY['id', 'specificationHash']))
     AND jsonb_typeof(doc -> 'inputs') = 'array' AND jsonb_typeof(doc -> 'exclusions') = 'array'
     AND jsonb_typeof(doc -> 'findings') = 'array'
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(doc -> 'inputs') i
                      WHERE NOT public.has_exact_keys(i.value, ARRAY['attemptId', 'unitIndex', 'resultHash', 'verificationAttemptId']))
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(doc -> 'exclusions') x
                      WHERE NOT public.has_exact_keys(x.value, ARRAY['unitIndex', 'attemptId', 'reason'])
                         OR x.value ->> 'reason' NOT IN ('not-completed', 'unverified', 'self-verified', 'verification-mismatched'))
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(doc -> 'findings') f
                      WHERE NOT public.has_exact_keys(f.value, ARRAY['code', 'unitIndex', 'attemptId'])
                         OR f.value ->> 'code' NOT IN ('evidence-chain-broken', 'experiment-not-prescribed',
                              'result-hash-mismatch', 'result-not-in-evidence', 'result-inconsistent',
                              'verification-mismatched', 'verification-not-in-evidence', 'reproduction-mismatched',
                              'strategy-kind-not-evaluable', 'costs-not-declared', 'costs-below-minimum'))
     AND (doc -> 'statistics' = 'null'::jsonb OR (
           public.has_exact_keys(doc -> 'statistics', ARRAY['runs', 'sumLogK', 'sumLogKf', 'forfeitedK', 'forfeitedKf',
             'lossBudgetBreaches', 'failedRuns', 'meanNetPnl', 'meanGrossPnl', 'medianNetPnl', 'worstDrawdown'])
           AND NOT EXISTS (SELECT 1 FROM jsonb_each(doc -> 'statistics') s
                            WHERE jsonb_typeof(s.value) <> 'number'
                              AND NOT (s.key IN ('sumLogK', 'sumLogKf') AND s.value = 'null'::jsonb)))), false) THEN
    RAISE EXCEPTION 'an evaluation''s document has the contract''s shape' USING ERRCODE = 'check_violation';
  END IF;
  -- Its rationale is the fixed text of the clause that decided.
  IF doc ->> 'rationale' IS DISTINCT FROM (CASE
       WHEN NEW.decision = 'eligible-for-review' THEN 'The product of the sampled runs'' qualification e-values reached the rule''s bound, with a positive mean net P&L: the agent is eligible for a person''s review. Nothing is approved.'
       WHEN NEW.decision = 'retire' AND NEW.retirement_reason = 'loss-budget-exhausted' THEN 'At least the rule''s number of sampled runs exhausted their loss budget: the agent is retired for its losses.'
       WHEN NEW.decision = 'retire' AND NEW.retirement_reason = 'failed-evaluation' THEN 'The product of the sampled runs'' failure e-values reached the rule''s bound: the agent is retired as failed.'
       WHEN NEW.decision = 'no-decision' THEN 'A full sample, and neither the qualification nor a retirement held.'
       WHEN NEW.decision = 'insufficient-evidence' AND NEW.experiment_id IS NULL THEN 'The experiment the rule prescribes for this agent does not exist yet.'
       WHEN NEW.decision = 'insufficient-evidence' THEN 'Fewer eligible results than the rule''s sample: nothing is decided yet.'
       WHEN NEW.decision = 'evidence-rejected' THEN 'The evidence is corrupt or contradicts itself: nothing is decided from it.'
       WHEN NEW.decision = 'not-evaluable' THEN 'The rule cannot evaluate this agent''s strategy.'
     END) THEN
    RAISE EXCEPTION 'an evaluation''s rationale is its rule clause''s fixed text' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO rule FROM public.evaluation_rules WHERE id = NEW.rule_id;
  rule_content := rule.content::jsonb;
  sample_runs := (rule_content -> 'experiment' ->> 'runs')::integer;
  IF coalesce(doc ->> 'kind' IS DISTINCT FROM 'evaluation'
     OR doc ->> 'procedure' IS DISTINCT FROM rule_content ->> 'procedure'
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
     OR jsonb_array_length(doc -> 'inputs') <> NEW.eligible_runs, true) THEN
    RAISE EXCEPTION 'an evaluation''s columns are its document''s' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO agent FROM public.agents WHERE id = NEW.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = NEW.strategy_version_id;
  IF agent.strategy_version_id IS DISTINCT FROM NEW.strategy_version_id
     OR doc -> 'agent' ->> 'slug' IS DISTINCT FROM agent.slug
     OR doc -> 'agent' ->> 'strategyContentHash' IS DISTINCT FROM version.content_hash THEN
    RAISE EXCEPTION 'an evaluation names its agent''s strategy version' USING ERRCODE = 'check_violation';
  END IF;
  -- Evaluable: the rule's kind, and declared costs of at least its minimum.
  cost := version.definition -> 'parameters' -> 'costPerYear';
  unfit := NOT ((rule_content -> 'strategy' -> 'kinds') ? version.kind)
    OR jsonb_typeof(cost) IS DISTINCT FROM 'number'
    OR (cost #>> '{}')::float8 < (rule_content -> 'strategy' ->> 'minimumCostPerYear')::float8;
  IF (NEW.decision = 'not-evaluable') IS DISTINCT FROM unfit THEN
    RAISE EXCEPTION 'an evaluation is not-evaluable exactly when its rule cannot evaluate the strategy'
      USING ERRCODE = 'check_violation';
  END IF;
  claims_not_prescribed := doc -> 'findings' @> '[{"code": "experiment-not-prescribed"}]'::jsonb;
  prefix := 'eae/' || rule.name || '/' || NEW.agent_id::text || '/';
  IF NEW.experiment_id IS NOT NULL THEN
    SELECT * INTO experiment FROM public.experiments WHERE id = NEW.experiment_id;
    spec := experiment.specification::jsonb;
    prescribed := NOT coalesce(experiment.origin IS DISTINCT FROM 'platform'
       OR doc -> 'experiment' ->> 'specificationHash' IS DISTINCT FROM experiment.specification_hash
       OR experiment.slug IS DISTINCT FROM 'eae-' || left(rule.content_hash, 12) || '-agent-' || agent.ordinal::text
       OR coalesce(spec ->> 'seedNamespace', '') !~ ('^eae/' || rule.name || '/' || NEW.agent_id::text || '/[0-9a-f]{16}$')
       OR spec ->> 'methodology' IS DISTINCT FROM rule_content -> 'experiment' ->> 'methodology'
       OR spec ->> 'engineVersion' IS DISTINCT FROM rule_content -> 'experiment' ->> 'engineVersion'
       OR spec ->> 'purpose' IS DISTINCT FROM rule_content -> 'experiment' ->> 'purpose'
       OR spec -> 'runsPerMember' IS DISTINCT FROM rule_content -> 'experiment' -> 'runs'
       OR spec ->> 'resultFormat' IS DISTINCT FROM rule_content -> 'experiment' ->> 'resultFormat'
       OR spec -> 'evaluation' IS DISTINCT FROM 'null'::jsonb
       OR spec -> 'parameters' IS DISTINCT FROM rule_content -> 'experiment' -> 'parameters'
       OR jsonb_typeof(spec -> 'members') IS DISTINCT FROM 'array'
       OR jsonb_array_length(spec -> 'members') <> 1
       OR spec -> 'members' -> 0 ->> 'agentId' IS DISTINCT FROM NEW.agent_id::text
       OR spec -> 'members' -> 0 ->> 'strategyVersionId' IS DISTINCT FROM NEW.strategy_version_id::text
       OR NOT public.pin_matches_registry(spec -> 'members' -> 0), true);
    -- A rejection may name an experiment that is not the prescription, to say so, and only then.
    IF prescribed = claims_not_prescribed
       OR (NOT prescribed AND (NEW.decision <> 'evidence-rejected' OR jsonb_array_length(doc -> 'inputs') > 0)) THEN
      RAISE EXCEPTION 'an evaluation rests on the experiment its rule prescribes for its agent'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.decision <> 'not-evaluable' THEN
    SELECT count(*) INTO under_prefix FROM public.experiments
     WHERE left(specification::jsonb ->> 'seedNamespace', length(prefix)) = prefix;
    -- No experiment: none exists (insufficient evidence), or several (rejected as not prescribed).
    IF NOT ((NEW.decision = 'insufficient-evidence' AND under_prefix = 0 AND NOT claims_not_prescribed)
            OR (NEW.decision = 'evidence-rejected' AND under_prefix >= 2 AND claims_not_prescribed)) THEN
      RAISE EXCEPTION 'an evaluation names no experiment only when there is none, or several'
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
    SELECT * INTO verification FROM public.execution_attempts
     WHERE id = (item ->> 'verificationAttemptId')::uuid;
    IF verification.id IS NULL OR verification.role <> 'verification'
       OR verification.verifies_attempt_id IS DISTINCT FROM counted.id
       OR verification.status <> 'completed' OR verification.verification_outcome IS DISTINCT FROM 'matched'
       OR verification.result_hash IS DISTINCT FROM counted.result_hash
       OR verification.recorded_by IS NULL OR counted.recorded_by IS NULL
       OR verification.recorded_by = counted.recorded_by THEN
      RAISE EXCEPTION 'an evaluation cites only results matched by a verification another login recorded'
        USING ERRCODE = 'check_violation';
    END IF;
    -- The recorders, the result and the verification's outcome are the evidence chain's.
    IF NOT EXISTS (
         SELECT 1 FROM public.evidence_records e
          WHERE e.kind = 'attempt-started' AND e.attempt_id = counted.id
            AND e.payload::jsonb ->> 'recordedBy' = counted.recorded_by
       ) OR NOT EXISTS (
         SELECT 1 FROM public.evidence_records e
          WHERE e.kind = 'attempt-completed' AND e.attempt_id = counted.id
            AND e.payload::jsonb ->> 'resultHash' = counted.result_hash
       ) OR NOT EXISTS (
         SELECT 1 FROM public.evidence_records e
          WHERE e.kind = 'attempt-started' AND e.attempt_id = verification.id
            AND e.payload::jsonb ->> 'recordedBy' = verification.recorded_by
       ) OR NOT EXISTS (
         SELECT 1 FROM public.evidence_records e
          WHERE e.kind = 'attempt-completed' AND e.attempt_id = verification.id
            AND e.payload::jsonb ->> 'resultHash' = counted.result_hash
            AND e.payload::jsonb ->> 'verificationOutcome' = 'matched'
       ) THEN
      RAISE EXCEPTION 'an evaluation cites only results and verifications the evidence chain names, with their recorders'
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
  IF NEW.decision = 'insufficient-evidence' AND cited >= sample_runs THEN
    RAISE EXCEPTION 'a full sample is not insufficient evidence' USING ERRCODE = 'check_violation';
  END IF;
  -- Insufficient evidence leaves out no result that was eligible: counted, completed, matched by
  -- another login's verification and contradicted by none.
  IF NEW.decision = 'insufficient-evidence' AND NEW.experiment_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.execution_attempts c
     WHERE c.experiment_id = NEW.experiment_id AND c.role = 'counted' AND c.status = 'completed'
       AND c.unit_index < sample_runs
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(doc -> 'inputs') i WHERE i.value ->> 'attemptId' = c.id::text)
       AND EXISTS (SELECT 1 FROM public.execution_attempts v
                    WHERE v.verifies_attempt_id = c.id AND v.role = 'verification' AND v.status = 'completed'
                      AND v.verification_outcome = 'matched' AND v.result_hash = c.result_hash
                      AND v.recorded_by <> c.recorded_by)
       AND NOT EXISTS (SELECT 1 FROM public.execution_attempts v
                        WHERE v.verifies_attempt_id = c.id AND v.verification_outcome = 'mismatched')
  ) THEN
    RAISE EXCEPTION 'insufficient evidence leaves out no eligible result' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision IN ('evidence-rejected', 'not-evaluable') AND jsonb_array_length(doc -> 'findings') = 0 THEN
    RAISE EXCEPTION 'a rejection names its findings' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.decision IN ('eligible-for-review', 'retire', 'no-decision'))
     IS DISTINCT FROM (jsonb_typeof(doc -> 'statistics') = 'object') THEN
    RAISE EXCEPTION 'exactly a decision on a full sample carries statistics' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.decision NOT IN ('eligible-for-review', 'retire', 'no-decision') THEN
    RETURN NEW;
  END IF;
  IF cited <> sample_runs OR NEW.experiment_id IS NULL OR jsonb_array_length(doc -> 'findings') > 0 THEN
    RAISE EXCEPTION 'a decision rests on a full sample of eligible results, with no findings'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The statistics are the cited compact results' (to within their rounding), and
  -- the decision is the one the rule makes from the recorded statistics.
  stats := doc -> 'statistics';
  SELECT count(*) AS runs,
         bool_and(c ->> 'kind' = 'single-agent-run' AND c ->> 'format' = 'compact') AS compact,
         bool_and((c #>> '{summary,finalK}')::float8 > 0) AS all_k,
         bool_and((c #>> '{summary,finalKf}')::float8 > 0) AS all_kf,
         sum(CASE WHEN (c #>> '{summary,finalK}')::float8 > 0 THEN ln((c #>> '{summary,finalK}')::float8) END) AS sum_k,
         sum(CASE WHEN (c #>> '{summary,finalKf}')::float8 > 0 THEN ln((c #>> '{summary,finalKf}')::float8) END) AS sum_kf,
         count(*) FILTER (WHERE NOT (c #>> '{summary,finalK}')::float8 > 0) AS forfeited_k,
         count(*) FILTER (WHERE NOT (c #>> '{summary,finalKf}')::float8 > 0) AS forfeited_kf,
         count(*) FILTER (WHERE c #>> '{outcome,end,reason}' = 'loss-budget') AS breaches,
         count(*) FILTER (WHERE c #>> '{outcome,end,reason}' = 'failed') AS failed,
         avg((c #>> '{summary,finalTot}')::float8) AS mean_net,
         avg((c #>> '{summary,grossTot}')::float8) AS mean_gross,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY (c #>> '{summary,finalTot}')::float8) AS median_net,
         greatest(0, max((c #>> '{summary,maxDrawdown}')::float8)) AS worst,
         bool_and(abs((c #>> '{summary,grossTot}')::float8
                      - (c #>> '{summary,days}')::float8 * coalesce((spec #>> '{members,0,costPerYear}')::float8, 0) / sqrt(252)
                      - (c #>> '{summary,finalTot}')::float8)
                  <= 1e-6 * greatest(1, (c #>> '{summary,days}')::float8)) AS costed
    INTO tally
    FROM (
      SELECT r.content::jsonb AS c
        FROM jsonb_array_elements(doc -> 'inputs') i
        JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid
    ) results;
  IF coalesce(tally.runs <> sample_runs OR NOT tally.compact OR NOT tally.costed
     OR (stats ->> 'runs')::integer IS DISTINCT FROM sample_runs
     OR (stats ->> 'forfeitedK')::integer IS DISTINCT FROM tally.forfeited_k::integer
     OR (stats ->> 'forfeitedKf')::integer IS DISTINCT FROM tally.forfeited_kf::integer
     OR (stats ->> 'lossBudgetBreaches')::integer IS DISTINCT FROM tally.breaches::integer
     OR (stats ->> 'failedRuns')::integer IS DISTINCT FROM tally.failed::integer
     OR (tally.all_k AND (jsonb_typeof(stats -> 'sumLogK') IS DISTINCT FROM 'number'
         OR abs((stats ->> 'sumLogK')::float8 - tally.sum_k) > 1e-9 + 1e-12 * abs(tally.sum_k)))
     OR (NOT tally.all_k AND stats -> 'sumLogK' IS DISTINCT FROM 'null'::jsonb)
     OR (tally.all_kf AND (jsonb_typeof(stats -> 'sumLogKf') IS DISTINCT FROM 'number'
         OR abs((stats ->> 'sumLogKf')::float8 - tally.sum_kf) > 1e-9 + 1e-12 * abs(tally.sum_kf)))
     OR (NOT tally.all_kf AND stats -> 'sumLogKf' IS DISTINCT FROM 'null'::jsonb)
     OR abs((stats ->> 'meanNetPnl')::float8 - tally.mean_net) > 1e-9 + 1e-12 * abs(tally.mean_net)
     OR abs((stats ->> 'meanGrossPnl')::float8 - tally.mean_gross) > 1e-9 + 1e-12 * abs(tally.mean_gross)
     OR abs((stats ->> 'medianNetPnl')::float8 - tally.median_net) > 1e-9 + 1e-12 * abs(tally.median_net)
     OR abs((stats ->> 'worstDrawdown')::float8 - tally.worst) > 1e-9 + 1e-12 * abs(tally.worst), true) THEN
    RAISE EXCEPTION 'a decision''s statistics are its cited results''' USING ERRCODE = 'check_violation';
  END IF;
  IF (stats ->> 'lossBudgetBreaches')::integer >= (rule_content #>> '{lossBudget,retireAtBreaches}')::integer THEN
    expected_decision := 'retire';
    expected_reason := 'loss-budget-exhausted';
  ELSIF jsonb_typeof(stats -> 'sumLogKf') = 'number'
        AND (stats ->> 'sumLogKf')::float8 >= ln((rule_content #>> '{failure,eValue}')::float8) THEN
    expected_decision := 'retire';
    expected_reason := 'failed-evaluation';
  ELSIF jsonb_typeof(stats -> 'sumLogK') = 'number'
        AND (stats ->> 'sumLogK')::float8 >= ln((rule_content #>> '{qualification,eValue}')::float8)
        AND (stats ->> 'meanNetPnl')::float8 > 0 THEN
    expected_decision := 'eligible-for-review';
    expected_reason := NULL;
  ELSE
    expected_decision := 'no-decision';
    expected_reason := NULL;
  END IF;
  IF NEW.decision IS DISTINCT FROM expected_decision OR NEW.retirement_reason IS DISTINCT FROM expected_reason THEN
    RAISE EXCEPTION 'a decision is the one its rule makes from its statistics' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
