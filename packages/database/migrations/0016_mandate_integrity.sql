-- Research mandates and the autonomous research loop (M4;
-- docs/DATABASE_SCHEMA.md, "Research mandates"). The database's own
-- guarantees, whatever the loop's code does:
-- 1. A mandate is registered and activated by the tables' owner only, and its
--    content never changes; a change is a new version. Anyone the loop runs
--    as may only pause it or end it (complete, exhaust, expire, terminate);
--    only the owner resumes it. An ended mandate never changes.
-- 2. A mandate's members are the agents the loop created under it: only
--    while it is active and unexpired; within its population (explorers not
--    retired and not yet decided), agent and generation limits; with strategies of its method space, none twice; a
--    variation only of a strategy eligible for investigation and selected for
--    variation; a validator only of one selected for validation, within the
--    mandate's validation slots; one baseline, with the mandate's baseline.
-- 3. Every provider call is reserved against the mandate's budget before it
--    is made (in all, per agent, per generation, and in money), only by the
--    worker login running the attempt, only while the mandate is active and
--    unexpired, at the mandate's price; then completed once with the
--    response, which joins the evidence chain.
-- 4. A research experiment is its member's: the mandate's exact questions
--    for the member's phase, its pinned strategy as the registry holds it,
--    one per member.
-- 5. A research evaluation is recorded by an evaluation login only, cites
--    every unit's counted result matched by another login's verification, and
--    decides what the mandate's thresholds decide from those results, which
--    the database recomputes. Its retirements are its own agent's.
-- 6. The selection history (selected for validation or variation) is
--    append-only, and records how many strategies had been explored.
-- No status, role or route grants trading, capital or promotion (V8, V12).
CREATE FUNCTION is_table_owner() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT pg_catalog.pg_has_role(session_user,
    (SELECT relowner FROM pg_catalog.pg_class WHERE oid = 'public.research_mandates'::regclass), 'USAGE');
