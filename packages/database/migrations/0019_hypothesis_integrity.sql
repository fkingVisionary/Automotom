-- Hypothesis research (M5; docs/M5_SPECIFICATION.md; docs/DATABASE_SCHEMA.md,
-- "Hypothesis research"). The database's own guarantees, whatever the loop's
-- code does, for a mandate of kind hypothesis-research-v1; literature
-- mandates (M4) behave exactly as before.
-- 1. One testing budget, never reset (5.1): at most H claims registered, each
--    counted for good; at most N nominations per family, by the mandate's
--    declared rule, frozen before the batch; one confirmatory batch; at most
--    K forward predictions; and a confirmation window, claimed when the owner
--    activates the mandate, that no other mandate or version may overlap.
-- 2. Information sets (5.1): generators and exploration challenges read only
--    exploration data and exploration results; confirmation data is read only
--    after the freeze, and by challengers only after the batch; forward data
--    only after the predictions are registered, and only days already past.
--    Every claim records what its proposer was shown.
-- 3. Every claim is registered by hash, from its proposer's counted and
--    verified proposals, before any test reads it; every decision cites
--    counted results that another login's verification matched.
-- 4. The database recomputes the nomination rule, Benjamini-Hochberg per
--    family and the placebo calibration, the power check and its minimum
--    count, and Holm's scoring with incomplete predictions at p = 1 (5.2).
--    Evidence that does not reach a decision's conditions is incomplete,
--    never a pass or a fail; a failed calibration confirms nothing.
-- 5. Decisions move one way and are recorded by an evaluation login only,
--    with the mandate's counters at that moment. No decision kind or label
--    means a commercial opportunity (5.3); nothing grants trading, capital,
--    bidding or promotion (V8, V12, V16).
ALTER TABLE confirmation_windows ADD CONSTRAINT confirmation_windows_no_overlap
  EXCLUDE USING gist (daterange(window_from, window_to, '[]') WITH &&);
--> statement-breakpoint
CREATE TRIGGER confirmation_windows_append_only BEFORE UPDATE OR DELETE ON confirmation_windows
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER confirmation_windows_append_only_truncate BEFORE TRUNCATE ON confirmation_windows
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypotheses_append_only BEFORE UPDATE OR DELETE ON hypotheses
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypotheses_append_only_truncate BEFORE TRUNCATE ON hypotheses
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypothesis_decisions_append_only BEFORE UPDATE OR DELETE ON hypothesis_decisions
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypothesis_decisions_append_only_truncate BEFORE TRUNCATE ON hypothesis_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypothesis_batches_append_only BEFORE UPDATE OR DELETE ON hypothesis_batches
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER hypothesis_batches_append_only_truncate BEFORE TRUNCATE ON hypothesis_batches
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
-- ------------------------------------------------------------------ helpers
-- The day in UTC: windows are calendar days of publication.
CREATE FUNCTION utc_today() RETURNS date
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (now() AT TIME ZONE 'UTC')::date;
$$;
--> statement-breakpoint
-- The standard normal quantile: Acklam's approximation, refined by one Halley step on erfc
-- (relative error below 1e-15). The engine uses Wichura's AS 241 (modules/research); the two
-- agree to within 1e-9 on the levels used (a test checks them), so a forward minimum, rounded
-- up, could differ only if the formula landed within about 1e-13 of an integer.
CREATE FUNCTION normal_quantile(p float8) RETURNS float8
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  q float8;
  r float8;
  x float8;
  e float8;
  u float8;
BEGIN
  IF p IS NULL OR p <= 0 OR p >= 1 THEN
    RETURN NULL;
  END IF;
  IF p < 0.02425 THEN
    q := sqrt(-2 * ln(p));
    x := (((((-7.784894002430293e-03 * q - 3.223964580411365e-01) * q - 2.400758277161838e+00) * q
            - 2.549732539343734e+00) * q + 4.374664141464968e+00) * q + 2.938163982698783e+00)
       / ((((7.784695709041462e-03 * q + 3.224671290700398e-01) * q + 2.445134137142996e+00) * q
            + 3.754408661907416e+00) * q + 1);
  ELSIF p <= 1 - 0.02425 THEN
    q := p - 0.5;
    r := q * q;
    x := (((((-3.969683028665376e+01 * r + 2.209460984245205e+02) * r - 2.759285104469687e+02) * r
            + 1.383577518672690e+02) * r - 3.066479806614716e+01) * r + 2.506628277459239e+00) * q
       / (((((-5.447609879822406e+01 * r + 1.615858368580409e+02) * r - 1.556989798598866e+02) * r
            + 6.680131188771972e+01) * r - 1.328068155288572e+01) * r + 1);
  ELSE
    q := sqrt(-2 * ln(1 - p));
    x := -(((((-7.784894002430293e-03 * q - 3.223964580411365e-01) * q - 2.400758277161838e+00) * q
             - 2.549732539343734e+00) * q + 4.374664141464968e+00) * q + 2.938163982698783e+00)
        / ((((7.784695709041462e-03 * q + 3.224671290700398e-01) * q + 2.445134137142996e+00) * q
             + 3.754408661907416e+00) * q + 1);
  END IF;
  e := 0.5 * erfc(-x / sqrt(2::float8)) - p;
  u := e * sqrt(2 * pi()) * exp(x * x / 2);
  RETURN x - u / (1 + x * u / 2);
END;
$$;
--> statement-breakpoint
-- The least eligible lots a forward window must deliver (5.2): thin competition by the
-- one-sided test of a share against p0; the premium by the difference in mean log ratio
-- between single- and multi-bid lots. Floors apply whatever the formula gives. Null when
-- no effect is predicted.
CREATE FUNCTION forward_minimum_lots(family text, p0 float8, p1 float8, effect jsonb, alpha float8,
  power float8, design_effect float8, floor_lots integer) RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  za float8;
  zb float8;
  n float8;
  delta float8;
  sigma float8;
  share float8;
BEGIN
  IF alpha IS NULL OR power IS NULL OR design_effect IS NULL OR design_effect < 1 OR floor_lots IS NULL THEN
    RETURN NULL;
  END IF;
  -- z(1 - alpha) as -z(alpha), which keeps its precision for small alpha (as the engine does).
  za := -public.normal_quantile(alpha);
  zb := public.normal_quantile(power);
  IF family = 'thin-competition' THEN
    IF p0 IS NULL OR p1 IS NULL OR p0 < 0 OR p1 > 1 OR p1 <= p0 THEN
      RETURN NULL;
    END IF;
    n := design_effect * ((za * sqrt(p0 * (1 - p0)) + zb * sqrt(p1 * (1 - p1))) / (p1 - p0)) ^ 2;
  ELSIF family = 'premium' THEN
    IF jsonb_typeof(effect) IS DISTINCT FROM 'object' THEN
      RETURN NULL;
    END IF;
    delta := (effect ->> 'delta')::float8;
    sigma := (effect ->> 'sigma')::float8;
    share := (effect ->> 'singleShare')::float8;
    IF delta IS NULL OR sigma IS NULL OR share IS NULL OR delta <= 0 OR share <= 0 OR share >= 1 THEN
      RETURN NULL;
    END IF;
    n := design_effect * (za + zb) ^ 2 * sigma ^ 2 * (1 / share + 1 / (1 - share)) / delta ^ 2;
  ELSE
    RETURN NULL;
  END IF;
  IF n > 1e9 THEN
    RETURN NULL;
  END IF;
  RETURN greatest(ceil(n)::integer, floor_lots);
END;
$$;
--> statement-breakpoint
-- Benjamini-Hochberg's discoveries among [{hypothesisId, pValue}] at level q: ordered by
-- p-value, then id; the largest rank k with p(k) <= q k / m, and every claim up to it.
CREATE FUNCTION bh_discoveries(items jsonb, q float8) RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  m integer := coalesce(jsonb_array_length(items), 0);
  k integer := 0;
  i integer := 0;
  item record;
  ids text[] := '{}';
BEGIN
  FOR item IN
    SELECT value ->> 'hypothesisId' AS id, (value ->> 'pValue')::float8 AS p
      FROM jsonb_array_elements(coalesce(items, '[]'::jsonb))
     ORDER BY (value ->> 'pValue')::float8, value ->> 'hypothesisId' COLLATE "C"
  LOOP
    i := i + 1;
    ids := ids || item.id;
    IF item.p <= q * i / m THEN
      k := i;
    END IF;
  END LOOP;
  RETURN ids[1:k];
END;
$$;
--> statement-breakpoint
-- Holm's rejections among [{hypothesisId, pValue}] at family-wise level alpha: in the same
-- order, p(i) <= alpha / (m - i + 1) until the first that is not.
CREATE FUNCTION holm_rejections(items jsonb, alpha float8) RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  m integer := coalesce(jsonb_array_length(items), 0);
  i integer := 0;
  item record;
  ids text[] := '{}';
BEGIN
  FOR item IN
    SELECT value ->> 'hypothesisId' AS id, (value ->> 'pValue')::float8 AS p
      FROM jsonb_array_elements(coalesce(items, '[]'::jsonb))
     ORDER BY (value ->> 'pValue')::float8, value ->> 'hypothesisId' COLLATE "C"
  LOOP
    i := i + 1;
    EXIT WHEN item.p > alpha / (m - i + 1);
    ids := ids || item.id;
  END LOOP;
  RETURN ids;
END;
$$;
--> statement-breakpoint
-- A claim's canonical JSON, as the platform writes it (sorted keys, no spaces).
CREATE FUNCTION canonical_claim_text(claim jsonb) RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT '{"cells":[' || string_agg('{"country":"' || (c ->> 'country') || '","cpvGroup":"' || (c ->> 'cpvGroup')
           || '","procedure":"' || (c ->> 'procedure') || '"}', ',' ORDER BY o)
         || '],"family":"' || (claim ->> 'family') || '"}'
    FROM jsonb_array_elements(claim -> 'cells') WITH ORDINALITY AS t(c, o);
