-- The M4 review's fixes to the mandate's integrity rules (docs/STATUS.md, M4):
-- 1. A validation counts each held-out question once against the baseline: its
--    baseline inputs are the baseline's every unit, once each, on exactly the
--    validator's questions; and the per-question figures are the results'.
-- 2. The limits counted in triggers (budgets, population, slots, decisions)
--    hold under concurrency only at read committed or serializable isolation,
--    where each count sees what concurrent transactions committed: a
--    repeatable-read transaction is refused them.
-- 3. A member's research is decided once, serialised on its row.
-- 4. A result whose verification found the source disagreeing with it, or its
--    record unable to re-derive it, is no evidence; a strategy so contradicted
--    is never selected, validated or varied.
-- 5. A method is explored once, by its definition, not only by its version;
--    definitions have exactly their keys.
-- 6. The thresholds apply to the mean the database recomputes.
-- 7. Research a mandate's end left unverified may be recorded as incomplete.
-- 8. The research- slugs name only the experiments of research mandates, as the
--    eae- slugs name only prescriptions (migration 0013).
CREATE FUNCTION require_current_snapshot() RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION 'a mandate''s limits are checked only at read committed or serializable isolation'
      USING ERRCODE = 'EI001';
  END IF;
END;
$$;
--> statement-breakpoint
-- Whether a member's research is contradicted: a counted result of its experiment that a
-- verification mismatched, found the source disagreeing with, or could not re-derive.
CREATE FUNCTION member_contradicted(member_id uuid) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.mandate_members m
      JOIN public.experiments e ON e.methodology = 'research-literature-v1'
       AND (e.specification::jsonb) #>> '{members,0,agentId}' = m.agent_id::text
       AND (e.specification::jsonb) #>> '{mandate,id}' = m.mandate_id::text
      JOIN public.execution_attempts c ON c.experiment_id = e.id AND c.role = 'counted'
      JOIN public.execution_attempts v ON v.verifies_attempt_id = c.id
     WHERE m.id = member_contradicted.member_id
       AND (v.verification_outcome = 'mismatched' OR v.error_code IN ('source-disagrees', 'replay-diverged')));
$$;
--> statement-breakpoint
-- Whether a cited research input is a completed counted result of the experiment's unit, matched
-- by a completed verification another login recorded, each recorder and outcome the evidence chain's,
-- and contradicted by no verification: none mismatched, none found the source disagreeing with
-- it or its record unable to re-derive it (M4 review, 0017).
CREATE OR REPLACE FUNCTION research_input_holds(item jsonb, experiment uuid) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  counted public.execution_attempts%ROWTYPE;
  verification public.execution_attempts%ROWTYPE;