$$;
--> statement-breakpoint
CREATE FUNCTION check_research_mandate() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  content jsonb;
  previous public.research_mandates%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'mandates are never deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_table_owner() THEN
      RAISE EXCEPTION 'only the owner registers a mandate' USING ERRCODE = 'insufficient_privilege';
    END IF;
    BEGIN
      content := NEW.content::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'a mandate is JSON' USING ERRCODE = 'check_violation';
    END;
    IF jsonb_typeof(content) IS DISTINCT FROM 'object' OR content ->> 'name' IS DISTINCT FROM NEW.name
       OR NEW.version IS DISTINCT FROM (regexp_match(NEW.name, '-v([0-9]+)$'))[1]::integer
       OR NEW.status <> 'registered' THEN
      RAISE EXCEPTION 'a mandate is registered with its content''s name and version, as registered'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.supersedes IS NOT NULL THEN
      SELECT * INTO previous FROM public.research_mandates WHERE id = NEW.supersedes;
      IF previous.id IS NULL OR previous.version >= NEW.version
         OR regexp_replace(previous.name, '-v[0-9]+$', '') <> regexp_replace(NEW.name, '-v[0-9]+$', '') THEN
        RAISE EXCEPTION 'a new version supersedes an earlier version of the same mandate'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.supervisor_id AND u.status = 'active') THEN
      RAISE EXCEPTION 'a mandate acts for an active supervisor' USING ERRCODE = 'check_violation';
    END IF;
    NEW.registered_by := session_user;
    NEW.registered_at := now();
    NEW.activated_by := NULL;
    NEW.activated_at := NULL;
    NEW.expires_at := NULL;
    NEW.ended_at := NULL;
    NEW.end_reason := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.name IS DISTINCT FROM OLD.name OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.supersedes IS DISTINCT FROM OLD.supersedes OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.content_hash IS DISTINCT FROM OLD.content_hash OR NEW.registered_by IS DISTINCT FROM OLD.registered_by
     OR NEW.registered_at IS DISTINCT FROM OLD.registered_at OR NEW.supervisor_id IS DISTINCT FROM OLD.supervisor_id THEN
    RAISE EXCEPTION 'a mandate''s content never changes: a change is a new version'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('completed', 'exhausted', 'expired', 'terminated') THEN
    RAISE EXCEPTION 'an ended mandate never changes' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = OLD.status THEN
    IF NEW.activated_by IS DISTINCT FROM OLD.activated_by OR NEW.activated_at IS DISTINCT FROM OLD.activated_at
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.ended_at IS DISTINCT FROM OLD.ended_at
       OR NEW.end_reason IS DISTINCT FROM OLD.end_reason THEN
      RAISE EXCEPTION 'a mandate changes only by changing its state' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = 'active' THEN
    -- Activating and resuming grant authority: the owner's alone.
    IF NOT public.is_table_owner() THEN
      RAISE EXCEPTION 'only the owner activates or resumes a mandate' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.status = 'registered' THEN
      IF EXISTS (
        SELECT 1 FROM public.research_mandates m
         WHERE m.id <> NEW.id AND m.status IN ('active', 'paused')
           AND regexp_replace(m.name, '-v[0-9]+$', '') = regexp_replace(NEW.name, '-v[0-9]+$', '')
      ) THEN
        RAISE EXCEPTION 'one version of a mandate is in force at a time' USING ERRCODE = 'check_violation';
      END IF;
      NEW.activated_by := session_user;
      NEW.activated_at := now();
      NEW.expires_at := now() + make_interval(secs => ((NEW.content::jsonb) #>> '{duration,hours}')::float8 * 3600);
      NEW.ended_at := NULL;
      NEW.end_reason := NULL;
    ELSIF OLD.status = 'paused' THEN
      NEW.activated_by := OLD.activated_by;
      NEW.activated_at := OLD.activated_at;
      NEW.expires_at := OLD.expires_at;
      NEW.ended_at := NULL;
      NEW.end_reason := NULL;
    ELSE
      RAISE EXCEPTION 'a mandate is activated once' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'registered' AND NEW.status <> 'terminated' THEN
    RAISE EXCEPTION 'a registered mandate is activated or terminated' USING ERRCODE = 'check_violation';
  END IF;
  -- Pausing and ending only reduce authority.
  NEW.activated_by := OLD.activated_by;
  NEW.activated_at := OLD.activated_at;
  NEW.expires_at := OLD.expires_at;
  IF NEW.status = 'paused' THEN
    IF OLD.status <> 'active' THEN
      RAISE EXCEPTION 'only an active mandate is paused' USING ERRCODE = 'check_violation';
    END IF;
    NEW.ended_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.status = 'expired' AND (OLD.expires_at IS NULL OR now() < OLD.expires_at) THEN
    RAISE EXCEPTION 'a mandate expires at its expiry' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.end_reason IS NULL THEN
    RAISE EXCEPTION 'an ended mandate states why' USING ERRCODE = 'check_violation';
  END IF;
  NEW.ended_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER research_mandates_check BEFORE INSERT OR UPDATE OR DELETE ON research_mandates
  FOR EACH ROW EXECUTE FUNCTION check_research_mandate();
--> statement-breakpoint
CREATE TRIGGER research_mandates_check_truncate BEFORE TRUNCATE ON research_mandates
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION record_mandate_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  kind text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    kind := 'registered';
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    kind := CASE WHEN NEW.status = 'active' AND OLD.status = 'paused' THEN 'resumed'
                 WHEN NEW.status = 'active' THEN 'activated' ELSE NEW.status END;
  ELSE
    RETURN NULL;
  END IF;
  PERFORM public.append_evidence('mandate-' || kind, NULL, NULL,
    jsonb_build_object('mandateId', NEW.id, 'name', NEW.name, 'contentHash', NEW.content_hash,
      'status', NEW.status, 'by', session_user, 'expiresAt', NEW.expires_at, 'reason', NEW.end_reason)::text);
  INSERT INTO public.mandate_events (mandate_id, kind, member_id, details, recorded_by)
    VALUES (NEW.id, kind, NULL,
      jsonb_build_object('status', NEW.status, 'expiresAt', NEW.expires_at, 'reason', NEW.end_reason), session_user);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER research_mandates_evidence AFTER INSERT OR UPDATE OF status ON research_mandates
  FOR EACH ROW EXECUTE FUNCTION record_mandate_evidence();
--> statement-breakpoint
-- Whether a mandate is in force: active and unexpired.
CREATE FUNCTION mandate_in_force(mandate public.research_mandates) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT mandate.status = 'active' AND mandate.expires_at IS NOT NULL AND now() < mandate.expires_at;
$$;
--> statement-breakpoint
-- A member's latest research evaluation decision, if it has one.
CREATE FUNCTION member_decision(member_id uuid) RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT decision FROM public.research_evaluations WHERE research_evaluations.member_id = member_decision.member_id
   ORDER BY sequence DESC LIMIT 1;
$$;
--> statement-breakpoint
CREATE FUNCTION check_mandate_member() RETURNS trigger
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
       OR EXISTS (SELECT 1 FROM public.mandate_members
                   WHERE mandate_id = NEW.mandate_id AND role = 'explorer' AND strategy_version_id = NEW.strategy_version_id), true) THEN
    RAISE EXCEPTION 'the mandate''s population, agent and generation limits hold, and no strategy is explored twice'
      USING ERRCODE = 'EP001';
  END IF;
  IF NEW.generation = 0 AND NEW.parent_member_id IS NOT NULL THEN
    RAISE EXCEPTION 'the first generation has no parents' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.parent_member_id IS NOT NULL AND coalesce(
       parent.mandate_id <> NEW.mandate_id OR parent.role <> 'explorer' OR parent.generation <> NEW.generation - 1
       OR public.member_decision(parent.id) IS DISTINCT FROM 'eligible-for-investigation'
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
CREATE TRIGGER mandate_members_check BEFORE INSERT ON mandate_members
  FOR EACH ROW EXECUTE FUNCTION check_mandate_member();
--> statement-breakpoint
CREATE TRIGGER mandate_members_append_only BEFORE UPDATE OR DELETE ON mandate_members
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER mandate_members_append_only_truncate BEFORE TRUNCATE ON mandate_members
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION record_member_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('mandate-member-added', NULL, NULL,
    jsonb_build_object('memberId', NEW.id, 'mandateId', NEW.mandate_id, 'agentId', NEW.agent_id,
      'role', NEW.role, 'generation', NEW.generation, 'parentMemberId', NEW.parent_member_id,
      'strategyVersionId', NEW.strategy_version_id, 'by', NEW.created_by)::text);
  INSERT INTO public.mandate_events (mandate_id, kind, member_id, details, recorded_by)
    VALUES (NEW.mandate_id, 'member-added', NEW.id,
      jsonb_build_object('role', NEW.role, 'generation', NEW.generation, 'parentMemberId', NEW.parent_member_id),
      NEW.created_by);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mandate_members_evidence AFTER INSERT ON mandate_members
  FOR EACH ROW EXECUTE FUNCTION record_member_evidence();
--> statement-breakpoint
CREATE FUNCTION check_mandate_event() RETURNS trigger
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
CREATE TRIGGER mandate_events_check BEFORE INSERT ON mandate_events
  FOR EACH ROW EXECUTE FUNCTION check_mandate_event();
--> statement-breakpoint
CREATE TRIGGER mandate_events_append_only BEFORE UPDATE OR DELETE ON mandate_events
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER mandate_events_append_only_truncate BEFORE TRUNCATE ON mandate_events
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION record_selection_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.kind IN ('selected-for-validation', 'selected-for-variation', 'attention-required') THEN
    PERFORM public.append_evidence('mandate-' || NEW.kind, NULL, NULL,
      jsonb_build_object('mandateId', NEW.mandate_id, 'memberId', NEW.member_id, 'sequence', NEW.sequence,
        'details', NEW.details, 'by', NEW.recorded_by)::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mandate_events_evidence AFTER INSERT ON mandate_events
  FOR EACH ROW EXECUTE FUNCTION record_selection_evidence();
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
            WHEN 'research-literature-v1' THEN jsonb_array_length(spec -> 'questions') * jsonb_array_length(spec -> 'members')
          END, true) THEN
    RAISE EXCEPTION 'an experiment''s columns are its specification''s' USING ERRCODE = 'check_violation';
  END IF;
  -- Literature research is checked against its mandate (check_research_experiment).
  IF spec ->> 'methodology' = 'research-literature-v1' THEN
    RETURN NEW;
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
CREATE FUNCTION check_research_experiment() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  spec jsonb;
  mandate public.research_mandates%ROWTYPE;
  member public.mandate_members%ROWTYPE;
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  pin jsonb;
BEGIN
  IF NEW.origin <> 'platform' OR NEW.methodology <> 'research-literature-v1' THEN
    RETURN NEW;
  END IF;
  spec := NEW.specification::jsonb;
  SELECT * INTO mandate FROM public.research_mandates WHERE id = (spec #>> '{mandate,id}')::uuid;
  IF mandate.id IS NULL OR NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'research runs only under a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  pin := spec #> '{members,0}';
  SELECT * INTO member FROM public.mandate_members
   WHERE mandate_id = mandate.id AND agent_id = (pin ->> 'agentId')::uuid;
  SELECT * INTO agent FROM public.agents WHERE id = member.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = member.strategy_version_id;
  IF coalesce(spec #>> '{mandate,contentHash}' IS DISTINCT FROM mandate.content_hash
       OR jsonb_array_length(spec -> 'members') <> 1 OR member.id IS NULL
       OR spec ->> 'engineVersion' IS DISTINCT FROM 'eae-research-1'
       OR spec -> 'evaluation' IS DISTINCT FROM 'null'::jsonb
       OR pin ->> 'agentSlug' IS DISTINCT FROM agent.slug
       OR pin ->> 'strategyVersionId' IS DISTINCT FROM version.id::text
       OR pin ->> 'strategyContentHash' IS DISTINCT FROM version.content_hash
       OR pin -> 'strategy' IS DISTINCT FROM version.definition
       OR spec ->> 'phase' IS DISTINCT FROM CASE WHEN member.role = 'explorer' THEN 'exploration' ELSE 'validation' END
       OR spec -> 'questions' IS DISTINCT FROM (mandate.content::jsonb) -> 'objective' -> (spec ->> 'phase')
       OR spec ->> 'purpose' IS DISTINCT FROM CASE WHEN member.role = 'explorer' THEN 'exploratory' ELSE 'confirmatory' END
       OR NEW.slug IS DISTINCT FROM 'research-' || left(mandate.content_hash, 10) || '-' || agent.ordinal::text, true) THEN
    RAISE EXCEPTION 'a research experiment is its member''s: the mandate''s questions for its phase, its strategy as registered'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER experiments_check_research BEFORE INSERT ON experiments
  FOR EACH ROW EXECUTE FUNCTION check_research_experiment();
--> statement-breakpoint
CREATE FUNCTION check_provider_call() RETURNS trigger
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
CREATE TRIGGER provider_calls_check BEFORE INSERT OR UPDATE OR DELETE ON provider_calls
  FOR EACH ROW EXECUTE FUNCTION check_provider_call();
--> statement-breakpoint
CREATE TRIGGER provider_calls_check_truncate BEFORE TRUNCATE ON provider_calls
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION record_call_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('completed', 'failed') THEN
    PERFORM public.append_evidence('provider-call-' || NEW.status, NEW.experiment_id, NEW.attempt_id,
      jsonb_build_object('callId', NEW.id, 'attemptId', NEW.attempt_id, 'sequence', NEW.sequence,
        'provider', NEW.provider, 'requestHash', encode(sha256(convert_to(NEW.request, 'UTF8')), 'hex'),
        'httpStatus', NEW.http_status, 'responseHash', NEW.response_hash, 'bytes', NEW.bytes,
        'costUsd', NEW.cost_usd, 'errorCode', NEW.error_code, 'recordedBy', NEW.recorded_by)::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER provider_calls_evidence AFTER UPDATE OF status ON provider_calls
  FOR EACH ROW EXECUTE FUNCTION record_call_evidence();
--> statement-breakpoint
-- Whether a cited research input is a completed counted result of the experiment's unit, matched
-- by a completed verification another login recorded, each recorder and outcome the evidence chain's,
-- and contradicted by no verification.
CREATE FUNCTION research_input_holds(item jsonb, experiment uuid) RETURNS boolean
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
                     WHERE v.verifies_attempt_id = counted.id AND v.verification_outcome = 'mismatched'),
    false);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION check_research_evaluation() RETURNS trigger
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
BEGIN
  IF NOT public.is_evaluator_login() THEN
    RAISE EXCEPTION 'only an evaluation login records a research evaluation' USING ERRCODE = 'insufficient_privilege';
  END IF;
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
  IF EXISTS (SELECT 1 FROM public.research_evaluations
              WHERE member_id = NEW.member_id AND decision NOT IN ('incomplete', 'evidence-rejected')) THEN
    RAISE EXCEPTION 'a member''s research is decided once' USING ERRCODE = 'check_violation';
  END IF;
  units := experiment.unit_count;
  SELECT count(DISTINCT unit_index) INTO completed FROM public.execution_attempts
   WHERE experiment_id = experiment.id AND role = 'counted' AND status = 'completed';
  IF NEW.decision = 'incomplete' THEN
    IF completed >= units THEN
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
                     WHEN (doc #>> '{metrics,meanPrecision}')::float8 >= (content #>> '{evaluation,objective,threshold}')::float8
                       THEN 'eligible-for-investigation'
                     ELSE 'objective-not-met' END;
    IF jsonb_array_length(doc -> 'baselineInputs') <> 0 OR doc #> '{metrics,wins}' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'an exploration is not compared with the baseline' USING ERRCODE = 'check_violation';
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
                     WHEN (doc #>> '{metrics,meanPrecision}')::float8 >= (content #>> '{evaluation,objective,threshold}')::float8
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
CREATE TRIGGER research_evaluations_check BEFORE INSERT ON research_evaluations
  FOR EACH ROW EXECUTE FUNCTION check_research_evaluation();
--> statement-breakpoint
CREATE TRIGGER research_evaluations_append_only BEFORE UPDATE OR DELETE ON research_evaluations
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER research_evaluations_append_only_truncate BEFORE TRUNCATE ON research_evaluations
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION record_research_evaluation_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('research-evaluation-recorded', NEW.experiment_id, NULL,
    jsonb_build_object('evaluationId', NEW.id, 'sequence', NEW.sequence, 'mandateId', NEW.mandate_id,
      'memberId', NEW.member_id, 'agentId', NEW.agent_id, 'phase', NEW.phase, 'decision', NEW.decision,
      'meanPrecision', NEW.mean_precision, 'inputHash', NEW.input_hash, 'decisionHash', NEW.decision_hash,
      'evaluator', NEW.evaluator)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER research_evaluations_evidence AFTER INSERT ON research_evaluations
  FOR EACH ROW EXECUTE FUNCTION record_research_evaluation_evidence();
--> statement-breakpoint
ALTER TABLE agent_lifecycle_events ADD CONSTRAINT agent_lifecycle_events_research_evaluation_id_fk
  FOREIGN KEY (research_evaluation_id) REFERENCES research_evaluations (id);
--> statement-breakpoint
-- An evaluation (M3) or a research evaluation (M4) retires only its own agent, from research, as it decided.
CREATE OR REPLACE FUNCTION check_evaluated_retirement() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  evaluation public.evaluations%ROWTYPE;
  research public.research_evaluations%ROWTYPE;
BEGIN
  IF NEW.evaluation_id IS NOT NULL AND NEW.research_evaluation_id IS NOT NULL THEN
    RAISE EXCEPTION 'a retirement names one evaluation' USING ERRCODE = 'check_violation';
  END IF;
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
  ELSIF NEW.research_evaluation_id IS NOT NULL THEN
    IF NOT public.is_evaluator_login() THEN
      RAISE EXCEPTION 'only an evaluation login records a retirement an evaluation decided'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO research FROM public.research_evaluations WHERE id = NEW.research_evaluation_id;
    IF coalesce(research.id IS NULL OR research.agent_id <> NEW.agent_id
         OR research.decision NOT IN ('insufficient-evidence', 'objective-not-met', 'validation-failed')
         OR NEW.kind <> 'retire' OR NEW.from_status IS DISTINCT FROM 'researching'
         OR NEW.retirement_reason IS DISTINCT FROM 'failed-evaluation'
         OR NEW.actor_type <> 'system', true) THEN
      RAISE EXCEPTION 'a research evaluation retires only its own agent, from research, as it decided'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.retirement_reason IN ('failed-evaluation', 'loss-budget-exhausted') THEN
    RAISE EXCEPTION 'only an evaluation retires an agent for an evaluation''s reason'
      USING ERRCODE = 'check_violation';
  END IF;
  IF public.is_evaluator_login() AND NEW.evaluation_id IS NULL AND NEW.research_evaluation_id IS NULL THEN
    RAISE EXCEPTION 'the evaluator records no lifecycle event but a retirement its evaluation decided'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
GRANT SELECT ON research_mandates, mandate_members, mandate_events, provider_calls, research_evaluations
  TO ecosystem_runtime, ecosystem_worker, ecosystem_evaluator;
--> statement-breakpoint
-- The loop (as the API's role) may pause or end a mandate, and add members and selections within it.
GRANT UPDATE (status, ended_at, end_reason) ON research_mandates TO ecosystem_runtime;
--> statement-breakpoint
GRANT INSERT ON mandate_members, mandate_events TO ecosystem_runtime;
--> statement-breakpoint
-- The workers reserve and complete the provider calls of the research attempts they run.
GRANT INSERT, UPDATE (status, http_status, response, response_hash, bytes, duration_ms, error_code, completed_at)
  ON provider_calls TO ecosystem_worker;
--> statement-breakpoint
GRANT INSERT ON research_evaluations TO ecosystem_evaluator;