$$;
--> statement-breakpoint
-- Whether a claim is typed and in the mandate's slice: a family, 1 to 8 distinct cells in
-- canonical order, each a CPV group of the slice's divisions, a country of the slice and a
-- procedure class.
CREATE FUNCTION claim_in_slice(claim jsonb, content jsonb) RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(public.has_exact_keys(claim, ARRAY['family', 'cells'])
    AND claim ->> 'family' IN ('thin-competition', 'premium')
    AND jsonb_typeof(claim -> 'cells') = 'array'
    AND jsonb_array_length(claim -> 'cells') BETWEEN 1 AND 8
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(claim -> 'cells') WITH ORDINALITY AS t(c, o)
       WHERE NOT coalesce(public.has_exact_keys(c, ARRAY['cpvGroup', 'country', 'procedure'])
               AND c ->> 'cpvGroup' ~ '^[0-9]{3}$' AND c ->> 'country' ~ '^[A-Z]{3}$'
               AND c ->> 'procedure' IN ('open', 'other')
               AND (content #> '{data,cpvDivisions}') ? left(c ->> 'cpvGroup', 2)
               AND (content #> '{data,countries}' = 'null'::jsonb OR (content #> '{data,countries}') ? (c ->> 'country')), false))
    AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT (c ->> 'cpvGroup') || ':' || (c ->> 'country') || ':' || (c ->> 'procedure') AS k, o,
               lag((c ->> 'cpvGroup') || ':' || (c ->> 'country') || ':' || (c ->> 'procedure')) OVER (ORDER BY o) AS previous
          FROM jsonb_array_elements(claim -> 'cells') WITH ORDINALITY AS t(c, o)) keyed
       WHERE keyed.previous IS NOT NULL AND NOT (keyed.previous COLLATE "C" < keyed.k COLLATE "C")), false);
$$;
--> statement-breakpoint
-- A unit's counted result, if it holds: completed by its worker login, matched by a completed
-- verification another login recorded, each the evidence chain's, and contradicted by no
-- verification (as research_input_holds, migration 0017). Null otherwise.
CREATE FUNCTION held_result(p_experiment uuid, p_unit integer) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  counted public.execution_attempts%ROWTYPE;
  result public.execution_results%ROWTYPE;
BEGIN
  SELECT * INTO counted FROM public.execution_attempts
   WHERE experiment_id = p_experiment AND unit_index = p_unit AND role = 'counted' AND status = 'completed';
  IF counted.id IS NULL OR counted.origin <> 'platform' OR counted.recorded_by IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO result FROM public.execution_results WHERE attempt_id = counted.id;
  IF coalesce(result.id IS NULL OR result.content_hash <> counted.result_hash, true)
     OR NOT EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-started' AND e.attempt_id = counted.id
                     AND e.payload::jsonb ->> 'recordedBy' = counted.recorded_by)
     OR NOT EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-completed' AND e.attempt_id = counted.id
                     AND e.payload::jsonb ->> 'resultHash' = counted.result_hash)
     OR NOT EXISTS (
       SELECT 1 FROM public.execution_attempts v
        WHERE v.verifies_attempt_id = counted.id AND v.role = 'verification' AND v.status = 'completed'
          AND v.verification_outcome = 'matched' AND v.result_hash = counted.result_hash
          AND v.recorded_by IS NOT NULL AND v.recorded_by <> counted.recorded_by
          AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-started' AND e.attempt_id = v.id
                       AND e.payload::jsonb ->> 'recordedBy' = v.recorded_by)
          AND EXISTS (SELECT 1 FROM public.evidence_records e WHERE e.kind = 'attempt-completed' AND e.attempt_id = v.id
                       AND e.payload::jsonb ->> 'resultHash' = counted.result_hash
                       AND e.payload::jsonb ->> 'verificationOutcome' = 'matched'))
     OR EXISTS (SELECT 1 FROM public.execution_attempts v
                 WHERE v.verifies_attempt_id = counted.id
                   AND (v.verification_outcome = 'mismatched' OR v.error_code IN ('source-disagrees', 'replay-diverged'))) THEN
    RETURN NULL;
  END IF;
  RETURN result.content::jsonb;
END;
$$;
--> statement-breakpoint
-- Whether every unit of an experiment holds.
CREATE FUNCTION experiment_held(p_experiment uuid) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce((SELECT e.unit_count > 0 AND NOT EXISTS (
    SELECT 1 FROM generate_series(0, e.unit_count - 1) AS u WHERE public.held_result(e.id, u) IS NULL)
    FROM public.experiments e WHERE e.id = p_experiment), false);
$$;
--> statement-breakpoint
-- The units of a mandate's test experiments of the given stages, by claim: one row per claim
-- and experiment, with the unit that tests it.
CREATE FUNCTION stage_units(p_mandate uuid, p_stages text[])
RETURNS TABLE (hypothesis_id uuid, experiment_id uuid, unit integer, member_agent uuid, challenge text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (c ->> 'hypothesisId')::uuid, e.id, (o - 1)::integer, ((e.specification::jsonb) #>> '{members,0,agentId}')::uuid,
         (e.specification::jsonb) #>> '{members,0,strategy,parameters,challenge}'
    FROM public.experiments e, jsonb_array_elements((e.specification::jsonb) -> 'claims') WITH ORDINALITY AS t(c, o)
   WHERE e.methodology = 'hypothesis-test-v1' AND e.origin = 'platform'
     AND (e.specification::jsonb) #>> '{mandate,id}' = p_mandate::text
     AND (e.specification::jsonb) ->> 'stage' = ANY (p_stages);
$$;
--> statement-breakpoint
CREATE FUNCTION hypothesis_frozen(p_mandate uuid) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.mandate_events WHERE mandate_id = p_mandate AND kind = 'nominations-frozen');
$$;
--> statement-breakpoint
CREATE FUNCTION hypothesis_batch_of(p_mandate uuid, p_kind text) RETURNS public.hypothesis_batches
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT * FROM public.hypothesis_batches WHERE mandate_id = p_mandate AND kind = p_kind;
$$;
--> statement-breakpoint
CREATE FUNCTION hypothesis_has(p_hypothesis uuid, p_kind text) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.hypothesis_decisions WHERE hypothesis_id = p_hypothesis AND kind = p_kind);
$$;
--> statement-breakpoint
CREATE FUNCTION hypothesis_latest(p_hypothesis uuid) RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT kind FROM public.hypothesis_decisions WHERE hypothesis_id = p_hypothesis ORDER BY sequence DESC LIMIT 1;
$$;
--> statement-breakpoint
-- The mandate's counters (5.1): every decision reports them as they stood.
CREATE FUNCTION hypothesis_counters(p_mandate uuid) RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'registered', (SELECT count(*) FROM public.hypotheses WHERE mandate_id = p_mandate),
    'nominated', count(*) FILTER (WHERE kind = 'nominated'),
    'confirmed', count(*) FILTER (WHERE kind = 'confirmed'),
    'refuted', count(*) FILTER (WHERE kind IN ('refuted', 'refuted-in-exploration')),
    'forwardRegistered', count(*) FILTER (WHERE kind = 'forward-registered'),
    'forwardValidated', count(*) FILTER (WHERE kind = 'forward-validated'))
    FROM public.hypothesis_decisions WHERE mandate_id = p_mandate;
