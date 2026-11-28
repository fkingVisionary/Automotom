-- Hardening of the research ledger after M2's independent review
-- (docs/STATUS.md, M2, "Independent review"):
--
-- 1. Every function in the public schema, the triggers' functions included,
--    fixes its search_path with pg_temp last. Unlisted, pg_temp is searched
--    first for tables, so a session's temporary table could stand in for a
--    ledger table inside a SECURITY DEFINER function, as its owner. PUBLIC
--    may no longer create temporary tables in this database.
-- 2. The workers get their own role, ecosystem_worker: only it records
--    attempts and results. The API's role, ecosystem_runtime, queues
--    executions, requests verifications and reads, and can no longer make an
--    attempt or a result.
-- 3. An attempt records the login that started it (recorded_by, from
--    session_user); only that login ends it or renews its lease. Another
--    login may only record it interrupted, once its lease has expired.
-- 4. A job's state changes only along the queue's transitions, and is done
--    only when an attempt of it completed; a requeue is evidence.
-- 5. A result's strategy provenance is its agent's; a verification attempt's
--    agent, run and seed are the verified attempt's.
-- 6. Evidence appends serialize on a table lock that only a writer of the
--    ledger holds, not on an advisory lock that any session could take.
CREATE OR REPLACE FUNCTION append_evidence(p_kind text, p_experiment uuid, p_attempt uuid, p_payload text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  last_sequence bigint;
  last_hash text;
  next_sequence bigint;
  digest text;
BEGIN
  LOCK TABLE public.evidence_records IN EXCLUSIVE MODE;
  SELECT sequence, record_hash INTO last_sequence, last_hash
    FROM public.evidence_records ORDER BY sequence DESC LIMIT 1;
  next_sequence := coalesce(last_sequence, 0) + 1;
  last_hash := coalesce(last_hash, repeat('0', 64));
  digest := encode(sha256(convert_to(p_payload, 'UTF8')), 'hex');
  INSERT INTO public.evidence_records
    (sequence, kind, experiment_id, attempt_id, payload, payload_hash, previous_hash, record_hash, recorded_at)
  VALUES (
    next_sequence, p_kind, p_experiment, p_attempt, p_payload, digest, last_hash,
    encode(sha256(convert_to(last_hash || ':' || next_sequence::text || ':' || p_kind || ':' || digest, 'UTF8')), 'hex'),
    now()
  );
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION record_job_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.append_evidence('job-requested', NEW.experiment_id, NULL,
      jsonb_build_object('jobId', NEW.id, 'unitIndex', NEW.unit_index, 'unitKind', NEW.unit_kind,
        'role', NEW.role, 'verifiesAttemptId', NEW.verifies_attempt_id,
        'requestedBy', NEW.requested_by)::text);
  ELSIF NEW.state IS DISTINCT FROM OLD.state AND NEW.state IN ('blocked', 'failed') THEN
    PERFORM public.append_evidence('job-' || NEW.state, NEW.experiment_id, NULL,
      jsonb_build_object('jobId', NEW.id, 'unitIndex', NEW.unit_index, 'role', NEW.role,
        'reason', NEW.reason)::text);
  ELSIF NEW.state = 'pending' AND OLD.state IN ('blocked', 'failed') THEN
    PERFORM public.append_evidence('job-requeued', NEW.experiment_id, NULL,
      jsonb_build_object('jobId', NEW.id, 'unitIndex', NEW.unit_index, 'role', NEW.role,
        'from', OLD.state, 'requeuedBy', session_user)::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- A job's state machine: pending -> running (with its attempt running),
-- blocked or failed; running -> done (with an attempt of it completed), failed
-- or pending (once its attempt has ended); failed or blocked -> pending.
CREATE FUNCTION enforce_job_transition() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.experiment_id IS DISTINCT FROM OLD.experiment_id
     OR NEW.unit_index IS DISTINCT FROM OLD.unit_index OR NEW.unit_kind IS DISTINCT FROM OLD.unit_kind
     OR NEW.role IS DISTINCT FROM OLD.role OR NEW.verifies_attempt_id IS DISTINCT FROM OLD.verifies_attempt_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
    RAISE EXCEPTION 'a job''s identity is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;
  IF NOT ((OLD.state = 'pending' AND NEW.state IN ('running', 'blocked', 'failed'))
       OR (OLD.state = 'running' AND NEW.state IN ('done', 'failed', 'pending'))
       OR (OLD.state IN ('failed', 'blocked') AND NEW.state = 'pending')) THEN
    RAISE EXCEPTION 'a job''s state changes only along the queue''s transitions'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state = 'running' AND NOT EXISTS (
    SELECT 1 FROM public.execution_attempts WHERE job_id = NEW.id AND status = 'running'
  ) THEN
    RAISE EXCEPTION 'a job runs only while an attempt of it is recorded running'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state = 'done' AND NOT EXISTS (
    SELECT 1 FROM public.execution_attempts WHERE job_id = NEW.id AND status = 'completed'
  ) THEN
    RAISE EXCEPTION 'a job is done only when an attempt of it completed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state = 'running' AND EXISTS (
    SELECT 1 FROM public.execution_attempts WHERE job_id = NEW.id AND status = 'running'
  ) THEN
    RAISE EXCEPTION 'a running job leaves running only once its attempt has ended'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_jobs_transition
  BEFORE UPDATE ON execution_jobs
  FOR EACH ROW EXECUTE FUNCTION enforce_job_transition();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION enforce_attempt_integrity() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  target public.execution_attempts%ROWTYPE;
  experiment public.experiments%ROWTYPE;
  job public.execution_jobs%ROWTYPE;
  original_hash text;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'attempts are never deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_by := session_user;
    SELECT * INTO experiment FROM public.experiments WHERE id = NEW.experiment_id;
    IF experiment.origin IS DISTINCT FROM NEW.origin OR NEW.unit_index >= experiment.unit_count THEN
      RAISE EXCEPTION 'an attempt executes a unit of its experiment, with its experiment''s origin'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.origin = 'platform' THEN
      IF NEW.status <> 'running' THEN
        RAISE EXCEPTION 'an attempt is recorded before it begins, as running'
          USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO job FROM public.execution_jobs WHERE id = NEW.job_id;
      IF job.id IS NULL OR job.experiment_id <> NEW.experiment_id OR job.unit_index <> NEW.unit_index
         OR job.unit_kind <> NEW.unit_kind OR job.role <> NEW.role
         OR job.verifies_attempt_id IS DISTINCT FROM NEW.verifies_attempt_id THEN
        RAISE EXCEPTION 'an attempt executes its job''s unit, in its job''s role'
          USING ERRCODE = 'check_violation';
      END IF;
      NEW.started_at := now();
    END IF;
    IF NEW.role = 'verification' THEN
      SELECT * INTO target FROM public.execution_attempts WHERE id = NEW.verifies_attempt_id;
      IF target.id IS NULL OR target.role <> 'counted' OR target.status <> 'completed'
         OR target.origin <> 'platform' OR target.experiment_id <> NEW.experiment_id
         OR target.unit_index <> NEW.unit_index THEN
        RAISE EXCEPTION 'a verification re-executes a completed counted attempt of the same unit, made on the platform'
          USING ERRCODE = 'check_violation';
      END IF;
      IF target.agent_id IS DISTINCT FROM NEW.agent_id OR target.run_index IS DISTINCT FROM NEW.run_index
         OR target.seed IS DISTINCT FROM NEW.seed THEN
        RAISE EXCEPTION 'a verification executes the verified attempt''s agent, run and seed'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.retry_of IS NOT NULL THEN
      SELECT * INTO target FROM public.execution_attempts WHERE id = NEW.retry_of;
      IF target.id IS NULL OR target.role <> 'counted' OR target.status NOT IN ('failed', 'interrupted')
         OR target.experiment_id <> NEW.experiment_id OR target.unit_index <> NEW.unit_index THEN
        RAISE EXCEPTION 'a retry follows a failed or interrupted counted attempt of the same unit'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.role = 'counted' AND NEW.origin = 'platform' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.experiment_id::text || ':' || NEW.unit_index::text, 7401004));
      SELECT * INTO target FROM public.execution_attempts
        WHERE experiment_id = NEW.experiment_id AND unit_index = NEW.unit_index AND role = 'counted'
        ORDER BY started_at DESC, id DESC LIMIT 1;
      IF target.id IS DISTINCT FROM NEW.retry_of THEN
        RAISE EXCEPTION 'a counted attempt retries the unit''s latest counted attempt, if it has one'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: only a running attempt changes, and only its outcome and lease.
  IF OLD.status <> 'running' THEN
    RAISE EXCEPTION 'an ended attempt never changes' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.experiment_id IS DISTINCT FROM OLD.experiment_id
     OR NEW.unit_index IS DISTINCT FROM OLD.unit_index OR NEW.unit_kind IS DISTINCT FROM OLD.unit_kind
     OR NEW.job_id IS DISTINCT FROM OLD.job_id OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.verifies_attempt_id IS DISTINCT FROM OLD.verifies_attempt_id
     OR NEW.retry_of IS DISTINCT FROM OLD.retry_of OR NEW.origin IS DISTINCT FROM OLD.origin
     OR NEW.agent_id IS DISTINCT FROM OLD.agent_id OR NEW.run_index IS DISTINCT FROM OLD.run_index
     OR NEW.seed IS DISTINCT FROM OLD.seed OR NEW.worker IS DISTINCT FROM OLD.worker
     OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by THEN
    RAISE EXCEPTION 'an attempt''s identity is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  -- Only the login that recorded the attempt ends it or renews its lease;
  -- another may record it interrupted once its lease has expired.
  IF OLD.recorded_by IS NOT NULL AND session_user <> OLD.recorded_by
     AND NOT (NEW.status = 'interrupted' AND OLD.lease_expires_at < now()) THEN
    RAISE EXCEPTION 'an attempt is ended by the login that recorded it, or interrupted once its lease has expired'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'running' THEN
    IF NEW.result_hash IS DISTINCT FROM OLD.result_hash OR NEW.error_code IS DISTINCT FROM OLD.error_code
       OR NEW.verification_outcome IS DISTINCT FROM OLD.verification_outcome
       OR NEW.ended_at IS DISTINCT FROM OLD.ended_at THEN
      RAISE EXCEPTION 'a running attempt changes only its lease' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.ended_at := now();
  IF NEW.status = 'completed' AND NEW.role = 'verification' THEN
    SELECT result_hash INTO original_hash FROM public.execution_attempts WHERE id = NEW.verifies_attempt_id;
    -- The database decides: the caller cannot record a match it did not get.
    NEW.verification_outcome := CASE WHEN NEW.result_hash = original_hash THEN 'matched' ELSE 'mismatched' END;
  ELSE
    NEW.verification_outcome := NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION enforce_result_provenance() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  attempt public.execution_attempts%ROWTYPE;
  experiment public.experiments%ROWTYPE;
  pinned_version uuid;
  pinned_hash text;
