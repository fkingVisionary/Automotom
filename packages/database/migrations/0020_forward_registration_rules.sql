-- V17 (the owner's decisions of 2026-11-29, after M5 Phase A): forward registration for mandates
-- registered from now on. 0019 is applied to the ledger that holds Phase A's registered
-- predictions, so it is never edited; this migration replaces two of its functions, changed only
-- where stated, and leaves forward scoring exactly as registered.
-- 1. The power check's eligibility ("known-rest-v1"): a thin-competition claim is
--    forward-testable only if, on C, the rest of each of its countries holds at least ten times
--    the claim's eligible lots and its share lies strictly between 0 and 1, the rule scoring
--    applies to the forward window (KNOWN_REST_FACTOR in the engine).
-- 2. The diversity of the predictions ("distinct-patterns-v1"): the K testable claims are taken
--    in the registered order, passing over any that shares a family, a country and a CPV
--    division with one already taken.
-- 3. A hypothesis mandate registered from now on declares both; one registered before keeps
--    the procedure it was registered with.

-- Whether a power check's rest of country is known (V17, "known-rest-v1"): at least one
-- country, each with at least ten times the claim's eligible lots outside it, and the rest's
-- share p0 strictly between 0 and 1. The engine's restKnown, recomputed from the power result's
-- counts, which another login's verification matched.
CREATE FUNCTION forward_rest_known(power jsonb) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  -- Each test reads only values of the type it needs: a missing or malformed figure is never
  -- known (jsonb_typeof of a missing key is null, so "IS DISTINCT FROM" refuses it).
  SELECT coalesce(
    jsonb_typeof(power) = 'object'
    AND jsonb_typeof(power -> 'rest') = 'object'
    AND power #> '{rest,known}' = 'true'::jsonb
    AND jsonb_typeof(power #> '{rest,countries}') = 'array'
    AND jsonb_array_length(power #> '{rest,countries}') > 0
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(power #> '{rest,countries}') c
       WHERE jsonb_typeof(c) IS DISTINCT FROM 'object'
          OR jsonb_typeof(c -> 'restLots') IS DISTINCT FROM 'number'
          OR jsonb_typeof(c -> 'claimLots') IS DISTINCT FROM 'number'
          OR (c ->> 'restLots')::numeric < 10 * (c ->> 'claimLots')::numeric)
    AND jsonb_typeof(power -> 'p0') = 'number'
    AND (power ->> 'p0')::numeric > 0 AND (power ->> 'p0')::numeric < 1, false);
$$;
--> statement-breakpoint
-- A claim's patterns (V17, "distinct-patterns-v1"): its family with the country and CPV
-- division (the group's first two digits) of each cell, distinct and sorted. The module's
-- claimPatterns.
CREATE FUNCTION claim_patterns(p_family text, p_claim jsonb) RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(array_agg(DISTINCT p COLLATE "C" ORDER BY p COLLATE "C"), '{}')
    FROM (SELECT p_family || '|' || (c ->> 'country') || '|' || left(c ->> 'cpvGroup', 2) AS p
            FROM jsonb_array_elements(p_claim -> 'cells') c) patterns;
$$;
--> statement-breakpoint
-- The forward registrations chosen from the testable candidates (each {hypothesisId, ordinal,
-- pValue, patterns, registration}): in the registered order (smallest p-value, then
-- registration order), at most k; with p_distinct, a candidate sharing a pattern with one
-- already chosen is passed over. Ordered by hypothesis id, as the document lists them. The
-- module's chooseForward.
CREATE FUNCTION forward_selection(p_candidates jsonb, p_k integer, p_distinct boolean) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  c jsonb;
  patterns text[];
  taken text[] := '{}';
  chosen jsonb := '[]'::jsonb;
BEGIN
  FOR c IN SELECT v FROM jsonb_array_elements(coalesce(p_candidates, '[]'::jsonb)) v
            ORDER BY (v ->> 'pValue')::numeric, (v ->> 'ordinal')::integer LOOP
    EXIT WHEN jsonb_array_length(chosen) >= greatest(p_k, 0);
    IF p_distinct THEN
      SELECT coalesce(array_agg(value), '{}') INTO patterns FROM jsonb_array_elements_text(c -> 'patterns');
      CONTINUE WHEN patterns && taken;
      taken := taken || patterns;
    END IF;
    chosen := chosen || jsonb_build_array(c -> 'registration');
  END LOOP;
  RETURN (SELECT coalesce(jsonb_agg(r ORDER BY r ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(chosen) r);
END;
$$;
--> statement-breakpoint
-- A hypothesis mandate's figures the database relies on are present and coherent; since V17 a
-- mandate registered from now on also declares its forward eligibility and selection rules.
CREATE OR REPLACE FUNCTION check_hypothesis_mandate() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  content jsonb;
  w jsonb;
BEGIN
  content := NEW.content::jsonb;
  IF content ->> 'kind' IS DISTINCT FROM 'hypothesis-research-v1' THEN
    IF content ? 'kind' THEN
      RAISE EXCEPTION 'a mandate is of a known kind' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'active' AND OLD.status = 'registered'
       AND (content #>> '{data,windows,confirmation,to}')::date >= public.utc_today() THEN
      RAISE EXCEPTION 'a hypothesis mandate is activated once its confirmation window has closed'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- V17: a hypothesis mandate registered from now on declares the forward test's eligibility rule
  -- and the diversity of its predictions. One registered before, without them, is never inserted
  -- again: it keeps the procedure it was registered with.
  IF content #>> '{testing,forward,eligibility}' IS DISTINCT FROM 'known-rest-v1'
     OR content #>> '{testing,forward,selection}' IS DISTINCT FROM 'distinct-patterns-v1' THEN
    RAISE EXCEPTION 'a hypothesis mandate declares its forward eligibility and selection rules (V17)'
      USING ERRCODE = 'check_violation';
  END IF;
  w := content #> '{data,windows}';
  IF coalesce(NOT (w #>> '{exploration,from}' ~ '^\d{4}-\d{2}-\d{2}$' AND w #>> '{exploration,to}' ~ '^\d{4}-\d{2}-\d{2}$'
                   AND w #>> '{confirmation,from}' ~ '^\d{4}-\d{2}-\d{2}$' AND w #>> '{confirmation,to}' ~ '^\d{4}-\d{2}-\d{2}$')
       OR (w #>> '{exploration,from}')::date > (w #>> '{exploration,to}')::date
       OR (w #>> '{exploration,to}')::date >= (w #>> '{confirmation,from}')::date
       OR (w #>> '{confirmation,from}')::date > (w #>> '{confirmation,to}')::date
       OR jsonb_typeof(content #> '{data,cpvDivisions}') <> 'array' OR jsonb_array_length(content #> '{data,cpvDivisions}') < 1
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(content #> '{data,cpvDivisions}') d
                   WHERE jsonb_typeof(d) <> 'string' OR d #>> '{}' !~ '^[0-9]{2}$')
       OR NOT (content #> '{data,countries}' = 'null'::jsonb
               OR (jsonb_typeof(content #> '{data,countries}') = 'array'
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(content #> '{data,countries}') c
                                    WHERE jsonb_typeof(c) <> 'string' OR c #>> '{}' !~ '^[A-Z]{3}$')))
       OR jsonb_typeof(content #> '{testing,hypotheses}') <> 'number'
       OR (content #>> '{testing,hypotheses}')::numeric < 1
       OR (content #>> '{families,thin-competition,nominations}')::numeric < 1
       OR (content #>> '{families,premium,nominations}')::numeric < 0
       OR (content #>> '{families,thin-competition,nominations}')::numeric
          + (content #>> '{families,premium,nominations}')::numeric > (content #>> '{testing,hypotheses}')::numeric
       OR (content #>> '{testing,forward,predictions}')::numeric < 1
       OR (content #>> '{testing,forward,predictions}')::numeric
          > (content #>> '{families,thin-competition,nominations}')::numeric + (content #>> '{families,premium,nominations}')::numeric
       OR NOT ((content #>> '{testing,q}')::float8 > 0 AND (content #>> '{testing,q}')::float8 <= 0.5)
       OR NOT ((content #>> '{testing,forward,familywise}')::float8 > 0 AND (content #>> '{testing,forward,familywise}')::float8 <= 0.2)
       OR NOT ((content #>> '{testing,forward,power}')::float8 BETWEEN 0.5 AND 0.99)
       OR (content #>> '{testing,forward,floorLots}')::numeric < 1 OR (content #>> '{testing,forward,floorBuyers}')::numeric < 1
       OR (content #>> '{testing,forward,weeks}')::numeric < 1
       OR (content #>> '{testing,forward,extendedWeeks}')::numeric < (content #>> '{testing,forward,weeks}')::numeric
       OR NOT ((content #>> '{testing,forward,maxMissingShare}')::float8 > 0)
       OR (content #>> '{testing,placebo,copies}')::numeric < 1
       OR (content #>> '{testing,placebo,maxWithDiscovery}')::numeric NOT BETWEEN 0 AND (content #>> '{testing,placebo,copies}')::numeric
       OR jsonb_typeof(content #> '{testing,challenges,kinds}') <> 'array'
       OR (content #>> '{testing,challenges,minimum}')::numeric NOT BETWEEN 1 AND jsonb_array_length(content #> '{testing,challenges,kinds}')
       OR (content #>> '{families,thin-competition,minimumExcess}')::float8 <= 0
       OR (content #>> '{budget,maxBytes}')::numeric < 1
       OR content #>> '{authority,environment}' IS DISTINCT FROM 'A', true) THEN
    RAISE EXCEPTION 'a hypothesis mandate declares its windows, slice and one testing budget'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 0019's check of a batch, with the forward registration's testability and selection as V17
-- changes them; the confirmatory batch and the forward scoring are exactly as before.
CREATE OR REPLACE FUNCTION check_hypothesis_batch() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  document jsonb;
  confirmation public.hypothesis_batches%ROWTYPE;
  registration public.hypothesis_batches%ROWTYPE;
  h record;
  result jsonb;
  p_values jsonb := '[]'::jsonb;
  discoveries text[] := '{}';
  outcomes jsonb := '[]'::jsonb;
  family text;
  copy integer;
  copy_result jsonb;
  with_discovery integer := 0;
  calibrated boolean;
  experiments_cited uuid[];
  placebo uuid;
  alpha float8;
  minimum integer;
  testable boolean;
  power jsonb;
  candidates jsonb := '[]'::jsonb;
  registrations jsonb := '[]'::jsonb;
  untestable jsonb := '[]'::jsonb;
  window_from date;
  kinds text[];
  scored jsonb := '[]'::jsonb;
  count_result jsonb;
  complete boolean;
  rejected text[];
  item jsonb;
BEGIN
  IF NOT public.is_evaluator_login() THEN
    RAISE EXCEPTION 'only an evaluation login records a batch' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.require_current_snapshot();
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  IF mandate.id IS NULL OR NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'batches are recorded under a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  content := mandate.content::jsonb;
  IF content ->> 'kind' IS DISTINCT FROM 'hypothesis-research-v1' THEN
    RAISE EXCEPTION 'batches are a hypothesis mandate''s' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hypothesis_batches WHERE mandate_id = mandate.id AND kind = NEW.kind) THEN
    RAISE EXCEPTION 'a mandate has one batch of each kind: the test is never rerun' USING ERRCODE = 'EH001';
  END IF;
  BEGIN
    document := NEW.document::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a batch''s document is JSON' USING ERRCODE = 'check_violation';
  END;
  NEW.evaluator := session_user;
  NEW.recorded_at := now();
  confirmation := public.hypothesis_batch_of(mandate.id, 'confirmation');
  registration := public.hypothesis_batch_of(mandate.id, 'forward-registration');

  IF NEW.kind = 'confirmation' THEN
    -- 5.1, 3: one batch; Benjamini-Hochberg at q within each family over every nominated claim;
    -- the placebo copies calibrate it, and a failed calibration confirms nothing.
    IF NOT public.hypothesis_frozen(mandate.id) THEN
      RAISE EXCEPTION 'the batch runs after nominations freeze' USING ERRCODE = 'EH002';
    END IF;
    IF coalesce(NOT public.has_exact_keys(document, ARRAY['kind', 'confirm', 'placebo', 'pValues', 'discoveries',
                                                           'placeboWithDiscovery', 'calibrated', 'outcomes'])
         OR document ->> 'kind' <> 'confirmation' OR jsonb_typeof(document -> 'confirm') <> 'array', true) THEN
      RAISE EXCEPTION 'a confirmatory batch states its tests, p-values, calibration and outcomes'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(array_agg(value::uuid), '{}') INTO experiments_cited FROM jsonb_array_elements_text(document -> 'confirm');
    FOR h IN SELECT x.id, x.family, r.result FROM public.hypotheses x
               JOIN public.hypothesis_decisions d ON d.hypothesis_id = x.id
               LEFT JOIN public.claim_results(mandate.id, 'confirm', experiments_cited) r ON r.hypothesis_id = x.id
              WHERE x.mandate_id = mandate.id AND d.kind = 'nominated' ORDER BY x.id LOOP
      result := h.result;
      IF result IS NULL OR public.result_p_value(result, h.family) = 'null'::jsonb THEN
        RAISE EXCEPTION 'the batch reads every nominated claim''s confirmation, counted and verified'
          USING ERRCODE = 'check_violation';
      END IF;
      p_values := p_values || jsonb_build_object('hypothesisId', h.id::text, 'family', h.family,
                                                 'pValue', public.result_p_value(result, h.family));
    END LOOP;
    FOREACH family IN ARRAY ARRAY['thin-competition', 'premium'] LOOP
      discoveries := discoveries || public.bh_discoveries(
        (SELECT coalesce(jsonb_agg(v), '[]'::jsonb) FROM jsonb_array_elements(p_values) v WHERE v ->> 'family' = family),
        (content #>> '{testing,q}')::float8);
    END LOOP;
    placebo := (document ->> 'placebo')::uuid;
    IF coalesce(NOT EXISTS (SELECT 1 FROM public.experiments e WHERE e.id = placebo AND e.methodology = 'hypothesis-test-v1'
                              AND (e.specification::jsonb) #>> '{mandate,id}' = mandate.id::text
                              AND (e.specification::jsonb) ->> 'stage' = 'placebo')
         OR NOT public.experiment_held(placebo), true) THEN
      RAISE EXCEPTION 'the batch reads the mandate''s placebo copies, every one counted and verified'
        USING ERRCODE = 'check_violation';
    END IF;
    FOR copy IN 0 .. (content #>> '{testing,placebo,copies}')::integer - 1 LOOP
      copy_result := public.held_result(placebo, copy);
      IF EXISTS (SELECT 1 FROM unnest(ARRAY['thin-competition', 'premium']) f
                  WHERE cardinality(public.bh_discoveries(
                    (SELECT coalesce(jsonb_agg(v), '[]'::jsonb) FROM jsonb_array_elements(copy_result -> 'pValues') v
                      WHERE v ->> 'family' = f), (content #>> '{testing,q}')::float8)) > 0) THEN
        with_discovery := with_discovery + 1;
      END IF;
    END LOOP;
    calibrated := with_discovery <= (content #>> '{testing,placebo,maxWithDiscovery}')::integer;
    SELECT coalesce(jsonb_agg(jsonb_build_object('hypothesisId', v ->> 'hypothesisId',
             'decision', CASE WHEN NOT calibrated THEN 'incomplete'
                              WHEN (v ->> 'hypothesisId') = ANY (discoveries) THEN 'confirmed' ELSE 'rejected' END)
             ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) INTO outcomes
      FROM jsonb_array_elements(p_values) v;
    IF (SELECT coalesce(jsonb_agg(v ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'pValues') v)
         <> (SELECT coalesce(jsonb_agg(v ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(p_values) v)
       OR (SELECT coalesce(array_agg(x ORDER BY x COLLATE "C"), '{}') FROM jsonb_array_elements_text(document -> 'discoveries') x)
         <> (SELECT coalesce(array_agg(x ORDER BY x COLLATE "C"), '{}') FROM unnest(discoveries) x)
       OR (document ->> 'placeboWithDiscovery')::integer IS DISTINCT FROM with_discovery
       OR (document ->> 'calibrated')::boolean IS DISTINCT FROM calibrated
       OR (SELECT coalesce(jsonb_agg(v ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'outcomes') v)
         <> outcomes THEN
      RAISE EXCEPTION 'a confirmatory batch states what its tests decide, as the database recomputes them'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.kind = 'forward-registration' THEN
    -- 5.2: every confirmed claim challenged as the mandate requires, its power checked; the K
    -- strongest testable ones registered with their minimum, expected count, level and window.
    IF confirmation.id IS NULL THEN
      RAISE EXCEPTION 'predictions are registered after the confirmatory batch' USING ERRCODE = 'EH002';
    END IF;
    IF coalesce(NOT public.has_exact_keys(document, ARRAY['kind', 'power', 'registrations', 'untestable', 'outcomes'])
         OR document ->> 'kind' <> 'forward-registration' OR jsonb_typeof(document -> 'power') <> 'array', true) THEN
      RAISE EXCEPTION 'a forward registration states its power checks, registrations and outcomes'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(array_agg(value::uuid), '{}') INTO experiments_cited FROM jsonb_array_elements_text(document -> 'power');
    alpha := (content #>> '{testing,forward,familywise}')::float8 / (content #>> '{testing,forward,predictions}')::float8;
    window_from := public.utc_today() + 1;
    SELECT array_agg(k) INTO kinds FROM jsonb_array_elements_text(content #> '{testing,challenges,kinds}') k;
    -- Every confirmed claim's challenges and power check, read in one pass each (never per claim).
    FOR h IN SELECT x.id, x.family, x.claim_hash, x.ordinal, x.claim, r.result,
                    coalesce(c.refuted, false) AS refuted, coalesce(c.challenged, 0) AS challenged,
                    coalesce(c.rederived, false) AS rederived
               FROM public.hypotheses x
               LEFT JOIN public.claim_results(mandate.id, 'forward-power', experiments_cited) r ON r.hypothesis_id = x.id
               LEFT JOIN (
                 SELECT u.hypothesis_id,
                        bool_or((u.held #>> '{challenge,refuted}')::boolean) AS refuted,
                        count(DISTINCT u.challenge) FILTER (WHERE u.held IS NOT NULL AND u.challenge = ANY (kinds)) AS challenged,
                        bool_or(u.held IS NOT NULL AND u.challenge = 'xml-rederivation') AS rederived
                   FROM (SELECT s.hypothesis_id, s.challenge, public.held_result(s.experiment_id, s.unit) AS held
                           FROM public.stage_units(mandate.id, ARRAY['challenge-confirmation']) s) u
                  GROUP BY u.hypothesis_id) c ON c.hypothesis_id = x.id
              WHERE x.mandate_id = mandate.id AND public.hypothesis_latest(x.id) = 'confirmed' ORDER BY x.id LOOP
      -- Challenged by at least the minimum kinds, the XML re-derivation among them if declared, none refuting.
      IF h.refuted THEN
        RAISE EXCEPTION 'an upheld refutation is decided before predictions are registered' USING ERRCODE = 'check_violation';
      END IF;
      IF h.challenged < (content #>> '{testing,challenges,minimum}')::integer
         OR ('xml-rederivation' = ANY (kinds) AND NOT h.rederived) THEN
        RAISE EXCEPTION 'every confirmed claim faces the mandate''s challenges, the XML re-derivation among them, before registration'
          USING ERRCODE = 'check_violation';
      END IF;
      result := h.result;
      power := result -> 'power';
      IF result IS NULL OR jsonb_typeof(power) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'every confirmed claim''s power is checked before registration, counted and verified'
          USING ERRCODE = 'check_violation';
      END IF;
      minimum := public.forward_minimum_lots(h.family, (power ->> 'p0')::float8, (power ->> 'p1')::float8,
        power -> 'effect', alpha, (content #>> '{testing,forward,power}')::float8, (power ->> 'designEffect')::float8,
        (content #>> '{testing,forward,floorLots}')::integer);
      testable := minimum IS NOT NULL
        AND (h.family <> 'thin-competition'
             OR (power ->> 'p1')::float8 - (power ->> 'p0')::float8 >= (content #>> '{families,thin-competition,minimumExcess}')::float8)
        -- V17, "known-rest-v1": a thin-competition claim whose rest of country is not known on C
        -- could only be scored incomplete; it is not forward-testable.
        AND (content #>> '{testing,forward,eligibility}' IS DISTINCT FROM 'known-rest-v1'
             OR h.family <> 'thin-competition'
             OR public.forward_rest_known(power))
        AND (power ->> 'expectedLots')::float8 >= minimum
        AND (power ->> 'expectedBuyers')::integer >= (content #>> '{testing,forward,floorBuyers}')::integer;
      IF (power ->> 'minimumLots')::integer IS DISTINCT FROM minimum
         OR (power ->> 'minimumBuyers')::integer IS DISTINCT FROM (content #>> '{testing,forward,floorBuyers}')::integer
         OR (power ->> 'testable')::boolean IS DISTINCT FROM testable THEN
        RAISE EXCEPTION 'a power check states the minimum and testability the database recomputes'
          USING ERRCODE = 'check_violation';
      END IF;
      IF testable THEN
        candidates := candidates || jsonb_build_object('hypothesisId', h.id::text, 'ordinal', h.ordinal,
          'patterns', to_jsonb(public.claim_patterns(h.family, h.claim::jsonb)),
          'pValue', (SELECT v -> 'pValue' FROM jsonb_array_elements((confirmation.document::jsonb) -> 'pValues') v
                      WHERE v ->> 'hypothesisId' = h.id::text),
          'registration', jsonb_build_object('hypothesisId', h.id::text, 'claimHash', h.claim_hash, 'family', h.family,
            'p0', power -> 'p0', 'p1', power -> 'p1',
            'effect', CASE WHEN h.family = 'premium' THEN power -> 'effect' ELSE 'null'::jsonb END,
            'power', content #> '{testing,forward,power}', 'designEffect', power -> 'designEffect',
            'minimumLots', to_jsonb(minimum), 'minimumBuyers', content #> '{testing,forward,floorBuyers}',
            'expectedLots', power -> 'expectedLots',
            'windowFrom', to_jsonb(window_from::text),
            'windowTo', to_jsonb((window_from + 7 * (content #>> '{testing,forward,weeks}')::integer - 1)::text),
            'extendedTo', to_jsonb((window_from + 7 * (content #>> '{testing,forward,extendedWeeks}')::integer - 1)::text)));
      ELSE
        untestable := untestable || to_jsonb(h.id::text);
      END IF;
    END LOOP;
    -- The declared rule: the K testable claims with the smallest confirmatory p-values, ties by
    -- registration order; under "distinct-patterns-v1" (V17), never two of one pattern.
    registrations := public.forward_selection(candidates, (content #>> '{testing,forward,predictions}')::integer,
      content #>> '{testing,forward,selection}' IS NOT DISTINCT FROM 'distinct-patterns-v1');
    SELECT coalesce(jsonb_agg(o ORDER BY o ->> 'hypothesisId'), '[]'::jsonb) INTO outcomes FROM (
      SELECT jsonb_build_object('hypothesisId', r ->> 'hypothesisId', 'decision', 'forward-registered') o
        FROM jsonb_array_elements(registrations) r
      UNION ALL
      SELECT jsonb_build_object('hypothesisId', u #>> '{}', 'decision', 'not-forward-testable')
        FROM jsonb_array_elements(untestable) u) x;
    IF (SELECT coalesce(jsonb_agg(r - 'alpha' ORDER BY r ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'registrations') r)
         <> registrations
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(document -> 'registrations') r WHERE (r ->> 'alpha')::float8 IS DISTINCT FROM alpha)
       OR (SELECT coalesce(jsonb_agg(u ORDER BY u #>> '{}'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'untestable') u)
         <> (SELECT coalesce(jsonb_agg(u ORDER BY u #>> '{}'), '[]'::jsonb) FROM jsonb_array_elements(untestable) u)
       OR (SELECT coalesce(jsonb_agg(v ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'outcomes') v)
         <> outcomes THEN
      RAISE EXCEPTION 'a forward registration states what the power checks and the declared rule decide, as recomputed'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- Forward scoring (5.2): once, after every window has closed; incomplete predictions enter
  -- Holm's family at p = 1; the minimum reached, a rejection validates, otherwise it fails.
  IF registration.id IS NULL THEN
    RAISE EXCEPTION 'predictions are scored after they are registered' USING ERRCODE = 'EH002';
  END IF;
  IF coalesce(NOT public.has_exact_keys(document, ARRAY['kind', 'count', 'score', 'outcomes'])
       OR document ->> 'kind' <> 'forward-scoring' OR jsonb_typeof(document -> 'score') <> 'array'
       OR jsonb_typeof(document -> 'count') <> 'array', true) THEN
    RAISE EXCEPTION 'a forward scoring states its counts, scores and outcomes' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(array_agg(value::uuid), '{}') INTO experiments_cited FROM jsonb_array_elements_text(document -> 'score');
  FOR item IN SELECT r FROM jsonb_array_elements((registration.document::jsonb) -> 'registrations') r ORDER BY r ->> 'hypothesisId' LOOP
    family := item ->> 'family';
    IF public.hypothesis_has((item ->> 'hypothesisId')::uuid, 'forward-extended') THEN
      IF public.utc_today() <= (item ->> 'extendedTo')::date THEN
        RAISE EXCEPTION 'a prediction is scored once its extended window has closed' USING ERRCODE = 'EH002';
      END IF;
    ELSE
      IF public.utc_today() <= (item ->> 'windowTo')::date THEN
        RAISE EXCEPTION 'a prediction is scored once its window has closed' USING ERRCODE = 'EH002';
      END IF;
      -- Not extended: the count at the window's end reached the minimum.
      count_result := public.claim_result(mandate.id, (item ->> 'hypothesisId')::uuid, 'forward-count',
        (SELECT coalesce(array_agg(value::uuid), '{}') FROM jsonb_array_elements_text(document -> 'count')));
      IF count_result IS NULL
         OR (count_result #>> '{count,eligible}')::integer < (item ->> 'minimumLots')::integer
         OR (count_result #>> '{count,buyers}')::integer < (item ->> 'minimumBuyers')::integer THEN
        RAISE EXCEPTION 'a window short of its minimum at its end is extended before it is scored'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    result := public.claim_result(mandate.id, (item ->> 'hypothesisId')::uuid, 'forward-score', experiments_cited);
    IF result IS NULL THEN
      RAISE EXCEPTION 'every registered prediction is scored, counted and verified' USING ERRCODE = 'check_violation';
    END IF;
    complete := coalesce((result #>> '{count,eligible}')::integer >= (item ->> 'minimumLots')::integer
      AND (result #>> '{count,buyers}')::integer >= (item ->> 'minimumBuyers')::integer
      AND (result #>> '{count,missingShare}')::float8 <= (content #>> '{testing,forward,maxMissingShare}')::float8
      AND NOT (result #>> '{count,sourceChanged}')::boolean
      AND public.result_p_value(result, family) <> 'null'::jsonb, false);
    scored := scored || jsonb_build_object('hypothesisId', item ->> 'hypothesisId', 'complete', complete,
      'pValue', CASE WHEN complete THEN public.result_p_value(result, family) ELSE to_jsonb(1) END);
  END LOOP;
  rejected := public.holm_rejections(
    (SELECT coalesce(jsonb_agg(jsonb_build_object('hypothesisId', s ->> 'hypothesisId', 'pValue', s -> 'pValue')), '[]'::jsonb)
       FROM jsonb_array_elements(scored) s),
    (content #>> '{testing,forward,familywise}')::float8);
  SELECT coalesce(jsonb_agg(jsonb_build_object('hypothesisId', s ->> 'hypothesisId', 'pValue', s -> 'pValue',
           'decision', CASE WHEN NOT (s ->> 'complete')::boolean THEN 'incomplete'
                            WHEN (s ->> 'hypothesisId') = ANY (rejected) THEN 'forward-validated' ELSE 'forward-failed' END)
           ORDER BY s ->> 'hypothesisId'), '[]'::jsonb) INTO outcomes
    FROM jsonb_array_elements(scored) s;
  IF (SELECT coalesce(jsonb_agg(v ORDER BY v ->> 'hypothesisId'), '[]'::jsonb) FROM jsonb_array_elements(document -> 'outcomes') v)
     <> outcomes THEN
    RAISE EXCEPTION 'a forward scoring states what Holm''s procedure decides over every prediction, incomplete ones at p = 1'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