$$;
--> statement-breakpoint
-- A test result's estimate and lower bound for its family: the excess over the rest of the
-- country, or the premium's difference in mean log ratio.
CREATE FUNCTION result_estimate(result jsonb, family text) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE family WHEN 'thin-competition' THEN coalesce(result #> '{thin,excess}', 'null'::jsonb)
                     ELSE coalesce(result #> '{premium,difference}', 'null'::jsonb) END;
$$;
--> statement-breakpoint
CREATE FUNCTION result_lower80(result jsonb, family text) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE family WHEN 'thin-competition' THEN coalesce(result #> '{thin,lower80}', 'null'::jsonb)
                     ELSE coalesce(result #> '{premium,lower80}', 'null'::jsonb) END;
$$;
--> statement-breakpoint
CREATE FUNCTION result_p_value(result jsonb, family text) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE family WHEN 'thin-competition' THEN coalesce(result #> '{thin,pValue}', 'null'::jsonb)
                     ELSE coalesce(result #> '{premium,pValue}', 'null'::jsonb) END;
$$;
--> statement-breakpoint
-- The held result of one claim in one stage, from the given experiments (or any of the
-- mandate's): null unless exactly one unit tests it there, and it holds.
CREATE FUNCTION claim_result(p_mandate uuid, p_hypothesis uuid, p_stage text, p_experiments uuid[]) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  found integer;
  experiment uuid;
  unit integer;
BEGIN
  -- One pass over the stage's units (each reads every test specification of the mandate).
  SELECT count(*), min(s.experiment_id::text)::uuid, min(s.unit) INTO found, experiment, unit
    FROM public.stage_units(p_mandate, ARRAY[p_stage]) s
   WHERE s.hypothesis_id = p_hypothesis AND (p_experiments IS NULL OR s.experiment_id = ANY (p_experiments));
  IF found <> 1 THEN
    RETURN NULL;
  END IF;
  RETURN public.held_result(experiment, unit);
END;
$$;
--> statement-breakpoint
-- Every claim's claim_result in one stage at once, in one pass over the stage's units: a row
-- for each claim exactly one unit tests there (among the given experiments, or any of the
-- mandate's), with that unit's held result (null unless it holds). A claim without a row has
-- a null claim_result. The checks that read many claims read this, never claim_result in a
-- loop: at a mandate's scale each pass reads every test specification (M5, Phase A).
CREATE FUNCTION claim_results(p_mandate uuid, p_stage text, p_experiments uuid[])
RETURNS TABLE (hypothesis_id uuid, result jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.hypothesis_id, public.held_result(u.experiment_id, u.unit)
    FROM (SELECT s.hypothesis_id, min(s.experiment_id::text)::uuid AS experiment_id, min(s.unit) AS unit
            FROM public.stage_units(p_mandate, ARRAY[p_stage]) s
           WHERE p_experiments IS NULL OR s.experiment_id = ANY (p_experiments)
           GROUP BY s.hypothesis_id
          HAVING count(*) = 1) u;
$$;
--> statement-breakpoint
-- Whether a cited data experiment is the mandate's, of the given source and an allowed window,
-- and holds in full; raises otherwise.
CREATE FUNCTION require_data(ref jsonb, p_mandate uuid, p_windows text[], p_source text) RETURNS public.experiments
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  data public.experiments%ROWTYPE;
BEGIN
  IF NOT public.has_exact_keys(ref, ARRAY['experimentId', 'specificationHash']) THEN
    RAISE EXCEPTION 'an experiment cites its data by id and hash' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO data FROM public.experiments
   WHERE id = (ref ->> 'experimentId')::uuid AND specification_hash = ref ->> 'specificationHash';
  IF coalesce(data.id IS NULL OR data.methodology <> 'procurement-data-v1' OR data.origin <> 'platform'
       OR (data.specification::jsonb) #>> '{mandate,id}' <> p_mandate::text
       OR (data.specification::jsonb) ->> 'source' <> p_source, true) THEN
    RAISE EXCEPTION 'an experiment cites its mandate''s data' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ((data.specification::jsonb) ->> 'window' = ANY (p_windows)) THEN
    RAISE EXCEPTION 'an experiment reads only the windows its stage may read' USING ERRCODE = 'EH002';
  END IF;
  IF NOT public.experiment_held(data.id) THEN
    RAISE EXCEPTION 'an experiment reads only data every unit of which is counted and verified'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN data;
END;
$$;
--> statement-breakpoint
-- ----------------------------------------------------------------- mandates
-- A hypothesis mandate's figures the database relies on are present and coherent (the module
-- validates the whole content; this is the database's own floor).
CREATE FUNCTION check_hypothesis_mandate() RETURNS trigger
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
CREATE TRIGGER research_mandates_check_hypothesis BEFORE INSERT OR UPDATE ON research_mandates
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis_mandate();
--> statement-breakpoint
-- Activating a hypothesis mandate claims its confirmation window, for good: no other mandate
-- or version may confirm on an overlapping window (5.1, 5).
CREATE FUNCTION claim_confirmation_window() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  content jsonb;
BEGIN
  content := NEW.content::jsonb;
  IF content ->> 'kind' IS DISTINCT FROM 'hypothesis-research-v1' OR NEW.status <> 'active' OR OLD.status <> 'registered' THEN
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO public.confirmation_windows (mandate_id, window_from, window_to)
      VALUES (NEW.id, (content #>> '{data,windows,confirmation,from}')::date,
              (content #>> '{data,windows,confirmation,to}')::date);
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'the confirmation window overlaps one another mandate has claimed' USING ERRCODE = 'EW001';
  END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER research_mandates_claim_window AFTER UPDATE OF status ON research_mandates
  FOR EACH ROW EXECUTE FUNCTION claim_confirmation_window();
--> statement-breakpoint
-- ------------------------------------------------------------------ members
-- A hypothesis mandate's members (called from check_mandate_member): one collector reading
-- its slice; one challenger per declared challenge; one first-generation proposer per
-- declared generator; refinements of first-generation proposers whose claims survived
-- exploration, once per method, before the freeze. Within the mandate's agents and generations.
CREATE FUNCTION check_hypothesis_member(member public.mandate_members, mandate public.research_mandates) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  content jsonb := mandate.content::jsonb;
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  parameters jsonb;
  parent public.mandate_members%ROWTYPE;
  parent_version public.strategy_versions%ROWTYPE;
  declaration jsonb;
BEGIN
  SELECT * INTO agent FROM public.agents WHERE id = member.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = member.strategy_version_id;
  parameters := version.definition -> 'parameters';
  IF coalesce(agent.id IS NULL OR agent.strategy_version_id IS DISTINCT FROM member.strategy_version_id
       OR agent.created_at < mandate.activated_at OR agent.status NOT IN ('registered', 'researching')
       OR agent.created_by IS DISTINCT FROM mandate.supervisor_id
       OR NOT public.has_exact_keys(version.definition, ARRAY['kind', 'parameters'])
       OR version.kind IS DISTINCT FROM CASE member.role WHEN 'collector' THEN 'procurement-collector-v1'
                                                         WHEN 'proposer' THEN 'hypothesis-generator-v1'
                                                         WHEN 'challenger' THEN 'hypothesis-challenger-v1' END, true) THEN
    RAISE EXCEPTION 'a member is a new agent, created for the mandate, with its role''s kind of strategy'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM public.mandate_members WHERE mandate_id = mandate.id)
     >= (content #>> '{population,maxAgents}')::integer THEN
    RAISE EXCEPTION 'the mandate''s agent limit holds' USING ERRCODE = 'EP001';
  END IF;
  IF (member.role <> 'proposer' OR member.generation = 0)
     AND (member.generation <> 0 OR member.parent_member_id IS NOT NULL) THEN
    RAISE EXCEPTION 'the first generation has no parents' USING ERRCODE = 'check_violation';
  END IF;
  IF member.role = 'collector' THEN
    IF parameters IS DISTINCT FROM jsonb_build_object('source', 'ted', 'cpvDivisions', content #> '{data,cpvDivisions}',
                                                       'countries', content #> '{data,countries}')
       OR EXISTS (SELECT 1 FROM public.mandate_members WHERE mandate_id = mandate.id AND role = 'collector') THEN
      RAISE EXCEPTION 'a mandate has one collector, reading its slice' USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  IF member.role = 'challenger' THEN
    IF coalesce(NOT public.has_exact_keys(parameters, ARRAY['challenge'])
         OR NOT ((content #> '{testing,challenges,kinds}') ? (parameters ->> 'challenge'))
         OR EXISTS (SELECT 1 FROM public.mandate_members m JOIN public.strategy_versions v ON v.id = m.strategy_version_id
                     WHERE m.mandate_id = mandate.id AND m.role = 'challenger'
                       AND v.definition #>> '{parameters,challenge}' = parameters ->> 'challenge'), true) THEN
      RAISE EXCEPTION 'a challenger runs one of the mandate''s challenges, one challenger each'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  IF public.hypothesis_frozen(mandate.id) THEN
    RAISE EXCEPTION 'nominations are frozen: no proposer joins the mandate' USING ERRCODE = 'EH001';
  END IF;
  IF member.generation = 0 THEN
    SELECT d INTO declaration FROM jsonb_array_elements(content -> 'generators') d
     WHERE d ->> 'kind' = parameters ->> 'generator';
    IF coalesce(declaration IS NULL
         OR parameters IS DISTINCT FROM (declaration - 'kind') || jsonb_build_object('generator', declaration ->> 'kind')
         OR EXISTS (SELECT 1 FROM public.mandate_members m JOIN public.strategy_versions v ON v.id = m.strategy_version_id
                     WHERE m.mandate_id = mandate.id AND m.role = 'proposer' AND m.generation = 0
                       AND v.definition #>> '{parameters,generator}' = parameters ->> 'generator'), true) THEN
      RAISE EXCEPTION 'a first-generation proposer is one of the mandate''s declared generators, once'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  SELECT * INTO parent FROM public.mandate_members WHERE id = member.parent_member_id;
  SELECT * INTO parent_version FROM public.strategy_versions WHERE id = parent.strategy_version_id;
  IF coalesce(member.generation <> 1 OR member.generation >= (content #>> '{population,maxGenerations}')::integer
       OR NOT public.has_exact_keys(parameters, ARRAY['generator', 'base', 'method', 'proposals'])
       OR parameters ->> 'generator' <> 'refinement'
       OR (parameters ->> 'proposals')::integer > (content #>> '{refinement,proposals}')::integer
       OR parent.id IS NULL OR parent.mandate_id <> mandate.id OR parent.role <> 'proposer' OR parent.generation <> 0
       OR parameters ->> 'base' IS DISTINCT FROM parent_version.definition #>> '{parameters,generator}'
       OR NOT EXISTS (SELECT 1 FROM public.hypotheses h
                       WHERE h.proposer_member_id = parent.id AND NOT public.hypothesis_has(h.id, 'refuted-in-exploration'))
       OR EXISTS (SELECT 1 FROM public.mandate_members m JOIN public.strategy_versions v ON v.id = m.strategy_version_id
                   WHERE m.parent_member_id = parent.id AND v.definition #>> '{parameters,method}' = parameters ->> 'method'), true) THEN
    RAISE EXCEPTION 'a refinement varies a first-generation proposer whose claims survived exploration, once per method'
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;
--> statement-breakpoint
-- -------------------------------------------------------------- experiments
-- A hypothesis mandate's experiment is its member's, and reads only what its stage may read
-- (5.1): the information-set table, enforced on every input.
CREATE FUNCTION check_hypothesis_experiment() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  spec jsonb;
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  member public.mandate_members%ROWTYPE;
  agent public.agents%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  pin jsonb;
  stage text;
  win text;
  ref jsonb;
  item jsonb;
  h public.hypotheses%ROWTYPE;
  confirmation public.hypothesis_batches%ROWTYPE;
  registration public.hypothesis_batches%ROWTYPE;
  scoring public.hypothesis_batches%ROWTYPE;
  registered jsonb;
  unit text;
  lo date;
  hi date;
  data_windows text[];
  package_windows text[];
  role_needed text;
  covered date[];
  needed_end date;
  bad integer;
  cited uuid[];
  tested uuid[];
BEGIN
  IF NEW.origin <> 'platform'
     OR NEW.methodology NOT IN ('procurement-data-v1', 'hypothesis-generate-v1', 'hypothesis-test-v1') THEN
    RETURN NEW;
  END IF;
  PERFORM public.require_current_snapshot();
  spec := NEW.specification::jsonb;
  -- Serialised with the mandate's freeze and batches: no experiment slips past a stage's end.
  SELECT * INTO mandate FROM public.research_mandates WHERE id = (spec #>> '{mandate,id}')::uuid FOR UPDATE;
  IF mandate.id IS NULL OR NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'research runs only under a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  content := mandate.content::jsonb;
  pin := spec #> '{members,0}';
  SELECT * INTO member FROM public.mandate_members
   WHERE mandate_id = mandate.id AND agent_id = (pin ->> 'agentId')::uuid;
  SELECT * INTO agent FROM public.agents WHERE id = member.agent_id;
  SELECT * INTO version FROM public.strategy_versions WHERE id = member.strategy_version_id;
  IF coalesce(content ->> 'kind' IS DISTINCT FROM 'hypothesis-research-v1'
       OR spec #>> '{mandate,contentHash}' IS DISTINCT FROM mandate.content_hash
       OR jsonb_array_length(spec -> 'members') <> 1 OR member.id IS NULL
       OR spec ->> 'engineVersion' IS DISTINCT FROM 'eae-hypothesis-1'
       OR spec -> 'evaluation' IS DISTINCT FROM 'null'::jsonb
       OR pin ->> 'agentSlug' IS DISTINCT FROM agent.slug
       OR pin ->> 'strategyVersionId' IS DISTINCT FROM version.id::text
       OR pin ->> 'strategyContentHash' IS DISTINCT FROM version.content_hash
       OR pin -> 'strategy' IS DISTINCT FROM version.definition
       OR NEW.slug IS DISTINCT FROM 'research-' || left(mandate.content_hash, 10) || '-' || agent.ordinal::text
                                    || '-' || left(NEW.specification_hash, 8), true) THEN
    RAISE EXCEPTION 'a hypothesis experiment is its member''s, under its mandate, with its strategy as registered'
      USING ERRCODE = 'check_violation';
  END IF;
  confirmation := public.hypothesis_batch_of(mandate.id, 'confirmation');
  registration := public.hypothesis_batch_of(mandate.id, 'forward-registration');
  scoring := public.hypothesis_batch_of(mandate.id, 'forward-scoring');

  -- Data: the mandate's slice of one window, read by its collector (or the XML challenger's packages).
  IF NEW.methodology = 'procurement-data-v1' THEN
    win := spec ->> 'window';
    IF coalesce(NOT (member.role = 'collector'
                     OR (member.role = 'challenger' AND spec ->> 'source' = 'packages'
                         AND version.definition #>> '{parameters,challenge}' = 'xml-rederivation'))
         OR spec ->> 'source' NOT IN ('search', 'packages')
         OR spec -> 'cpvDivisions' IS DISTINCT FROM content #> '{data,cpvDivisions}'
         OR spec -> 'countries' IS DISTINCT FROM content #> '{data,countries}'
         OR spec ->> 'purpose' IS DISTINCT FROM CASE WHEN win = 'exploration' THEN 'exploratory' ELSE 'confirmatory' END
         OR (SELECT count(*) FROM jsonb_array_elements_text(spec -> 'units'))
            <> (SELECT count(DISTINCT u) FROM jsonb_array_elements_text(spec -> 'units') u), true) THEN
      RAISE EXCEPTION 'a data experiment reads the mandate''s slice, each unit once, as its collector'
        USING ERRCODE = 'check_violation';
    END IF;
    IF win = 'exploration' THEN
      lo := (content #>> '{data,windows,exploration,from}')::date;
      hi := (content #>> '{data,windows,exploration,to}')::date;
    ELSIF win = 'confirmation' THEN
      IF NOT public.hypothesis_frozen(mandate.id) THEN
        RAISE EXCEPTION 'the confirmation window is read only after nominations freeze' USING ERRCODE = 'EH002';
      END IF;
      -- A challenger reads it only for the confirmed claims' challenges: after the batch (6, 3).
      IF member.role = 'challenger' AND confirmation.id IS NULL THEN
        RAISE EXCEPTION 'a challenger reads the confirmation window only after the confirmatory batch'
          USING ERRCODE = 'EH002';
      END IF;
      lo := (content #>> '{data,windows,confirmation,from}')::date;
      hi := (content #>> '{data,windows,confirmation,to}')::date;
    ELSIF win = 'forward' THEN
      IF registration.id IS NULL OR spec ->> 'source' <> 'search' THEN
        RAISE EXCEPTION 'the forward window is read only after the predictions are registered' USING ERRCODE = 'EH002';
      END IF;
      SELECT min((r ->> 'windowFrom')::date), max((r ->> 'extendedTo')::date) INTO lo, hi
        FROM jsonb_array_elements((registration.document::jsonb) -> 'registrations') r;
      -- Only days already past: the forward window is read as it is published, never ahead.
      hi := least(hi, public.utc_today() - 1);
    ELSE
      RAISE EXCEPTION 'a data experiment reads one of the three windows' USING ERRCODE = 'check_violation';
    END IF;
    FOR unit IN SELECT jsonb_array_elements_text(spec -> 'units') LOOP
      IF spec ->> 'source' = 'search' THEN
        IF unit !~ '^\d{4}-\d{2}-\d{2}$' OR lo IS NULL OR unit::date < lo OR unit::date > hi THEN
          RAISE EXCEPTION 'a data experiment''s days lie in its window' USING ERRCODE = 'EH002';
        END IF;
      ELSIF unit !~ '^[0-9]{9}$' OR left(unit, 4)::integer < extract(year FROM lo)
            OR left(unit, 4)::integer > extract(year FROM hi)
            -- An issue is read only if the same window's search data reported it, as it holds
            -- (counted and verified by another login): a package of another window's days is
            -- never fetched under this window's name, nor on a day's unverified result.
            OR NOT EXISTS (
              SELECT 1 FROM public.experiments e
                JOIN public.execution_attempts a ON a.experiment_id = e.id AND a.role = 'counted' AND a.status = 'completed'
               WHERE e.methodology = 'procurement-data-v1' AND e.origin = 'platform'
                 AND (e.specification::jsonb) #>> '{mandate,id}' = mandate.id::text
                 AND (e.specification::jsonb) ->> 'window' = win
                 AND (e.specification::jsonb) ->> 'source' = 'search'
                 AND public.held_result(e.id, a.unit_index) ->> 'issue' = unit) THEN
        RAISE EXCEPTION 'a data experiment''s packages lie in its window' USING ERRCODE = 'EH002';
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;

  -- A generator's run: before the freeze, once per proposer, from exploration data and results only.
  IF NEW.methodology = 'hypothesis-generate-v1' THEN
    IF coalesce(member.role <> 'proposer' OR (spec ->> 'generation')::integer IS DISTINCT FROM member.generation
         OR spec ->> 'purpose' IS DISTINCT FROM 'exploratory'
         OR NOT public.has_exact_keys(spec -> 'information', ARRAY['data', 'results', 'shown']), true) THEN
      RAISE EXCEPTION 'a generator''s run is its proposer''s, of its generation' USING ERRCODE = 'check_violation';
    END IF;
    IF public.hypothesis_frozen(mandate.id) THEN
      RAISE EXCEPTION 'nominations are frozen: no claim is proposed for this mandate' USING ERRCODE = 'EH001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.experiments e
                WHERE e.methodology = 'hypothesis-generate-v1' AND e.origin = 'platform'
                  AND (e.specification::jsonb) #>> '{members,0,agentId}' = member.agent_id::text) THEN
      RAISE EXCEPTION 'a proposer runs once' USING ERRCODE = 'check_violation';
    END IF;
    FOR ref IN SELECT value FROM jsonb_array_elements(spec #> '{information,data}') LOOP
      PERFORM public.require_data(ref, mandate.id, ARRAY['exploration'], 'search');
    END LOOP;
    IF member.generation = 0 AND (jsonb_array_length(spec #> '{information,results}') > 0
                                  OR jsonb_array_length(spec #> '{information,shown}') > 0) THEN
      RAISE EXCEPTION 'the first generation is shown no results' USING ERRCODE = 'EH002';
    END IF;
    cited := '{}';
    FOR ref IN SELECT value FROM jsonb_array_elements(spec #> '{information,results}') LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.experiments e
         WHERE e.id = (ref ->> 'experimentId')::uuid AND e.specification_hash = ref ->> 'specificationHash'
           AND e.methodology = 'hypothesis-test-v1' AND e.origin = 'platform'
           AND (e.specification::jsonb) #>> '{mandate,id}' = mandate.id::text
           AND (e.specification::jsonb) ->> 'window' = 'exploration'
           AND (e.specification::jsonb) ->> 'stage' IN ('screen', 'challenge-exploration')) THEN
        RAISE EXCEPTION 'a generator is shown only exploration-window results' USING ERRCODE = 'EH002';
      END IF;
      cited := cited || (ref ->> 'experimentId')::uuid;
    END LOOP;
    -- What it is shown is exactly what those results say, for earlier generations' claims.
    SELECT count(*) INTO bad FROM jsonb_array_elements(spec #> '{information,shown}') s(v)
      LEFT JOIN public.hypotheses x ON x.id = (s.v ->> 'hypothesisId')::uuid AND x.mandate_id = mandate.id
      LEFT JOIN public.claim_results(mandate.id, 'screen', cited) r ON r.hypothesis_id = x.id
     WHERE NOT coalesce(x.id IS NOT NULL AND x.generation < member.generation
             AND x.claim::jsonb = s.v -> 'claim'
             AND public.result_estimate(r.result, x.family) = coalesce(s.v -> 'estimate', 'null'::jsonb)
             AND public.result_lower80(r.result, x.family) = coalesce(s.v -> 'lower80', 'null'::jsonb)
             AND r.result IS NOT NULL
             AND (s.v -> 'refutedInExploration') = to_jsonb(public.hypothesis_has(x.id, 'refuted-in-exploration')), false);
    IF bad > 0 THEN
      RAISE EXCEPTION 'a generator is shown earlier claims exactly as their exploration results stand'
        USING ERRCODE = 'EH002';
    END IF;
    RETURN NEW;
  END IF;

  -- Tests: one stage of 5.1 or 5.2, by the member and on the windows the stage may read.
  stage := spec ->> 'stage';
  win := spec ->> 'window';
  role_needed := CASE WHEN stage LIKE 'challenge-%' THEN 'challenger' ELSE 'collector' END;
  data_windows := CASE stage
    WHEN 'screen' THEN ARRAY['exploration'] WHEN 'challenge-exploration' THEN ARRAY['exploration']
    WHEN 'confirm' THEN ARRAY['confirmation'] WHEN 'placebo' THEN ARRAY['confirmation']
    WHEN 'challenge-confirmation' THEN ARRAY['exploration', 'confirmation']
    WHEN 'forward-power' THEN ARRAY['exploration', 'confirmation']
    WHEN 'forward-count' THEN ARRAY['forward']
    WHEN 'forward-score' THEN ARRAY['forward', 'confirmation'] END;
  package_windows := CASE
    WHEN stage = 'challenge-exploration' AND version.definition #>> '{parameters,challenge}' = 'xml-rederivation' THEN ARRAY['exploration']
    WHEN stage = 'challenge-confirmation' AND version.definition #>> '{parameters,challenge}' = 'xml-rederivation' THEN ARRAY['confirmation']
    ELSE ARRAY[]::text[] END;
  IF coalesce(data_windows IS NULL OR member.role <> role_needed
       OR win IS DISTINCT FROM CASE WHEN stage IN ('screen', 'challenge-exploration') THEN 'exploration'
                                    WHEN stage IN ('forward-count', 'forward-score') THEN 'forward'
                                    ELSE 'confirmation' END
       OR spec ->> 'purpose' IS DISTINCT FROM CASE WHEN win = 'exploration' THEN 'exploratory' ELSE 'confirmatory' END
       OR (stage = 'placebo') <> (spec -> 'placeboCopies' <> 'null'::jsonb)
       OR (stage = 'placebo' AND spec -> 'placeboCopies' IS DISTINCT FROM content #> '{testing,placebo,copies}')
       OR (stage NOT IN ('forward-count', 'forward-score') AND jsonb_array_length(spec -> 'registrations') > 0)
       OR (stage = 'forward-power') <> (spec -> 'plannedFrom' <> 'null'::jsonb)
       OR (stage = 'forward-power' AND (spec ->> 'plannedFrom')::date <= public.utc_today())
       OR (jsonb_array_length(spec -> 'packages') > 0 AND cardinality(package_windows) = 0)
       OR (SELECT count(*) FROM jsonb_array_elements(spec -> 'claims'))
          <> (SELECT count(DISTINCT c ->> 'hypothesisId') FROM jsonb_array_elements(spec -> 'claims') c), true) THEN
    RAISE EXCEPTION 'a test is its stage''s: its member, window, copies and registrations'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Where the stage stands in the mandate.
  IF stage IN ('screen', 'challenge-exploration') AND public.hypothesis_frozen(mandate.id) THEN
    RAISE EXCEPTION 'nominations are frozen: exploration is over' USING ERRCODE = 'EH001';
  ELSIF stage IN ('confirm', 'placebo') AND (NOT public.hypothesis_frozen(mandate.id) OR confirmation.id IS NOT NULL) THEN
    RAISE EXCEPTION 'the confirmatory tests run once nominations freeze, before the batch' USING ERRCODE = 'EH002';
  ELSIF stage IN ('challenge-confirmation', 'forward-power') AND (confirmation.id IS NULL OR registration.id IS NOT NULL) THEN
    RAISE EXCEPTION 'confirmed claims are challenged and powered after the batch, before forward registration'
      USING ERRCODE = 'EH002';
  ELSIF stage IN ('forward-count', 'forward-score') AND (registration.id IS NULL OR scoring.id IS NOT NULL) THEN
    RAISE EXCEPTION 'the forward window is assessed after registration, before scoring' USING ERRCODE = 'EH002';
  END IF;
  IF stage = 'placebo' AND (
       EXISTS (SELECT 1 FROM public.experiments e
                WHERE e.methodology = 'hypothesis-test-v1' AND e.origin = 'platform'
                  AND (e.specification::jsonb) #>> '{mandate,id}' = mandate.id::text
                  AND (e.specification::jsonb) ->> 'stage' = 'placebo')
       OR jsonb_array_length(spec -> 'claims')
          <> (SELECT count(*) FROM public.hypothesis_decisions WHERE mandate_id = mandate.id AND kind = 'nominated')) THEN
    RAISE EXCEPTION 'the placebo copies run once, on every nominated claim' USING ERRCODE = 'EH001';
  END IF;
  FOR ref IN SELECT value FROM jsonb_array_elements(spec -> 'data') LOOP
    PERFORM public.require_data(ref, mandate.id, data_windows, 'search');
  END LOOP;
  FOR ref IN SELECT value FROM jsonb_array_elements(spec -> 'packages') LOOP
    PERFORM public.require_data(ref, mandate.id, package_windows, 'packages');
  END LOOP;
  -- The claims this stage already tested (a challenge: with this kind), read once for every claim.
  SELECT coalesce(array_agg(DISTINCT s.hypothesis_id), '{}') INTO tested
    FROM public.stage_units(mandate.id, ARRAY[stage]) s
   WHERE stage NOT LIKE 'challenge-%' OR s.challenge = version.definition #>> '{parameters,challenge}';
  FOR item IN SELECT value FROM jsonb_array_elements(spec -> 'claims') LOOP
    SELECT * INTO h FROM public.hypotheses
     WHERE id = (item ->> 'hypothesisId')::uuid AND mandate_id = mandate.id;
    IF coalesce(h.id IS NULL OR h.claim_hash <> item ->> 'claimHash' OR h.claim::jsonb <> item -> 'claim'
         OR NOT ((spec -> 'families') ? h.family), true) THEN
      RAISE EXCEPTION 'a test tests registered claims, as registered' USING ERRCODE = 'check_violation';
    END IF;
    -- Each stage tests a claim once (a challenge: once per kind; a count: at week 8 and, if extended, 16).
    IF stage <> 'forward-count' AND h.id = ANY (tested) THEN
      RAISE EXCEPTION 'a stage tests a claim once' USING ERRCODE = 'EH001';
    END IF;
    IF coalesce(CASE stage
         WHEN 'screen' THEN false
         WHEN 'challenge-exploration' THEN h.proposer_member_id = member.id OR public.hypothesis_latest(h.id) IS NOT NULL
         WHEN 'confirm' THEN public.hypothesis_latest(h.id) IS DISTINCT FROM 'nominated'
         WHEN 'placebo' THEN public.hypothesis_latest(h.id) IS DISTINCT FROM 'nominated'
         WHEN 'challenge-confirmation' THEN public.hypothesis_latest(h.id) IS DISTINCT FROM 'confirmed'
                                            OR h.proposer_member_id = member.id
         WHEN 'forward-power' THEN public.hypothesis_latest(h.id) IS DISTINCT FROM 'confirmed'
         ELSE public.hypothesis_latest(h.id) NOT IN ('forward-registered', 'forward-extended') END, true) THEN
      RAISE EXCEPTION 'a stage tests only the claims that have reached it, by agents that did not propose them'
        USING ERRCODE = 'check_violation';
    END IF;
    IF stage IN ('forward-count', 'forward-score') THEN
      SELECT r INTO registered FROM jsonb_array_elements((registration.document::jsonb) -> 'registrations') r
       WHERE r ->> 'hypothesisId' = h.id::text;
      IF NOT ((spec -> 'registrations') @> jsonb_build_array(registered)) THEN
        RAISE EXCEPTION 'a forward test carries each claim''s registration as it was fixed' USING ERRCODE = 'check_violation';
      END IF;
      needed_end := CASE WHEN public.hypothesis_has(h.id, 'forward-extended') THEN (registered ->> 'extendedTo')::date
                         ELSE (registered ->> 'windowTo')::date END;
      IF public.utc_today() <= needed_end THEN
        RAISE EXCEPTION 'a forward window is assessed only once it has closed' USING ERRCODE = 'EH002';
      END IF;
      IF stage = 'forward-count' AND EXISTS (
           SELECT 1 FROM public.stage_units(mandate.id, ARRAY['forward-count']) s
            JOIN public.experiments e ON e.id = s.experiment_id
           WHERE s.hypothesis_id = h.id
             AND (NOT public.hypothesis_has(h.id, 'forward-extended')
                  OR EXISTS (SELECT 1 FROM public.hypothesis_decisions d
                              WHERE d.hypothesis_id = h.id AND d.kind = 'forward-extended'
                                AND d.recorded_at < e.created_at))) THEN
        RAISE EXCEPTION 'a forward window''s lots are counted at its end, and once more if extended'
          USING ERRCODE = 'EH001';
      END IF;
      -- Every day of the window, as published, is read.
      SELECT array_agg(DISTINCT u::date) INTO covered
        FROM jsonb_array_elements(spec -> 'data') d(ref), public.experiments e, jsonb_array_elements_text((e.specification::jsonb) -> 'units') u
       WHERE e.id = (d.ref ->> 'experimentId')::uuid AND (e.specification::jsonb) ->> 'window' = 'forward';
      IF EXISTS (SELECT 1 FROM generate_series((registered ->> 'windowFrom')::date, needed_end, interval '1 day') g
                  WHERE NOT (g::date = ANY (coalesce(covered, '{}')))) THEN
        RAISE EXCEPTION 'a forward test reads every day of its window' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER experiments_check_research_hypothesis BEFORE INSERT ON experiments
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis_experiment();
--> statement-breakpoint
-- A hypothesis result is its unit's: its date, issue, claim, stage and copy are its
-- experiment's; a package lies in its window by the date its XML states; a forward count
-- carries counts only, never outcomes (5.2).
CREATE FUNCTION check_hypothesis_result() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  experiment public.experiments%ROWTYPE;
  spec jsonb;
  content jsonb;
  mandate_content jsonb;
  expected text;
  claim jsonb;
BEGIN
  IF NEW.kind NOT IN ('procurement-day', 'procurement-package', 'hypothesis-proposals', 'hypothesis-test',
                      'hypothesis-placebo') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO experiment FROM public.experiments WHERE id = NEW.experiment_id;
  spec := experiment.specification::jsonb;
  content := NEW.content::jsonb;
  expected := CASE experiment.methodology
    WHEN 'procurement-data-v1' THEN CASE spec ->> 'source' WHEN 'search' THEN 'procurement-day' ELSE 'procurement-package' END
    WHEN 'hypothesis-generate-v1' THEN 'hypothesis-proposals'
    WHEN 'hypothesis-test-v1' THEN CASE WHEN spec ->> 'stage' = 'placebo' THEN 'hypothesis-placebo' ELSE 'hypothesis-test' END END;
  IF coalesce(NEW.kind <> expected OR content ->> 'kind' IS DISTINCT FROM NEW.kind
       OR (content ->> 'unit')::integer IS DISTINCT FROM NEW.unit_index
       OR content ->> 'agentId' IS DISTINCT FROM spec #>> '{members,0,agentId}', true) THEN
    RAISE EXCEPTION 'a result is its unit''s' USING ERRCODE = 'check_violation';
  END IF;
  SELECT m.content::jsonb INTO mandate_content FROM public.research_mandates m WHERE m.id = (spec #>> '{mandate,id}')::uuid;
  IF NEW.kind = 'procurement-day' THEN
    IF content ->> 'date' IS DISTINCT FROM (spec -> 'units') ->> NEW.unit_index
       OR content ->> 'window' IS DISTINCT FROM spec ->> 'window' THEN
      RAISE EXCEPTION 'a day''s result is its unit''s day, in its window' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.kind = 'procurement-package' THEN
    IF coalesce(content ->> 'issue' IS DISTINCT FROM (spec -> 'units') ->> NEW.unit_index
         OR (content ->> 'date')::date < (mandate_content #>> ARRAY['data', 'windows', spec ->> 'window', 'from'])::date
         OR (content ->> 'date')::date > (mandate_content #>> ARRAY['data', 'windows', spec ->> 'window', 'to'])::date, true) THEN
      RAISE EXCEPTION 'a package''s result is its unit''s issue, published in its window' USING ERRCODE = 'EH002';
    END IF;
  ELSIF NEW.kind = 'hypothesis-test' THEN
    claim := (spec -> 'claims') -> NEW.unit_index;
    IF coalesce(content ->> 'stage' IS DISTINCT FROM spec ->> 'stage'
         OR content ->> 'window' IS DISTINCT FROM spec ->> 'window'
         OR content ->> 'hypothesisId' IS DISTINCT FROM claim ->> 'hypothesisId'
         OR content ->> 'claimHash' IS DISTINCT FROM claim ->> 'claimHash'
         OR ((spec ->> 'stage') LIKE 'challenge-%') <> (content -> 'challenge' <> 'null'::jsonb)
         OR (content #>> '{challenge,kind}') IS DISTINCT FROM CASE WHEN (spec ->> 'stage') LIKE 'challenge-%'
              THEN spec #>> '{members,0,strategy,parameters,challenge}' END
         OR ((spec ->> 'stage') = 'forward-power') <> (content -> 'power' <> 'null'::jsonb)
         OR ((spec ->> 'stage') IN ('forward-count', 'forward-score')) <> (content -> 'count' <> 'null'::jsonb)
         OR ((spec ->> 'stage') = 'forward-count'
             AND (content -> 'thin' <> 'null'::jsonb OR content -> 'premium' <> 'null'::jsonb
                  OR content -> 'brierSkill' <> 'null'::jsonb)), true) THEN
      RAISE EXCEPTION 'a test''s result is its unit''s claim, at its stage; a forward count carries no outcome'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.kind = 'hypothesis-placebo' THEN
    IF coalesce((content ->> 'copy')::integer IS DISTINCT FROM NEW.unit_index
         OR jsonb_array_length(content -> 'pValues') <> jsonb_array_length(spec -> 'claims')
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(spec -> 'claims') c
                     WHERE NOT ((content -> 'pValues') @> jsonb_build_array(jsonb_build_object('hypothesisId', c ->> 'hypothesisId')))), true) THEN
      RAISE EXCEPTION 'a placebo copy tests every claim of its experiment' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.unit_index <> 0 THEN
    RAISE EXCEPTION 'a generator''s run is one unit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_results_check_hypothesis BEFORE INSERT ON execution_results
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis_result();
--> statement-breakpoint
-- ---------------------------------------------------------------- registry
-- A claim is registered by the loop, by its canonical form's hash, from its proposer's
-- counted and verified proposals, before the freeze and within H (5.1, 1).
CREATE FUNCTION check_hypothesis() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  experiment public.experiments%ROWTYPE;
  spec jsonb;
  member public.mandate_members%ROWTYPE;
  version public.strategy_versions%ROWTYPE;
  result jsonb;
  proposal jsonb;
  claim jsonb;
  registered integer;
BEGIN
  PERFORM public.require_current_snapshot();
  -- Registrations of a mandate are serialised on its row: H holds under concurrency.
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  IF mandate.id IS NULL OR NOT public.mandate_in_force(mandate) THEN
    RAISE EXCEPTION 'claims are registered only under a mandate in force' USING ERRCODE = 'EM001';
  END IF;
  content := mandate.content::jsonb;
  IF content ->> 'kind' IS DISTINCT FROM 'hypothesis-research-v1' THEN
    RAISE EXCEPTION 'claims are registered under hypothesis mandates' USING ERRCODE = 'check_violation';
  END IF;
  IF public.is_evaluator_login() THEN
    RAISE EXCEPTION 'the loop registers claims; an evaluation login decides them' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF public.hypothesis_frozen(mandate.id) THEN
    RAISE EXCEPTION 'nominations are frozen: a new claim waits for a later mandate and window' USING ERRCODE = 'EH001';
  END IF;
  BEGIN
    claim := NEW.claim::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a claim is JSON' USING ERRCODE = 'check_violation';
  END;
  IF coalesce(NOT public.claim_in_slice(claim, content) OR NEW.claim <> public.canonical_claim_text(claim)
       OR NEW.family <> claim ->> 'family', true) THEN
    RAISE EXCEPTION 'a claim is typed, in canonical form and in the mandate''s slice' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO experiment FROM public.experiments WHERE id = NEW.proposal_experiment_id;
  spec := experiment.specification::jsonb;
  SELECT * INTO member FROM public.mandate_members WHERE id = NEW.proposer_member_id;
  result := public.held_result(experiment.id, 0);
  SELECT p INTO proposal FROM jsonb_array_elements(result -> 'proposals') p WHERE p -> 'claim' = claim LIMIT 1;
  IF coalesce(experiment.methodology <> 'hypothesis-generate-v1' OR experiment.origin <> 'platform'
       OR spec #>> '{mandate,id}' <> mandate.id::text
       OR member.mandate_id <> mandate.id OR member.role <> 'proposer'
       OR spec #>> '{members,0,agentId}' <> member.agent_id::text
       OR NEW.generation <> member.generation OR result IS NULL OR proposal IS NULL
       OR NEW.rationale <> proposal ->> 'rationale' OR NEW.parents <> proposal -> 'parents', true) THEN
    RAISE EXCEPTION 'a claim is registered from its proposer''s counted, verified proposals, as proposed'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Its parents are earlier claims its proposer was shown; a first generation has none.
  IF jsonb_typeof(NEW.parents) <> 'array' OR (member.generation = 0 AND jsonb_array_length(NEW.parents) > 0)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(NEW.parents) p
                 WHERE NOT ((spec #> '{information,shown}') @> jsonb_build_array(jsonb_build_object('hypothesisId', p)))) THEN
    RAISE EXCEPTION 'a claim refines only claims its proposer was shown' USING ERRCODE = 'check_violation';
  END IF;
  NEW.information := spec -> 'information';
  -- A model whose training may cover the confirmation window qualifies its claims only forward,
  -- and so does every claim refined from one of them (5.1, model contamination).
  SELECT * INTO version FROM public.strategy_versions WHERE id = member.strategy_version_id;
  NEW.forward_only := coalesce(version.definition #>> '{parameters,generator}' = 'model'
        AND (version.definition #>> '{parameters,model,trainingCutoff}')::date
            >= (content #>> '{data,windows,confirmation,from}')::date, false)
     OR EXISTS (SELECT 1 FROM public.hypotheses p
                 WHERE p.id::text IN (SELECT jsonb_array_elements_text(NEW.parents)) AND p.forward_only);
  SELECT count(*) INTO registered FROM public.hypotheses WHERE mandate_id = mandate.id;
  IF registered >= (content #>> '{testing,hypotheses}')::integer THEN
    RAISE EXCEPTION 'the mandate''s registrations are spent: at most H claims, all generations together'
      USING ERRCODE = 'EH001';
  END IF;
  NEW.ordinal := registered + 1;
  NEW.registered_by := session_user;
  NEW.registered_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hypotheses_check BEFORE INSERT ON hypotheses
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis();
--> statement-breakpoint
CREATE FUNCTION record_hypothesis_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('hypothesis-registered', NEW.proposal_experiment_id, NULL,
    jsonb_build_object('hypothesisId', NEW.id, 'mandateId', NEW.mandate_id, 'ordinal', NEW.ordinal,
      'family', NEW.family, 'claimHash', NEW.claim_hash, 'proposerMemberId', NEW.proposer_member_id,
      'generation', NEW.generation, 'informationHash', encode(sha256(convert_to(NEW.information::text, 'UTF8')), 'hex'),
      'parents', NEW.parents, 'forwardOnly', NEW.forward_only, 'by', NEW.registered_by)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hypotheses_evidence AFTER INSERT ON hypotheses
  FOR EACH ROW EXECUTE FUNCTION record_hypothesis_evidence();
--> statement-breakpoint
-- ------------------------------------------------------------- nominations
-- The nomination rule, recomputed (exploration-lower-bound-v1): within each family, the N
-- claims with the highest exploration lower bound, not refuted in exploration; ties by
-- registration order. Every registered claim must have been screened.
CREATE FUNCTION nomination_rule(p_mandate uuid, p_family text, p_count integer) RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(array_agg(id ORDER BY lower80 DESC, ordinal), '{}') FROM (
    SELECT h.id, h.ordinal, (public.result_lower80(r.result, h.family) #>> '{}')::numeric AS lower80
      FROM public.hypotheses h
      JOIN public.claim_results(p_mandate, 'screen', NULL) r ON r.hypothesis_id = h.id
     WHERE h.mandate_id = p_mandate AND h.family = p_family
       AND NOT public.hypothesis_has(h.id, 'refuted-in-exploration')
       AND public.result_lower80(r.result, h.family) <> 'null'::jsonb
     ORDER BY 3 DESC, h.ordinal
     LIMIT greatest(p_count, 0)) ranked;
$$;
--> statement-breakpoint
-- The freeze (called from check_mandate_event, an evaluation login's insert): every claim
-- screened, the nominations exactly the rule's; afterwards no claim, proposer, nomination or
-- exploration test is accepted. Returns the event's details.
CREATE FUNCTION freeze_nominations(p_mandate uuid) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  fam text;
  expected uuid[];
  actual uuid[];
BEGIN
  SELECT * INTO mandate FROM public.research_mandates WHERE id = p_mandate FOR UPDATE;
  content := mandate.content::jsonb;
  IF coalesce(NOT public.mandate_in_force(mandate) OR content ->> 'kind' <> 'hypothesis-research-v1', true) THEN
    RAISE EXCEPTION 'nominations freeze under a hypothesis mandate in force' USING ERRCODE = 'EM001';
  END IF;
  IF public.hypothesis_frozen(p_mandate) THEN
    RAISE EXCEPTION 'nominations freeze once' USING ERRCODE = 'EH001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hypotheses h
               LEFT JOIN public.claim_results(p_mandate, 'screen', NULL) r ON r.hypothesis_id = h.id
              WHERE h.mandate_id = p_mandate AND r.result IS NULL) THEN
    RAISE EXCEPTION 'every registered claim is screened before nominations freeze' USING ERRCODE = 'check_violation';
  END IF;
  -- Exploration is over only once its population has run: a first-generation proposer for each
  -- declared generator, and every proposer added (refinements too) with its run counted and
  -- verified. Never before the proposers exist, when "every claim is screened" says nothing.
  IF (SELECT count(*) FROM public.mandate_members m
       WHERE m.mandate_id = p_mandate AND m.role = 'proposer' AND m.generation = 0)
       < jsonb_array_length(content -> 'generators')
     OR EXISTS (SELECT 1 FROM public.mandate_members m
                 WHERE m.mandate_id = p_mandate AND m.role = 'proposer'
                   AND NOT EXISTS (SELECT 1 FROM public.experiments e
                                    WHERE e.methodology = 'hypothesis-generate-v1' AND e.origin = 'platform'
                                      AND (e.specification::jsonb) #>> '{members,0,agentId}' = m.agent_id::text
                                      AND public.experiment_held(e.id))) THEN
    RAISE EXCEPTION 'nominations freeze only once every proposer has run, counted and verified'
      USING ERRCODE = 'check_violation';
  END IF;
  FOREACH fam IN ARRAY ARRAY['thin-competition', 'premium'] LOOP
    expected := public.nomination_rule(p_mandate, fam, (content #>> ARRAY['families', fam, 'nominations'])::integer);
    SELECT coalesce(array_agg(d.hypothesis_id ORDER BY d.hypothesis_id), '{}') INTO actual
      FROM public.hypothesis_decisions d JOIN public.hypotheses h ON h.id = d.hypothesis_id
     WHERE d.mandate_id = p_mandate AND d.kind = 'nominated' AND h.family = fam;
    IF (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM unnest(expected) x) <> actual THEN
      RAISE EXCEPTION 'the nominations are the mandate''s rule: each family''s N best exploration lower bounds'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN jsonb_build_object('rule', content #>> '{testing,nominationRule}', 'counters', public.hypothesis_counters(p_mandate));
END;
$$;
--> statement-breakpoint
-- ---------------------------------------------------------------- decisions
-- One decision on one claim: by an evaluation login, one way only, from held results, and in
-- a batch where the batch decides (5.1, 5.2). Its counters are the mandate's at that moment.
CREATE FUNCTION check_hypothesis_decision() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  mandate public.research_mandates%ROWTYPE;
  content jsonb;
  h public.hypotheses%ROWTYPE;
  latest text;
  document jsonb;
  batch public.hypothesis_batches%ROWTYPE;
  cited jsonb;
  result jsonb;
  registered jsonb;
  batch_kind text;
BEGIN
  IF NOT public.is_evaluator_login() THEN
    RAISE EXCEPTION 'only an evaluation login decides a claim' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.require_current_snapshot();
  SELECT * INTO mandate FROM public.research_mandates WHERE id = NEW.mandate_id FOR UPDATE;
  content := mandate.content::jsonb;
  SELECT * INTO h FROM public.hypotheses WHERE id = NEW.hypothesis_id;
  IF coalesce(h.mandate_id <> mandate.id OR content ->> 'kind' <> 'hypothesis-research-v1', true) THEN
    RAISE EXCEPTION 'a decision is on a claim of its mandate' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT public.mandate_in_force(mandate) AND NOT (NEW.kind = 'incomplete' AND NEW.batch_id IS NULL) THEN
    RAISE EXCEPTION 'claims are decided under a mandate in force; after its end, only as incomplete'
      USING ERRCODE = 'EM001';
  END IF;
  BEGIN
    document := NEW.document::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'a decision''s document is JSON' USING ERRCODE = 'check_violation';
  END;
  IF jsonb_typeof(document) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'a decision''s document is an object' USING ERRCODE = 'check_violation';
  END IF;
  NEW.evaluator := session_user;
  NEW.recorded_at := now();
  NEW.counters := public.hypothesis_counters(mandate.id);
  latest := public.hypothesis_latest(h.id);
  IF latest IN ('refuted-in-exploration', 'rejected', 'refuted', 'not-forward-testable', 'forward-validated',
                'forward-failed', 'incomplete') THEN
    RAISE EXCEPTION 'a decided claim is decided for good' USING ERRCODE = 'restrict_violation';
  END IF;
  -- The batch a batch decision belongs to, and the outcome it recomputed for this claim.
  IF NEW.batch_id IS NOT NULL THEN
    SELECT * INTO batch FROM public.hypothesis_batches WHERE id = NEW.batch_id;
    batch_kind := batch.kind;
    IF coalesce(batch.mandate_id <> mandate.id OR NOT ((batch.document::jsonb) -> 'outcomes')
         @> jsonb_build_array(jsonb_build_object('hypothesisId', h.id::text, 'decision', NEW.kind)), true) THEN
      RAISE EXCEPTION 'a batch decision is the batch''s outcome for the claim' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NOT coalesce(CASE NEW.kind
       WHEN 'nominated' THEN latest IS NULL AND NEW.batch_id IS NULL
       WHEN 'refuted-in-exploration' THEN latest IS NULL AND NEW.batch_id IS NULL
       WHEN 'confirmed' THEN latest = 'nominated' AND batch_kind = 'confirmation'
       WHEN 'rejected' THEN latest = 'nominated' AND batch_kind = 'confirmation'
       WHEN 'refuted' THEN latest = 'confirmed' AND NEW.batch_id IS NULL
       WHEN 'not-forward-testable' THEN latest = 'confirmed' AND batch_kind = 'forward-registration'
       WHEN 'forward-registered' THEN latest = 'confirmed' AND batch_kind = 'forward-registration'
       WHEN 'forward-extended' THEN latest = 'forward-registered' AND NEW.batch_id IS NULL
       WHEN 'forward-validated' THEN latest IN ('forward-registered', 'forward-extended') AND batch_kind = 'forward-scoring'
       WHEN 'forward-failed' THEN latest IN ('forward-registered', 'forward-extended') AND batch_kind = 'forward-scoring'
       WHEN 'incomplete' THEN (latest = 'nominated' AND batch_kind = 'confirmation')
                              OR (latest IN ('forward-registered', 'forward-extended') AND batch_kind = 'forward-scoring')
                              OR (NEW.batch_id IS NULL AND NOT public.mandate_in_force(mandate))
       END, false) THEN
    RAISE EXCEPTION 'a claim moves one way, through its stages' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.kind IN ('nominated', 'refuted-in-exploration') AND public.hypothesis_frozen(mandate.id) THEN
    RAISE EXCEPTION 'nominations are frozen' USING ERRCODE = 'EH001';
  END IF;
  IF NEW.kind = 'nominated' THEN
    cited := document -> 'screen';
    result := public.claim_result(mandate.id, h.id, 'screen', NULL);
    IF coalesce(NOT public.has_exact_keys(document, ARRAY['screen']) OR result IS NULL
         OR public.result_lower80(result, h.family) = 'null'::jsonb
         OR cited ->> 'hypothesisId' <> h.id::text
         OR cited -> 'lower80' <> public.result_lower80(result, h.family), true) THEN
      RAISE EXCEPTION 'a nomination rests on the claim''s exploration screen' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM public.hypothesis_decisions d JOIN public.hypotheses x ON x.id = d.hypothesis_id
         WHERE d.mandate_id = mandate.id AND d.kind = 'nominated' AND x.family = h.family)
       >= (content #>> ARRAY['families', h.family, 'nominations'])::integer THEN
      RAISE EXCEPTION 'the family''s nominations are spent: at most N' USING ERRCODE = 'EH001';
    END IF;
  ELSIF NEW.kind IN ('refuted-in-exploration', 'refuted') THEN
    -- An upheld refutation: a challenger's held result, at the claim's stage, that refutes it.
    cited := document -> 'challenge';
    IF coalesce(NOT public.has_exact_keys(document, ARRAY['challenge'])
         OR NOT public.has_exact_keys(cited, ARRAY['experimentId', 'unit']), true) THEN
      RAISE EXCEPTION 'a refutation cites the challenge that refutes the claim' USING ERRCODE = 'check_violation';
    END IF;
    result := public.held_result((cited ->> 'experimentId')::uuid, (cited ->> 'unit')::integer);
    IF coalesce(result ->> 'hypothesisId' <> h.id::text
         OR result ->> 'stage' <> CASE NEW.kind WHEN 'refuted' THEN 'challenge-confirmation' ELSE 'challenge-exploration' END
         OR (result #>> '{challenge,refuted}')::boolean IS NOT TRUE
         OR NOT EXISTS (SELECT 1 FROM public.experiments e WHERE e.id = (cited ->> 'experimentId')::uuid
                         AND (e.specification::jsonb) #>> '{mandate,id}' = mandate.id::text), true) THEN
      RAISE EXCEPTION 'a refutation is upheld only on a counted, verified challenge that refutes the claim'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.kind = 'forward-extended' THEN
    -- Week 8, counts only: too few eligible lots or buyers, and the window has closed.
    SELECT r INTO registered FROM public.hypothesis_batches b, jsonb_array_elements((b.document::jsonb) -> 'registrations') r
     WHERE b.mandate_id = mandate.id AND b.kind = 'forward-registration' AND r ->> 'hypothesisId' = h.id::text;
    cited := document -> 'count';
    result := CASE WHEN public.has_exact_keys(cited, ARRAY['experimentId', 'unit'])
                   THEN public.held_result((cited ->> 'experimentId')::uuid, (cited ->> 'unit')::integer) END;
    IF coalesce(NOT public.has_exact_keys(document, ARRAY['count']) OR registered IS NULL
         OR public.utc_today() <= (registered ->> 'windowTo')::date
         OR result ->> 'hypothesisId' <> h.id::text OR result ->> 'stage' <> 'forward-count'
         OR NOT ((result #>> '{count,eligible}')::integer < (registered ->> 'minimumLots')::integer
                 OR (result #>> '{count,buyers}')::integer < (registered ->> 'minimumBuyers')::integer), true) THEN
      RAISE EXCEPTION 'a window is extended once, at its end, only if too few lots arrived'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hypothesis_decisions_check BEFORE INSERT ON hypothesis_decisions
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis_decision();
--> statement-breakpoint
CREATE FUNCTION record_hypothesis_decision_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('hypothesis-decided', NULL, NULL,
    jsonb_build_object('decisionId', NEW.id, 'sequence', NEW.sequence, 'mandateId', NEW.mandate_id,
      'hypothesisId', NEW.hypothesis_id, 'kind', NEW.kind, 'batchId', NEW.batch_id,
      'documentHash', NEW.document_hash, 'counters', NEW.counters, 'evaluator', NEW.evaluator)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hypothesis_decisions_evidence AFTER INSERT ON hypothesis_decisions
  FOR EACH ROW EXECUTE FUNCTION record_hypothesis_decision_evidence();
--> statement-breakpoint
-- ------------------------------------------------------------------ batches
-- A mandate's batches, one of each kind, recorded by an evaluation login. The database
-- recomputes each from held results and accepts the document only if it states exactly that;
-- the batch's decisions must then follow in the same transaction (checked at commit).
CREATE FUNCTION check_hypothesis_batch() RETURNS trigger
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
    FOR h IN SELECT x.id, x.family, x.claim_hash, x.ordinal, r.result,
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
    -- The declared rule: the K testable claims with the smallest confirmatory p-values; ties by registration order.
    SELECT coalesce(jsonb_agg(c -> 'registration' ORDER BY c ->> 'hypothesisId'), '[]'::jsonb) INTO registrations
      FROM (SELECT c FROM jsonb_array_elements(candidates) c
             ORDER BY (c ->> 'pValue')::numeric, (c ->> 'ordinal')::integer
             LIMIT (content #>> '{testing,forward,predictions}')::integer) chosen(c);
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
--> statement-breakpoint
CREATE TRIGGER hypothesis_batches_check BEFORE INSERT ON hypothesis_batches
  FOR EACH ROW EXECUTE FUNCTION check_hypothesis_batch();
--> statement-breakpoint
CREATE FUNCTION record_hypothesis_batch_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.append_evidence('hypothesis-batch-recorded', NULL, NULL,
    jsonb_build_object('batchId', NEW.id, 'sequence', NEW.sequence, 'mandateId', NEW.mandate_id, 'kind', NEW.kind,
      'documentHash', NEW.document_hash, 'evaluator', NEW.evaluator)::text);
  IF NEW.kind = 'forward-registration' THEN
    INSERT INTO public.mandate_events (mandate_id, kind, member_id, details, recorded_by)
      VALUES (NEW.mandate_id, 'forward-registration-closed', NULL,
        jsonb_build_object('batchId', NEW.id, 'documentHash', NEW.document_hash,
          'registered', jsonb_array_length((NEW.document::jsonb) -> 'registrations')), session_user);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hypothesis_batches_evidence AFTER INSERT ON hypothesis_batches
  FOR EACH ROW EXECUTE FUNCTION record_hypothesis_batch_evidence();
--> statement-breakpoint
-- At commit, a batch's decisions are exactly its outcomes, each recorded once.
CREATE FUNCTION check_hypothesis_batch_decided() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF (SELECT count(*) FROM public.hypothesis_decisions WHERE batch_id = NEW.id)
     <> jsonb_array_length((NEW.document::jsonb) -> 'outcomes') THEN
    RAISE EXCEPTION 'a batch''s every outcome is decided with it' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER hypothesis_batches_decided AFTER INSERT ON hypothesis_batches
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_hypothesis_batch_decided();
--> statement-breakpoint
-- -------------------------------------------------- M4 functions, extended
-- Each is migration 0016's or 0017's, with the additions marked; for a literature mandate
-- each behaves exactly as before.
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
            WHEN 'procurement-data-v1' THEN jsonb_array_length(spec -> 'units')
            WHEN 'hypothesis-generate-v1' THEN 1
            WHEN 'hypothesis-test-v1' THEN CASE WHEN spec ->> 'stage' = 'placebo' THEN (spec ->> 'placeboCopies')::integer
                                                ELSE jsonb_array_length(spec -> 'claims') END
          END, true) THEN
    RAISE EXCEPTION 'an experiment''s columns are its specification''s' USING ERRCODE = 'check_violation';
  END IF;
  -- Research under mandates is checked against its mandate (check_research_experiment, and
  -- check_hypothesis_experiment for hypothesis research, migration 0019).
  IF spec ->> 'methodology' IN ('research-literature-v1', 'procurement-data-v1', 'hypothesis-generate-v1',
                                'hypothesis-test-v1') THEN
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
CREATE OR REPLACE FUNCTION reserve_research_slugs() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.slug LIKE 'research-%' AND NEW.methodology IS DISTINCT FROM 'research-literature-v1'
     AND NEW.methodology NOT IN ('procurement-data-v1', 'hypothesis-generate-v1', 'hypothesis-test-v1') THEN
    RAISE EXCEPTION 'research- slugs name only the experiments of research mandates'
      USING ERRCODE = 'check_violation';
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
       OR attempt.experiment_id <> NEW.experiment_id
       OR experiment.methodology NOT IN ('research-literature-v1', 'procurement-data-v1', 'hypothesis-generate-v1')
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
  -- A literature mandate's calls are literature research's; a hypothesis mandate's are its data
  -- experiments' (TED's search API, or its daily packages) and its generators' (OpenAlex for the
  -- literature-informed proposer, the model provider for the model-assisted one), within its bytes.
  IF (coalesce(content ->> 'kind', 'literature') = 'hypothesis-research-v1') <> (experiment.methodology <> 'research-literature-v1')
     OR (content ->> 'kind' = 'hypothesis-research-v1' AND NEW.provider IS DISTINCT FROM CASE
           WHEN experiment.methodology = 'procurement-data-v1' AND (experiment.specification::jsonb) ->> 'source' = 'search' THEN 'ted'
           WHEN experiment.methodology = 'procurement-data-v1' AND (experiment.specification::jsonb) ->> 'source' = 'packages' THEN 'ted-packages'
           WHEN (experiment.specification::jsonb) #>> '{members,0,strategy,parameters,generator}' = 'literature' THEN 'openalex'
           WHEN (experiment.specification::jsonb) #>> '{members,0,strategy,parameters,generator}' = 'model' THEN 'anthropic'
         END) THEN
    RAISE EXCEPTION 'a call is made to the provider its step reads' USING ERRCODE = 'check_violation';
  END IF;
  IF content ->> 'kind' = 'hypothesis-research-v1'
     AND coalesce((SELECT sum(bytes) FROM public.provider_calls WHERE mandate_id = NEW.mandate_id), 0)
         >= (content #>> '{budget,maxBytes}')::bigint THEN
    RAISE EXCEPTION 'the mandate''s budget is exhausted' USING ERRCODE = 'EB001';
  END IF;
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
  IF content ->> 'kind' = 'hypothesis-research-v1' THEN
    PERFORM public.check_hypothesis_member(NEW, mandate);
    RETURN NEW;
  END IF;
  IF NEW.role NOT IN ('explorer', 'validator', 'baseline') THEN
    RAISE EXCEPTION 'a literature mandate''s members explore, validate or are its baseline'
      USING ERRCODE = 'check_violation';
  END IF;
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
  -- The freeze of nominations (M5) is an evaluation login's, checked against the mandate's rule;
  -- an evaluation login records no other event of its own.
  IF NEW.kind = 'nominations-frozen' THEN
    IF pg_catalog.pg_trigger_depth() >= 2 OR NOT public.is_evaluator_login() OR NEW.member_id IS NOT NULL THEN
      RAISE EXCEPTION 'only an evaluation login freezes a mandate''s nominations' USING ERRCODE = 'insufficient_privilege';
    END IF;
    PERFORM public.require_current_snapshot();
    NEW.recorded_by := session_user;
    NEW.details := public.freeze_nominations(NEW.mandate_id);
    RETURN NEW;
  END IF;
  IF pg_catalog.pg_trigger_depth() < 2 AND public.is_evaluator_login() THEN
    RAISE EXCEPTION 'an evaluation login records no mandate event but the freeze of nominations'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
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
GRANT SELECT ON hypotheses, hypothesis_decisions, hypothesis_batches, confirmation_windows
  TO ecosystem_runtime, ecosystem_worker, ecosystem_evaluator;
--> statement-breakpoint
-- The loop (as the API's role) registers claims; an evaluation login decides them, records the
-- batches and freezes the nominations; nobody but the database claims a confirmation window.
GRANT INSERT ON hypotheses TO ecosystem_runtime;
--> statement-breakpoint
GRANT INSERT ON hypothesis_decisions, hypothesis_batches, mandate_events TO ecosystem_evaluator;