BEGIN
  SELECT * INTO attempt FROM public.execution_attempts WHERE id = NEW.attempt_id;
  SELECT * INTO experiment FROM public.experiments WHERE id = attempt.experiment_id;
  IF attempt.id IS NULL OR attempt.experiment_id <> NEW.experiment_id OR attempt.unit_index <> NEW.unit_index
     OR experiment.specification_hash <> NEW.specification_hash
     OR experiment.engine_version <> NEW.engine_version OR experiment.methodology <> NEW.methodology
     OR attempt.agent_id IS DISTINCT FROM NEW.agent_id OR attempt.seed IS DISTINCT FROM NEW.seed THEN
    RAISE EXCEPTION 'a result''s provenance must be its attempt''s and its experiment''s'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The strategy a result names is its agent's (agents hold one, immutably).
  IF NEW.agent_id IS NOT NULL THEN
    SELECT a.strategy_version_id, v.content_hash INTO pinned_version, pinned_hash
      FROM public.agents a JOIN public.strategy_versions v ON v.id = a.strategy_version_id
      WHERE a.id = NEW.agent_id;
    IF NEW.strategy_version_id IS DISTINCT FROM pinned_version
       OR NEW.strategy_content_hash IS DISTINCT FROM pinned_hash THEN
      RAISE EXCEPTION 'a result''s strategy is its agent''s' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.strategy_version_id IS NOT NULL OR NEW.strategy_content_hash IS NOT NULL THEN
    RAISE EXCEPTION 'a result names a strategy only with its agent' USING ERRCODE = 'check_violation';
  END IF;
  IF attempt.origin = 'platform' AND (attempt.status <> 'running' OR NEW.kind = 'historical-file') THEN
    RAISE EXCEPTION 'a platform result is recorded while its attempt runs'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- The workers' role: only it records attempts and results.
