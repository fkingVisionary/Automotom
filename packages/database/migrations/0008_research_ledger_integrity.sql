-- The research execution ledger's integrity, evidence chain and the runtime
-- role (M2; docs/DATABASE_SCHEMA.md, "Research execution ledger").
--
-- 1. Experiments, results and evidence records are immutable (enforce_append_only()).
-- 2. An attempt is recorded before it begins: a platform attempt is inserted
--    'running' and moves once, to 'completed', 'failed' or 'interrupted'; then
--    it never changes. Its identity never changes. A completed attempt has its
--    result, with the same hash (checked at commit). A verification attempt
--    verifies a completed counted attempt of the same unit, made on the
--    platform; the database, not the caller, decides whether it matched.
-- 3. At most one counted attempt of a unit is running or completed (a partial
--    unique index, in migration 0007): a verification never becomes one.
-- 4. Every experiment, job and attempt change appends an evidence record whose
--    hash chains to the previous one. Only the database writes evidence.
-- 5. The runtime role (ecosystem_runtime, NOLOGIN; API and worker logins are
--    its members) has exactly the privileges the runtime needs: no table is
--    its own, it cannot alter, disable or replace a trigger, delete or
--    truncate a protected table, write evidence, or record an imported
--    (historical) experiment or result. Server values (creation times,
--    identity numbers) are the database's, whatever an insert supplies.
-- Violations raise SQLSTATE 23001 (restrict_violation), 23514 (check_violation)
-- or 42501 (insufficient_privilege).
INSERT INTO research_ledger DEFAULT VALUES;
--> statement-breakpoint
CREATE TRIGGER research_ledger_append_only
  BEFORE UPDATE OR DELETE ON research_ledger
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER research_ledger_append_only_truncate
  BEFORE TRUNCATE ON research_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER experiments_append_only
  BEFORE UPDATE OR DELETE ON experiments
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER experiments_append_only_truncate
  BEFORE TRUNCATE ON experiments
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER execution_results_append_only
  BEFORE UPDATE OR DELETE ON execution_results
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER execution_results_append_only_truncate
  BEFORE TRUNCATE ON execution_results
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER evidence_records_append_only
  BEFORE UPDATE OR DELETE ON evidence_records
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER evidence_records_append_only_truncate
  BEFORE TRUNCATE ON evidence_records
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER execution_jobs_no_delete
  BEFORE DELETE ON execution_jobs
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER execution_jobs_no_truncate
  BEFORE TRUNCATE ON execution_jobs
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
-- A job queues a unit of a platform experiment, and enters the queue pending.
CREATE FUNCTION enforce_job_integrity() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  experiment experiments%ROWTYPE;
BEGIN
  SELECT * INTO experiment FROM experiments WHERE id = NEW.experiment_id;
  IF experiment.origin IS DISTINCT FROM 'platform' OR NEW.unit_index >= experiment.unit_count THEN
    RAISE EXCEPTION 'a job queues a unit of an experiment made on the platform'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state <> 'pending' OR NEW.attempts_made <> 0 OR NEW.reason IS NOT NULL THEN
    RAISE EXCEPTION 'a job enters the queue pending' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_jobs_integrity
  BEFORE INSERT ON execution_jobs
  FOR EACH ROW EXECUTE FUNCTION enforce_job_integrity();