BEGIN
  IF NOT public.has_exact_keys(item, ARRAY['attemptId', 'unitIndex', 'question', 'resultHash', 'verificationAttemptId']) THEN
    RETURN false;
  END IF;
  SELECT * INTO counted FROM public.execution_attempts WHERE id = (item ->> 'attemptId')::uuid;
  SELECT * INTO verification FROM public.execution_attempts WHERE id = (item ->> 'verificationAttemptId')::uuid;
  RETURN coalesce(
    counted.role = 'counted' AND counted.status = 'completed' AND counted.origin = 'platform'
    AND counted.experiment_id = experiment
    AND counted.unit_index = (item ->> 'unitIndex')::integer
    AND counted.result_hash = item ->> 'resultHash'
    AND EXISTS (SELECT 1 FROM public.execution_results r
                 WHERE r.attempt_id = counted.id AND r.content_hash = counted.result_hash
                   AND (r.content::jsonb) ->> 'question' = item ->> 'question')
    AND verification.role = 'verification' AND verification.verifies_attempt_id = counted.id
    AND verification.status = 'completed' AND verification.verification_outcome = 'matched'
    AND verification.result_hash = counted.result_hash
    AND counted.recorded_by IS NOT NULL AND verification.recorded_by IS NOT NULL
    AND verification.recorded_by <> counted.recorded_by
    AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-started' AND e.attempt_id = counted.id
                   AND e.payload::jsonb ->> 'recordedBy' = counted.recorded_by)
    AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-completed' AND e.attempt_id = counted.id
                   AND e.payload::jsonb ->> 'resultHash' = counted.result_hash)
    AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-started' AND e.attempt_id = verification.id
                   AND e.payload::jsonb ->> 'recordedBy' = verification.recorded_by)
    AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-completed' AND e.attempt_id = verification.id
                   AND e.payload::jsonb ->> 'resultHash' = counted.result_hash
                   AND e.payload::jsonb ->> 'verificationOutcome' = 'matched')
    AND NOT EXISTS (SELECT 1 FROM public.execution_attempts v
                     WHERE v.verifies_attempt_id = counted.id
                       AND (v.verification_outcome = 'mismatched'
                            OR v.error_code IN ('source-disagrees', 'replay-diverged'))),
    false);
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_research_evaluation() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  generated bigint;
  doc jsonb;
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  member public.mandate_members%ROWTYPE;
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  experiment public.experiments%ROWTYPE;
  baseline public.mandate_members%ROWTYPE;
  baseline_experiment public.experiments%ROWTYPE;
  spec jsonb;
  item jsonb;
  units integer;
  completed integer;
  tally record;
  wins integer;
  critical integer;
  explored integer;
  sufficient boolean;
  expected text;
  verified integer;