DO $$
BEGIN
  CREATE ROLE ecosystem_worker NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END;
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO ecosystem_worker;
--> statement-breakpoint
GRANT SELECT ON agents, strategy_versions, experiments, execution_jobs, execution_attempts,
  execution_results, research_ledger, evidence_records TO ecosystem_worker;
--> statement-breakpoint
GRANT UPDATE (state, reason, attempts_made, updated_at) ON execution_jobs TO ecosystem_worker;
--> statement-breakpoint
GRANT INSERT, UPDATE (status, ended_at, lease_expires_at, result_hash, error_code, verification_outcome)
  ON execution_attempts TO ecosystem_worker;
--> statement-breakpoint
GRANT INSERT ON execution_results TO ecosystem_worker;
--> statement-breakpoint
REVOKE INSERT, UPDATE ON execution_attempts FROM ecosystem_runtime;
--> statement-breakpoint
REVOKE INSERT ON execution_results FROM ecosystem_runtime;
--> statement-breakpoint
DROP POLICY execution_attempts_runtime_platform ON execution_attempts;
--> statement-breakpoint
DROP POLICY execution_attempts_runtime_update ON execution_attempts;
--> statement-breakpoint
DROP POLICY execution_results_runtime_platform ON execution_results;
--> statement-breakpoint
CREATE POLICY experiments_worker_read ON experiments FOR SELECT TO ecosystem_worker USING (true);
--> statement-breakpoint
CREATE POLICY execution_attempts_worker_read ON execution_attempts FOR SELECT TO ecosystem_worker USING (true);
--> statement-breakpoint
CREATE POLICY execution_attempts_worker_platform ON execution_attempts FOR INSERT TO ecosystem_worker
  WITH CHECK (origin = 'platform');
--> statement-breakpoint
CREATE POLICY execution_attempts_worker_update ON execution_attempts FOR UPDATE TO ecosystem_worker
  USING (origin = 'platform') WITH CHECK (origin = 'platform');
--> statement-breakpoint
CREATE POLICY execution_results_worker_read ON execution_results FOR SELECT TO ecosystem_worker USING (true);
--> statement-breakpoint
CREATE POLICY execution_results_worker_platform ON execution_results FOR INSERT TO ecosystem_worker
  WITH CHECK (kind <> 'historical-file');
--> statement-breakpoint
-- No session of this database creates temporary tables unless granted.
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END;
$$;
--> statement-breakpoint
-- Every function in public, now and as replaced above, searches pg_temp last.
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f'
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', f.signature);
  END LOOP;
END;
$$;