--> statement-breakpoint
-- The evidence chain. SECURITY DEFINER: only the database's own triggers write
-- evidence; no role but the owner may call it or insert a record directly.
CREATE FUNCTION append_evidence(p_kind text, p_experiment uuid, p_attempt uuid, p_payload text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  last_sequence bigint;
  last_hash text;
  next_sequence bigint;
  digest text;
BEGIN
  PERFORM pg_advisory_xact_lock(7401002);
  SELECT sequence, record_hash INTO last_sequence, last_hash
    FROM evidence_records ORDER BY sequence DESC LIMIT 1;
  next_sequence := coalesce(last_sequence, 0) + 1;
  last_hash := coalesce(last_hash, repeat('0', 64));
  digest := encode(sha256(convert_to(p_payload, 'UTF8')), 'hex');
  INSERT INTO evidence_records
    (sequence, kind, experiment_id, attempt_id, payload, payload_hash, previous_hash, record_hash, recorded_at)
  VALUES (
    next_sequence, p_kind, p_experiment, p_attempt, p_payload, digest, last_hash,
    encode(sha256(convert_to(last_hash || ':' || next_sequence::text || ':' || p_kind || ':' || digest, 'UTF8')), 'hex'),
    now()
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION append_evidence(text, uuid, uuid, text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION record_experiment_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM append_evidence(
    CASE WHEN NEW.origin = 'imported' THEN 'experiment-imported' ELSE 'experiment-registered' END,
    NEW.id, NULL,
    jsonb_build_object(
      'experimentId', NEW.id, 'slug', NEW.slug, 'purpose', NEW.purpose, 'origin', NEW.origin,
      'methodology', NEW.methodology, 'engineVersion', NEW.engine_version,
      'specificationHash', NEW.specification_hash, 'unitCount', NEW.unit_count,
      'createdBy', NEW.created_by
    )::text
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER experiments_evidence
  AFTER INSERT ON experiments
  FOR EACH ROW EXECUTE FUNCTION record_experiment_evidence();
--> statement-breakpoint
CREATE FUNCTION record_job_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM append_evidence('job-requested', NEW.experiment_id, NULL,
      jsonb_build_object('jobId', NEW.id, 'unitIndex', NEW.unit_index, 'unitKind', NEW.unit_kind,
        'role', NEW.role, 'verifiesAttemptId', NEW.verifies_attempt_id,
        'requestedBy', NEW.requested_by)::text);
  ELSIF NEW.state IS DISTINCT FROM OLD.state AND NEW.state IN ('blocked', 'failed') THEN
    PERFORM append_evidence('job-' || NEW.state, NEW.experiment_id, NULL,
      jsonb_build_object('jobId', NEW.id, 'unitIndex', NEW.unit_index, 'role', NEW.role,
        'reason', NEW.reason)::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_jobs_evidence
  AFTER INSERT OR UPDATE OF state ON execution_jobs
  FOR EACH ROW EXECUTE FUNCTION record_job_evidence();
--> statement-breakpoint
CREATE FUNCTION record_attempt_evidence() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM append_evidence(
      CASE WHEN NEW.origin = 'imported' THEN 'attempt-imported' ELSE 'attempt-started' END,
      NEW.experiment_id, NEW.id,
      jsonb_build_object('attemptId', NEW.id, 'unitIndex', NEW.unit_index, 'unitKind', NEW.unit_kind,
        'role', NEW.role, 'verifiesAttemptId', NEW.verifies_attempt_id, 'retryOf', NEW.retry_of,
        'origin', NEW.origin, 'agentId', NEW.agent_id, 'runIndex', NEW.run_index, 'seed', NEW.seed,
        'worker', NEW.worker, 'status', NEW.status, 'resultHash', NEW.result_hash,
        'startedAt', NEW.started_at)::text);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM append_evidence('attempt-' || NEW.status, NEW.experiment_id, NEW.id,
      jsonb_build_object('attemptId', NEW.id, 'unitIndex', NEW.unit_index, 'role', NEW.role,
        'status', NEW.status, 'resultHash', NEW.result_hash, 'errorCode', NEW.error_code,
        'verificationOutcome', NEW.verification_outcome, 'endedAt', NEW.ended_at)::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_attempts_evidence
  AFTER INSERT OR UPDATE OF status ON execution_attempts
  FOR EACH ROW EXECUTE FUNCTION record_attempt_evidence();
--> statement-breakpoint
-- An attempt's life: recorded running before it begins, then ended once.
CREATE FUNCTION enforce_attempt_integrity() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  target execution_attempts%ROWTYPE;
  experiment experiments%ROWTYPE;
  job execution_jobs%ROWTYPE;
  original_hash text;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'attempts are never deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO experiment FROM experiments WHERE id = NEW.experiment_id;
    IF experiment.origin IS DISTINCT FROM NEW.origin OR NEW.unit_index >= experiment.unit_count THEN
      RAISE EXCEPTION 'an attempt executes a unit of its experiment, with its experiment''s origin'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.origin = 'platform' THEN
      IF NEW.status <> 'running' THEN
        RAISE EXCEPTION 'an attempt is recorded before it begins, as running'
          USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO job FROM execution_jobs WHERE id = NEW.job_id;
      IF job.id IS NULL OR job.experiment_id <> NEW.experiment_id OR job.unit_index <> NEW.unit_index
         OR job.unit_kind <> NEW.unit_kind OR job.role <> NEW.role
         OR job.verifies_attempt_id IS DISTINCT FROM NEW.verifies_attempt_id THEN
        RAISE EXCEPTION 'an attempt executes its job''s unit, in its job''s role'
          USING ERRCODE = 'check_violation';
      END IF;
      NEW.started_at := now();
    END IF;
    IF NEW.role = 'verification' THEN
      SELECT * INTO target FROM execution_attempts WHERE id = NEW.verifies_attempt_id;
      IF target.id IS NULL OR target.role <> 'counted' OR target.status <> 'completed'
         OR target.origin <> 'platform' OR target.experiment_id <> NEW.experiment_id
         OR target.unit_index <> NEW.unit_index THEN
        RAISE EXCEPTION 'a verification re-executes a completed counted attempt of the same unit, made on the platform'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.retry_of IS NOT NULL THEN
      SELECT * INTO target FROM execution_attempts WHERE id = NEW.retry_of;
      IF target.id IS NULL OR target.role <> 'counted' OR target.status NOT IN ('failed', 'interrupted')
         OR target.experiment_id <> NEW.experiment_id OR target.unit_index <> NEW.unit_index THEN
        RAISE EXCEPTION 'a retry follows a failed or interrupted counted attempt of the same unit'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    -- A unit's counted attempts form one chain: a new counted attempt names the
    -- unit's latest counted attempt as the one it retries, so no attempt is
    -- ever made as if it were the first.
    IF NEW.role = 'counted' AND NEW.origin = 'platform' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.experiment_id::text || ':' || NEW.unit_index::text, 7401004));
      SELECT * INTO target FROM execution_attempts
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
     OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION 'an attempt''s identity is immutable' USING ERRCODE = 'restrict_violation';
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
    SELECT result_hash INTO original_hash FROM execution_attempts WHERE id = NEW.verifies_attempt_id;
    -- The database decides: the caller cannot record a match it did not get.
    NEW.verification_outcome := CASE WHEN NEW.result_hash = original_hash THEN 'matched' ELSE 'mismatched' END;
  ELSE
    NEW.verification_outcome := NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER execution_attempts_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON execution_attempts
  FOR EACH ROW EXECUTE FUNCTION enforce_attempt_integrity();
--> statement-breakpoint
CREATE TRIGGER execution_attempts_integrity_truncate
  BEFORE TRUNCATE ON execution_attempts
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_attempt_integrity();
--> statement-breakpoint
-- At commit, a completed attempt has its result, with the same hash.
CREATE FUNCTION check_attempt_result() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  current_status text;
  current_hash text;
BEGIN
  SELECT status, result_hash INTO current_status, current_hash FROM execution_attempts WHERE id = NEW.id;
  IF current_status = 'completed' AND NOT EXISTS (
    SELECT 1 FROM execution_results WHERE attempt_id = NEW.id AND content_hash = current_hash
  ) THEN
    RAISE EXCEPTION 'a completed attempt needs its result, with the same hash'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER execution_attempts_result_recorded
  AFTER INSERT OR UPDATE OF status ON execution_attempts
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_attempt_result();
--> statement-breakpoint
-- A result belongs to its attempt: same experiment and unit, the experiment's
-- specification and engine, the attempt's agent and seed; a platform result
-- only while its attempt runs.
CREATE FUNCTION enforce_result_provenance() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  attempt execution_attempts%ROWTYPE;
  experiment experiments%ROWTYPE;
BEGIN
  SELECT * INTO attempt FROM execution_attempts WHERE id = NEW.attempt_id;
  SELECT * INTO experiment FROM experiments WHERE id = attempt.experiment_id;
  IF attempt.id IS NULL OR attempt.experiment_id <> NEW.experiment_id OR attempt.unit_index <> NEW.unit_index
     OR experiment.specification_hash <> NEW.specification_hash
     OR experiment.engine_version <> NEW.engine_version OR experiment.methodology <> NEW.methodology
     OR attempt.agent_id IS DISTINCT FROM NEW.agent_id OR attempt.seed IS DISTINCT FROM NEW.seed THEN
    RAISE EXCEPTION 'a result''s provenance must be its attempt''s and its experiment''s'
      USING ERRCODE = 'check_violation';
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
CREATE TRIGGER execution_results_provenance
  BEFORE INSERT ON execution_results
  FOR EACH ROW EXECUTE FUNCTION enforce_result_provenance();
--> statement-breakpoint
-- Server values: the database's clock and its own identity numbers, whatever an
-- insert supplies (OVERRIDING SYSTEM VALUE included).
CREATE FUNCTION stamp_server_values() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  generated bigint;
BEGIN
  IF TG_TABLE_NAME = 'audit_logs' THEN
    BEGIN
      generated := currval(pg_get_serial_sequence('public.audit_logs', 'sequence'));
    EXCEPTION WHEN object_not_in_prerequisite_state THEN
      generated := NULL;
    END;
    IF generated IS DISTINCT FROM NEW.sequence THEN
      RAISE EXCEPTION 'an audit record''s sequence is the database''s' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := now();
  ELSIF TG_TABLE_NAME = 'agents' THEN
    BEGIN
      generated := currval(pg_get_serial_sequence('public.agents', 'ordinal'));
    EXCEPTION WHEN object_not_in_prerequisite_state THEN
      generated := NULL;
    END;
    IF generated IS DISTINCT FROM NEW.ordinal THEN
      RAISE EXCEPTION 'an agent''s registry number is the database''s' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := now();
    NEW.status_changed_at := now();
  ELSIF TG_TABLE_NAME = 'agent_lifecycle_events' THEN
    NEW.occurred_at := now();
  ELSIF TG_TABLE_NAME IN ('experiments', 'strategies', 'strategy_versions') THEN
    NEW.created_at := now();
  ELSIF TG_TABLE_NAME = 'execution_jobs' THEN
    NEW.requested_at := now();
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_server_values BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER agents_server_values BEFORE INSERT ON agents
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER agent_lifecycle_events_server_values BEFORE INSERT ON agent_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER experiments_server_values BEFORE INSERT ON experiments
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER strategies_server_values BEFORE INSERT ON strategies
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER strategy_versions_server_values BEFORE INSERT ON strategy_versions
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
CREATE TRIGGER execution_jobs_server_values BEFORE INSERT ON execution_jobs
  FOR EACH ROW EXECUTE FUNCTION stamp_server_values();
--> statement-breakpoint
-- The runtime role: the API and the workers log in as its members.
DO $$
BEGIN
  CREATE ROLE ecosystem_runtime NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END;
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO ecosystem_runtime;
--> statement-breakpoint
-- The readiness probe compares the migration journal with the shipped
-- migrations: the runtime reads it, and never writes it.
GRANT USAGE ON SCHEMA drizzle TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT ON drizzle.__drizzle_migrations TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, UPDATE (password_hash, updated_at) ON users TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (last_seen_at, revoked_at, revocation_reason) ON sessions TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON login_attempt_counters TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_logs, strategies, strategy_versions, agent_lifecycle_events TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, status_changed_at, retired_at, retirement_reason) ON agents TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT ON research_ledger, evidence_records TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON experiments, execution_results TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (state, reason, attempts_made, updated_at) ON execution_jobs TO ecosystem_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, ended_at, lease_expires_at, result_hash, error_code, verification_outcome)
  ON execution_attempts TO ecosystem_runtime;
--> statement-breakpoint
-- Historical records are imported by an administrator, never by the runtime.
ALTER TABLE experiments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY experiments_runtime_read ON experiments FOR SELECT TO ecosystem_runtime USING (true);
--> statement-breakpoint
CREATE POLICY experiments_runtime_platform ON experiments FOR INSERT TO ecosystem_runtime
  WITH CHECK (origin = 'platform');
--> statement-breakpoint
ALTER TABLE execution_attempts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY execution_attempts_runtime_read ON execution_attempts FOR SELECT TO ecosystem_runtime USING (true);
--> statement-breakpoint
CREATE POLICY execution_attempts_runtime_platform ON execution_attempts FOR INSERT TO ecosystem_runtime
  WITH CHECK (origin = 'platform');
--> statement-breakpoint
CREATE POLICY execution_attempts_runtime_update ON execution_attempts FOR UPDATE TO ecosystem_runtime
  USING (origin = 'platform') WITH CHECK (origin = 'platform');
--> statement-breakpoint
ALTER TABLE execution_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY execution_results_runtime_read ON execution_results FOR SELECT TO ecosystem_runtime USING (true);
--> statement-breakpoint
CREATE POLICY execution_results_runtime_platform ON execution_results FOR INSERT TO ecosystem_runtime
  WITH CHECK (kind <> 'historical-file');