BEGIN
  IF NOT public.is_evaluator_login() THEN
    RAISE EXCEPTION 'only an evaluation login records a research evaluation' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.require_current_snapshot();
  BEGIN
    generated := currval(pg_get_serial_sequence('public.research_evaluations', 'sequence'));
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    generated := NULL;
  END;
  IF generated IS DISTINCT FROM NEW.sequence THEN
    RAISE EXCEPTION 'a research evaluation''s sequence is the database''s' USING ERRCODE = 'check_violation';
  END IF;
  NEW.evaluator := session_user;
  NEW.recorded_at := now();
  BEGIN
    doc := NEW.document::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a research evaluation''s document is JSON' USING ERRCODE = 'check_violation';
  END;
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id;
  content := mandate.content::jsonb;
  SELECT * INTO member FROM public.mandate_members WHERE id = NEW.member_id;
  SELECT * INTO agent FROM public.agents WHERE id = NEW.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = member.strategy_version_id;
  SELECT * INTO experiment FROM public.experiments WHERE id = NEW.experiment_id;
  spec := experiment.specification::jsonb;
  IF coalesce(NOT public.has_exact_keys(doc, ARRAY['kind', 'procedure', 'mandate', 'member', 'agent', 'experiment',
                      'phase', 'inputHash', 'inputs', 'baselineInputs', 'findings', 'metrics', 'decision', 'rationale'])
       OR doc ->> 'kind' <> 'research-evaluation' OR doc ->> 'procedure' <> 'eae-research-evidence-v1'
       OR doc #>> '{mandate,id}' <> mandate.id::text OR doc #>> '{mandate,contentHash}' <> mandate.content_hash
       OR member.mandate_id <> mandate.id OR member.agent_id <> NEW.agent_id OR member.role = 'baseline'
       OR doc #>> '{member,id}' <> member.id::text OR doc #>> '{member,role}' <> member.role
       OR (doc #>> '{member,generation}')::integer <> member.generation
       OR doc #>> '{agent,id}' <> agent.id::text OR doc #>> '{agent,slug}' <> agent.slug
       OR doc #>> '{agent,strategyVersionId}' <> version.id::text
       OR doc #>> '{agent,strategyContentHash}' <> version.content_hash
       OR doc #>> '{experiment,id}' <> experiment.id::text
       OR doc #>> '{experiment,specificationHash}' <> experiment.specification_hash
       OR experiment.methodology <> 'research-literature-v1' OR spec #>> '{mandate,id}' <> mandate.id::text
       OR spec #>> '{members,0,agentId}' <> agent.id::text
       OR doc ->> 'phase' <> NEW.phase OR spec ->> 'phase' <> NEW.phase
       OR doc ->> 'decision' <> NEW.decision OR doc ->> 'inputHash' <> NEW.input_hash
       OR (doc #>> '{metrics,meanPrecision}')::float8 IS DISTINCT FROM NEW.mean_precision
       OR jsonb_typeof(doc -> 'inputs') <> 'array' OR jsonb_typeof(doc -> 'baselineInputs') <> 'array'
       OR jsonb_typeof(doc -> 'findings') <> 'array', true) THEN
    RAISE EXCEPTION 'a research evaluation''s columns are its document''s, of its member''s research'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Serialised on the member: a concurrent evaluation of it waits, then sees this one's decision.
  PERFORM 1 FROM public.mandate_members WHERE id = NEW.member_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.research_evaluations
              WHERE member_id = NEW.member_id AND decision NOT IN ('incomplete', 'evidence-rejected')) THEN
    RAISE EXCEPTION 'a member''s research is decided once' USING ERRCODE = 'check_violation';
  END IF;
  units := experiment.unit_count;
  SELECT count(DISTINCT unit_index) INTO completed FROM public.execution_attempts
   WHERE experiment_id = experiment.id AND role = 'counted' AND status = 'completed';
  IF NEW.decision = 'incomplete' THEN
    -- Unfinished, or (the mandate having ended) never verified by another login.
    SELECT count(DISTINCT c.unit_index) INTO verified FROM public.execution_attempts c
     WHERE c.experiment_id = experiment.id AND c.role = 'counted' AND c.status = 'completed'
       AND EXISTS (SELECT 1 FROM public.execution_attempts v
                    WHERE v.verifies_attempt_id = c.id AND v.verification_outcome = 'matched'
                      AND v.recorded_by IS DISTINCT FROM c.recorded_by);
    IF completed >= units AND (public.mandate_in_force(mandate) OR verified >= units) THEN
      RAISE EXCEPTION 'completed research is not incomplete' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.decision = 'evidence-rejected' THEN
    IF jsonb_array_length(doc -> 'findings') = 0 THEN
      RAISE EXCEPTION 'a rejection names its findings' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- A decision rests on every unit's counted result, each verified by another login.
  FOR item IN SELECT value FROM jsonb_array_elements(doc -> 'inputs') LOOP
    IF NOT public.research_input_holds(item, experiment.id) THEN
      RAISE EXCEPTION 'a research evaluation cites only counted results another login verified'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF coalesce(jsonb_array_length(doc -> 'findings') > 0
       OR jsonb_array_length(doc -> 'inputs') <> units
       OR (SELECT count(DISTINCT (value ->> 'unitIndex')) FROM jsonb_array_elements(doc -> 'inputs')) <> units, true) THEN
    RAISE EXCEPTION 'a research decision cites every unit once, with no findings' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(jsonb_array_length(c -> 'passages')), 0) AS passages,
         coalesce(sum((c #>> '{metrics,considered}')::integer), 0) AS works,
         avg((c #>> '{metrics,precision}')::float8) AS mean
    INTO tally
    FROM (SELECT r.content::jsonb AS c FROM jsonb_array_elements(doc -> 'inputs') i
            JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid) results;
  IF coalesce((doc #>> '{metrics,passages}')::integer <> tally.passages
       OR (doc #>> '{metrics,works}')::integer <> tally.works
       OR abs((doc #>> '{metrics,meanPrecision}')::float8 - tally.mean) > 1e-9
       OR (doc #>> '{metrics,units}')::integer <> units
       OR (doc #>> '{metrics,verified}')::integer <> units, true) THEN
    RAISE EXCEPTION 'a research evaluation''s metrics are its cited results''' USING ERRCODE = 'check_violation';
  END IF;
  sufficient := tally.passages >= (content #>> '{evaluation,minimumPassages}')::integer
    AND tally.works >= (content #>> '{evaluation,minimumWorks}')::integer;
  IF NEW.phase = 'exploration' THEN
    expected := CASE WHEN NOT sufficient THEN 'insufficient-evidence'
                     WHEN tally.mean >= (content #>> '{evaluation,objective,threshold}')::float8
                       THEN 'eligible-for-investigation'
                     ELSE 'objective-not-met' END;
    IF jsonb_array_length(doc -> 'baselineInputs') <> 0 OR doc #> '{metrics,wins}' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'an exploration is not compared with the baseline' USING ERRCODE = 'check_violation';
    END IF;
    -- Question by question: each its own result's precision, and no baseline's.
    IF coalesce(jsonb_array_length(doc #> '{metrics,perQuestion}') <> units OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(doc #> '{metrics,perQuestion}') pq
          WHERE pq.value -> 'baselinePrecision' <> 'null'::jsonb OR NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(doc -> 'inputs') i
              JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid
             WHERE (r.content::jsonb) ->> 'question' = pq.value ->> 'question'
               AND abs(((r.content::jsonb) #>> '{metrics,precision}')::float8 - (pq.value ->> 'precision')::float8) < 1e-9)), true) THEN
      RAISE EXCEPTION 'an evaluation''s questions are its results''' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    -- A validation: the baseline's verified results on the same held-out questions.
    SELECT * INTO baseline FROM public.mandate_members WHERE mandate_id = mandate.id AND role = 'baseline';
    SELECT * INTO baseline_experiment FROM public.experiments e
     WHERE e.methodology = 'research-literature-v1' AND (e.specification::jsonb) #>> '{members,0,agentId}' = baseline.agent_id::text;
    IF baseline.id IS NULL OR baseline_experiment.id IS NULL
       OR jsonb_array_length(doc -> 'baselineInputs') <> baseline_experiment.unit_count THEN
      RAISE EXCEPTION 'a validation compares with the baseline''s every held-out result' USING ERRCODE = 'check_violation';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(doc -> 'baselineInputs') LOOP
      IF NOT public.research_input_holds(item, baseline_experiment.id) THEN
        RAISE EXCEPTION 'a validation cites only baseline results another login verified'
          USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
    -- Every baseline unit once, on exactly the validator's questions (M4 review, 0017): no
    -- baseline result can be counted against twice.
    IF coalesce((SELECT count(DISTINCT value ->> 'unitIndex') FROM jsonb_array_elements(doc -> 'baselineInputs'))
                  <> baseline_experiment.unit_count
       OR (SELECT array_agg(value ->> 'question' ORDER BY value ->> 'question') FROM jsonb_array_elements(doc -> 'baselineInputs'))
          IS DISTINCT FROM (SELECT array_agg(value ->> 'question' ORDER BY value ->> 'question') FROM jsonb_array_elements(doc -> 'inputs')), true) THEN
      RAISE EXCEPTION 'a validation compares each held-out question once with the baseline''s'
        USING ERRCODE = 'check_violation';
    END IF;
    IF coalesce(jsonb_array_length(doc #> '{metrics,perQuestion}') <> units OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(doc #> '{metrics,perQuestion}') pq
          WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(doc -> 'inputs') i
              JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid
             WHERE (r.content::jsonb) ->> 'question' = pq.value ->> 'question'
               AND abs(((r.content::jsonb) #>> '{metrics,precision}')::float8 - (pq.value ->> 'precision')::float8) < 1e-9)
             OR NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(doc -> 'baselineInputs') i
              JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid
             WHERE (r.content::jsonb) ->> 'question' = pq.value ->> 'question'
               AND abs(((r.content::jsonb) #>> '{metrics,precision}')::float8 - (pq.value ->> 'baselinePrecision')::float8) < 1e-9)), true) THEN
      RAISE EXCEPTION 'an evaluation''s questions are its results''' USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO wins
      FROM (SELECT r.content::jsonb AS c FROM jsonb_array_elements(doc -> 'inputs') i
              JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid) own
      JOIN (SELECT r.content::jsonb AS c FROM jsonb_array_elements(doc -> 'baselineInputs') i
              JOIN public.execution_results r ON r.attempt_id = (i.value ->> 'attemptId')::uuid) base
        ON own.c ->> 'question' = base.c ->> 'question'
     WHERE (own.c #>> '{metrics,precision}')::float8 > (base.c #>> '{metrics,precision}')::float8;
    critical := (content #>> '{evaluation,validation,criticalWins}')::integer;
    IF coalesce((doc #>> '{metrics,wins}')::integer <> wins OR (doc #>> '{metrics,criticalWins}')::integer <> critical, true) THEN
      RAISE EXCEPTION 'a validation''s wins are its results'' against the baseline''s' USING ERRCODE = 'check_violation';
    END IF;
    expected := CASE WHEN NOT sufficient THEN 'insufficient-evidence'
                     WHEN tally.mean >= (content #>> '{evaluation,objective,threshold}')::float8
                          AND wins >= critical THEN 'validated'
                     ELSE 'validation-failed' END;
  END IF;
  IF NEW.decision <> expected THEN
    RAISE EXCEPTION 'a research decision is the one the mandate''s thresholds make from its results'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The multiplicity record: strategies explored so far, this one included.
  SELECT count(DISTINCT m.strategy_version_id) INTO explored
    FROM public.mandate_members m
   WHERE m.mandate_id = mandate.id AND m.role = 'explorer'
     AND (EXISTS (SELECT 1 FROM public.research_evaluations r WHERE r.member_id = m.id AND r.phase = 'exploration')
          OR (NEW.phase = 'exploration' AND m.id = NEW.member_id));
  IF coalesce((doc #>> '{metrics,explored}')::integer <> explored
       OR (doc #>> '{metrics,validationSlots}')::integer <> (content #>> '{evaluation,validation,maxValidations}')::integer, true) THEN
    RAISE EXCEPTION 'a research evaluation records how many strategies the mandate explored' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_provider_call() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  attempt public.execution_attempts%ROWTYPE;
  experiment public.experiments%ROWTYPE;
  mandate public.research_mandates%ROWTYPE;
  member public.mandate_members%ROWTYPE;
  content jsonb;
  price float8;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'provider calls are never deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'reserved' OR NEW.status NOT IN ('completed', 'failed') THEN
      RAISE EXCEPTION 'a reserved call is completed or failed, once' USING ERRCODE = 'restrict_violation';
    END IF;
    IF session_user::text <> OLD.recorded_by THEN
      RAISE EXCEPTION 'a call is completed by the login that reserved it' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.id <> OLD.id OR NEW.mandate_id <> OLD.mandate_id OR NEW.member_id <> OLD.member_id
       OR NEW.experiment_id <> OLD.experiment_id OR NEW.attempt_id <> OLD.attempt_id
       OR NEW.sequence <> OLD.sequence OR NEW.provider <> OLD.provider OR NEW.request <> OLD.request
       OR NEW.cost_usd <> OLD.cost_usd OR NEW.recorded_by <> OLD.recorded_by OR NEW.reserved_at <> OLD.reserved_at THEN
      RAISE EXCEPTION 'a call''s identity and cost are immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.status = 'completed' AND (NEW.http_status IS NULL OR NEW.response IS NULL
         OR NEW.bytes IS DISTINCT FROM octet_length(NEW.response)) THEN
      RAISE EXCEPTION 'a completed call records its response' USING ERRCODE = 'check_violation';
    END IF;
    NEW.completed_at := now();
    RETURN NEW;
  END IF;
  PERFORM public.require_current_snapshot();
  NEW.recorded_by := session_user;
  NEW.reserved_at := now();
  IF NEW.status <> 'reserved' OR NEW.response IS NOT NULL OR NEW.response_hash IS NOT NULL
     OR NEW.http_status IS NOT NULL OR NEW.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a call is reserved before it is made' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO attempt FROM public.execution_attempts WHERE id = NEW.attempt_id FOR UPDATE;
  SELECT * INTO experiment FROM public.experiments WHERE id = attempt.experiment_id;
  SELECT * INTO member FROM public.mandate_members WHERE id = NEW.member_id;
  IF coalesce(attempt.id IS NULL OR attempt.status <> 'running' OR attempt.recorded_by IS DISTINCT FROM session_user::text
       OR attempt.experiment_id <> NEW.experiment_id OR experiment.methodology <> 'research-literature-v1'
       OR (experiment.specification::jsonb) #>> '{mandate,id}' IS DISTINCT FROM NEW.mandate_id::text
       OR member.mandate_id <> NEW.mandate_id OR member.agent_id IS DISTINCT FROM attempt.agent_id
       OR (experiment.specification::jsonb) #>> '{members,0,agentId}' IS DISTINCT FROM member.agent_id::text
       OR NEW.sequence IS DISTINCT FROM (SELECT count(*) FROM public.provider_calls WHERE attempt_id = NEW.attempt_id), true) THEN
    RAISE EXCEPTION 'a call is made by the login running its research attempt, in order'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Every reservation of a mandate is serialised on its row: its budget holds under concurrency.
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  IF NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'calls are made only under a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  content := mandate.content::jsonb;
  SELECT (p ->> 'pricePerCallUsd')::float8 INTO price FROM jsonb_array_elements(content -> 'providers') p
   WHERE p ->> 'name' = NEW.provider;
  IF price IS NULL THEN
    RAISE EXCEPTION 'calls are made only to the mandate''s providers' USING ERRCODE = 'check_violation';
  END IF;
  NEW.cost_usd := price;
  IF (SELECT count(*) FROM public.provider_calls WHERE mandate_id = NEW.mandate_id) + 1
       > (content #>> '{budget,totalCalls}')::integer
     OR (SELECT count(*) FROM public.provider_calls WHERE member_id = NEW.member_id) + 1
       > (content #>> '{budget,perAgentCalls}')::integer
     OR (SELECT count(*) FROM public.provider_calls c JOIN public.mandate_members m ON m.id = c.member_id
          WHERE c.mandate_id = NEW.mandate_id AND m.generation = member.generation) + 1
       > (content #>> '{budget,perGenerationCalls}')::integer
     OR coalesce((SELECT sum(cost_usd) FROM public.provider_calls WHERE mandate_id = NEW.mandate_id), 0) + price
       > (content #>> '{budget,maxCostUsd}')::float8 THEN
    RAISE EXCEPTION 'the mandate''s budget is exhausted' USING ERRCODE = 'EB001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_mandate_member() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  parameters jsonb;
  parent public.mandate_members%ROWTYPE;
  key text;
BEGIN
  PERFORM public.require_current_snapshot();
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  IF mandate.id IS NULL OR NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'agents join only a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  content := mandate.content::jsonb;
  NEW.created_by := session_user;
  NEW.created_at := now();
  SELECT * INTO agent FROM public.agents WHERE id = NEW.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = NEW.strategy_version_id;
  parameters := version.definition -> 'parameters';
  IF coalesce(agent.id IS NULL OR agent.strategy_version_id IS DISTINCT FROM NEW.strategy_version_id
       OR agent.created_at < mandate.activated_at OR agent.status NOT IN ('registered', 'researching')
       OR agent.created_by IS DISTINCT FROM mandate.supervisor_id
       OR version.kind IS DISTINCT FROM 'literature-search-v1'
       OR NOT public.has_exact_keys(version.definition, ARRAY['kind', 'parameters'])
       OR NOT public.has_exact_keys(parameters, ARRAY['provider', 'terms', 'field', 'fromYear', 'articlesOnly', 'sort',
                                                       'resultsPerQuestion', 'lexicon'])
       OR NOT ((content #> '{methods,kinds}') ? version.kind), true) THEN
    RAISE EXCEPTION 'a member is a new agent, created for the mandate, of one of its kinds of method'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.parent_member_id IS NOT NULL THEN
    SELECT * INTO parent FROM public.mandate_members WHERE id = NEW.parent_member_id;
  END IF;
  IF NEW.role = 'baseline' THEN
    IF coalesce(NEW.parent_member_id IS NOT NULL OR NEW.generation <> 0
         OR parameters IS DISTINCT FROM content #> '{methods,baseline}'
         OR EXISTS (SELECT 1 FROM public.mandate_members WHERE mandate_id = NEW.mandate_id AND role = 'baseline'), true) THEN
      RAISE EXCEPTION 'a mandate has one baseline, with the mandate''s baseline method'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- Explorers and validators use a method of the mandate's space.
  FOREACH key IN ARRAY ARRAY['provider', 'terms', 'field', 'fromYear', 'articlesOnly', 'sort',
                              'resultsPerQuestion', 'lexicon'] LOOP
    IF coalesce(NOT ((content #> ARRAY['methods', 'space', key]) @> jsonb_build_array(parameters -> key)), true) THEN
      RAISE EXCEPTION 'a member''s method is one of the mandate''s space' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF NEW.role = 'validator' THEN
    IF coalesce(parent.id IS NULL OR parent.mandate_id <> NEW.mandate_id OR parent.role <> 'explorer'
         OR parent.strategy_version_id <> NEW.strategy_version_id OR NEW.generation <> parent.generation
         OR public.member_decision(parent.id) IS DISTINCT FROM 'eligible-for-investigation'
         OR public.member_contradicted(parent.id)
         OR NOT EXISTS (SELECT 1 FROM public.mandate_events e
                         WHERE e.mandate_id = NEW.mandate_id AND e.member_id = parent.id
                           AND e.kind = 'selected-for-validation')
         OR EXISTS (SELECT 1 FROM public.mandate_members WHERE parent_member_id = parent.id AND role = 'validator')
         OR (SELECT count(*) FROM public.mandate_members WHERE mandate_id = NEW.mandate_id AND role = 'validator')
            >= (content #>> '{evaluation,validation,maxValidations}')::integer, true) THEN
      RAISE EXCEPTION 'a validator validates one strategy selected for validation, within the mandate''s slots'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- Explorers: the mandate's population, agent and generation limits, and no strategy twice.
  IF coalesce(NEW.generation >= (content #>> '{population,maxGenerations}')::integer
       OR NEW.generation > coalesce((SELECT max(generation) + 1 FROM public.mandate_members
                                     WHERE mandate_id = NEW.mandate_id AND role = 'explorer'), 0)
       OR (SELECT count(*) FROM public.mandate_members WHERE mandate_id = NEW.mandate_id AND role = 'explorer')
          >= (content #>> '{population,maxAgents}')::integer
       OR (SELECT count(*) FROM public.mandate_members m JOIN public.agents a ON a.id = m.agent_id
            WHERE m.mandate_id = NEW.mandate_id AND m.role = 'explorer' AND a.status <> 'retired'
              AND coalesce(public.member_decision(m.id), 'incomplete') IN ('incomplete', 'evidence-rejected'))
          >= (content #>> '{population,maxActive}')::integer
       OR EXISTS (SELECT 1 FROM public.mandate_members m JOIN public.strategy_versions v ON v.id = m.strategy_version_id
                   WHERE m.mandate_id = NEW.mandate_id AND m.role = 'explorer'
                     AND (m.strategy_version_id = NEW.strategy_version_id OR v.definition = version.definition)), true) THEN
    RAISE EXCEPTION 'the mandate''s population, agent and generation limits hold, and no strategy is explored twice'
      USING ERRCODE = 'EP001';
  END IF;
  IF NEW.generation = 0 AND NEW.parent_member_id IS NOT NULL THEN
    RAISE EXCEPTION 'the first generation has no parents' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.parent_member_id IS NOT NULL AND coalesce(
       parent.mandate_id <> NEW.mandate_id OR parent.role <> 'explorer' OR parent.generation <> NEW.generation - 1
       OR public.member_decision(parent.id) IS DISTINCT FROM 'eligible-for-investigation'
       OR public.member_contradicted(parent.id)
       OR NOT EXISTS (SELECT 1 FROM public.mandate_events e
                       WHERE e.mandate_id = NEW.mandate_id AND e.member_id = parent.id
                         AND e.kind = 'selected-for-variation'), true) THEN
    RAISE EXCEPTION 'a variation descends from a strategy eligible for investigation, selected for variation'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_mandate_event() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  member public.mandate_members%ROWTYPE;
  explored integer;
  selected integer;
BEGIN
  NEW.recorded_at := now();
  -- Lifecycle and membership events are the database's own: written only by its triggers on
  -- research_mandates and mandate_members, never by a statement of a client (whose insert is at
  -- trigger depth 1; current_user would not tell, as this function runs as its owner).
  IF NEW.kind NOT IN ('selected-for-validation', 'selected-for-variation', 'attention-required') THEN
    IF pg_catalog.pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'the database records a mandate''s lifecycle and membership events'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  NEW.recorded_by := session_user;
  PERFORM public.require_current_snapshot();
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  IF NEW.kind = 'attention-required' THEN
    IF mandate.id IS NULL OR jsonb_typeof(NEW.details -> 'reason') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'attention is required of a mandate, for a stated reason' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO member FROM public.mandate_members WHERE id = NEW.member_id;
  IF coalesce(mandate.id IS NULL OR NOT public.mandate_in_force(mandate) OR member.mandate_id <> NEW.mandate_id
       OR member.role <> 'explorer'
       OR public.member_decision(member.id) IS DISTINCT FROM 'eligible-for-investigation'
       OR public.member_contradicted(member.id)
       OR EXISTS (SELECT 1 FROM public.mandate_events e
                   WHERE e.mandate_id = NEW.mandate_id AND e.member_id = NEW.member_id AND e.kind = NEW.kind), true) THEN
    RAISE EXCEPTION 'a strategy is selected once, while the mandate is in force, only if eligible for investigation'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The selection history records how many strategies had been explored, whatever the caller says.
  SELECT count(DISTINCT m.strategy_version_id) INTO explored
    FROM public.research_evaluations r JOIN public.mandate_members m ON m.id = r.member_id
   WHERE r.mandate_id = NEW.mandate_id AND r.phase = 'exploration';
  SELECT count(*) INTO selected FROM public.mandate_events
   WHERE mandate_id = NEW.mandate_id AND kind = NEW.kind;
  IF NEW.kind = 'selected-for-validation'
     AND selected >= ((mandate.content::jsonb) #>> '{evaluation,validation,maxValidations}')::integer THEN
    RAISE EXCEPTION 'the mandate''s validation slots are taken' USING ERRCODE = 'EP001';
  END IF;
  NEW.details := jsonb_build_object('explored', explored, 'selection', selected + 1,
    'strategyVersionId', member.strategy_version_id);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- A research experiment's slug is the one its mandate and agent determine (migration 0016); no
-- other experiment takes one, so none can stand in the way of a mandate's loop.
CREATE FUNCTION reserve_research_slugs() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.slug LIKE 'research-%' AND NEW.methodology IS DISTINCT FROM 'research-literature-v1' THEN
    RAISE EXCEPTION 'research- slugs name only the experiments of research mandates'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER experiments_reserve_research_slugs BEFORE INSERT ON experiments
  FOR EACH ROW EXECUTE FUNCTION reserve_research_slugs();
