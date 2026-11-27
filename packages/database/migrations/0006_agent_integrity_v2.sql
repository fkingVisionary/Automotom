-- The agent domain's integrity, second version (M1 review; replaces the body
-- of enforce_agent_integrity() from migration 0005, which stays as applied).
--
-- In addition to what 0005 enforced:
-- 1. An agent's name is part of its identity and never changes.
-- 2. An agent is created proposed or registered, never in any other status.
-- 3. A status changes only along the lifecycle's transitions
--    (packages/contracts/src/agents.ts, AGENT_TRANSITIONS):
--      proposed   -> registered | rejected
--      registered -> researching | suspended | retired
--      researching -> registered | suspended | retired
--      suspended  -> registered | researching | retired
--    So a rejected agent was never registered, and cannot be anyone's parent.
-- 4. A rejected or retired agent's row never changes at all: not its status,
--    its retirement time or reason, or when its status last changed.
-- 5. When an agent's status last changed moves only with its status.
-- 6. Lifecycle events form a chain: each event's kind matches its from and to
--    statuses, its from status is the previous event's to status, and the
--    first event is the creation.
-- 7. At commit, an agent's status is its latest lifecycle event's to status:
--    no status changes without its event, and no event without its change
--    (deferred constraint triggers, checked when the transaction commits).
-- Violations raise SQLSTATE 23001 (restrict_violation) or 23514 (check_violation).
--
-- These hold for every role that cannot alter the table. The table's owner
-- can still disable or replace a trigger (docs/DATABASE_SCHEMA.md, "Agent domain").
CREATE OR REPLACE FUNCTION enforce_agent_integrity() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_generation integer;
  parent_status text;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'agents are never deleted'
      USING ERRCODE = 'restrict_violation',
            HINT = 'Retire the agent instead; its record is permanent.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('proposed', 'registered') THEN
      RAISE EXCEPTION 'an agent is created proposed or registered, not %', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.parent_agent_id IS NOT NULL THEN
      SELECT generation, status INTO parent_generation, parent_status
        FROM agents WHERE id = NEW.parent_agent_id;
      IF parent_status IN ('proposed', 'rejected') THEN
        RAISE EXCEPTION 'a proposed or rejected agent cannot be a parent'
          USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.generation <> parent_generation + 1 THEN
        RAISE EXCEPTION 'an agent''s generation must be its parent''s plus one'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
     OR NEW.slug IS DISTINCT FROM OLD.slug
     OR NEW.name IS DISTINCT FROM OLD.name
     OR NEW.strategy_version_id IS DISTINCT FROM OLD.strategy_version_id
     OR NEW.parent_agent_id IS DISTINCT FROM OLD.parent_agent_id
     OR NEW.generation IS DISTINCT FROM OLD.generation
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'an agent''s identity is immutable'
      USING ERRCODE = 'restrict_violation',
            HINT = 'Create a successor agent instead.';
  END IF;
  IF OLD.status IN ('rejected', 'retired') THEN
    IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
      RAISE EXCEPTION 'a % agent cannot change', OLD.status
        USING ERRCODE = 'restrict_violation',
              HINT = 'Rejected and retired agents are terminal; create a new agent.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
         (OLD.status = 'proposed' AND NEW.status IN ('registered', 'rejected'))
      OR (OLD.status = 'registered' AND NEW.status IN ('researching', 'suspended', 'retired'))
      OR (OLD.status = 'researching' AND NEW.status IN ('registered', 'suspended', 'retired'))
      OR (OLD.status = 'suspended' AND NEW.status IN ('registered', 'researching', 'retired'))
    ) THEN
      RAISE EXCEPTION 'an agent cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'Only the lifecycle''s transitions change an agent''s status.';
    END IF;
  ELSIF NEW.status_changed_at IS DISTINCT FROM OLD.status_changed_at THEN
    RAISE EXCEPTION 'when an agent''s status changed moves only with its status'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION enforce_agent_event_chain() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  previous_status text;
BEGIN
  IF NOT (
       (NEW.kind = 'created' AND NEW.from_status IS NULL AND NEW.to_status IN ('proposed', 'registered'))
    OR (NEW.kind = 'register' AND NEW.from_status = 'proposed' AND NEW.to_status = 'registered')
    OR (NEW.kind = 'reject' AND NEW.from_status = 'proposed' AND NEW.to_status = 'rejected')
    OR (NEW.kind = 'start-research' AND NEW.from_status = 'registered' AND NEW.to_status = 'researching')
    OR (NEW.kind = 'stop-research' AND NEW.from_status = 'researching' AND NEW.to_status = 'registered')
    OR (NEW.kind = 'suspend' AND NEW.from_status IN ('registered', 'researching') AND NEW.to_status = 'suspended')
    OR (NEW.kind = 'resume' AND NEW.from_status = 'suspended' AND NEW.to_status IN ('registered', 'researching'))
    OR (NEW.kind = 'retire' AND NEW.from_status IN ('registered', 'researching', 'suspended') AND NEW.to_status = 'retired')
  ) THEN
    RAISE EXCEPTION 'a % event cannot go from % to %', NEW.kind, coalesce(NEW.from_status, 'nothing'), NEW.to_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.sequence > 1 THEN
    SELECT to_status INTO previous_status
      FROM agent_lifecycle_events
     WHERE agent_id = NEW.agent_id AND sequence = NEW.sequence - 1;
    IF previous_status IS NULL OR previous_status <> NEW.from_status THEN
      RAISE EXCEPTION 'a lifecycle event must start where the previous one ended'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER agent_lifecycle_events_chain
  BEFORE INSERT ON agent_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION enforce_agent_event_chain();
--> statement-breakpoint
CREATE FUNCTION check_agent_status_recorded() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  subject uuid;
  current_status text;
  recorded_status text;
BEGIN
  IF TG_TABLE_NAME = 'agents' THEN
    subject := NEW.id;
  ELSE
    subject := NEW.agent_id;
  END IF;
  SELECT status INTO current_status FROM agents WHERE id = subject;
  SELECT to_status INTO recorded_status
    FROM agent_lifecycle_events
   WHERE agent_id = subject
   ORDER BY sequence DESC
   LIMIT 1;
  IF recorded_status IS NULL OR recorded_status <> current_status THEN
    RAISE EXCEPTION 'an agent''s status must be its latest lifecycle event''s'
      USING ERRCODE = 'check_violation',
            HINT = 'Change an agent''s status with a lifecycle transition, which records its event.';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER agents_status_recorded
  AFTER INSERT OR UPDATE OF status ON agents
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER agent_lifecycle_events_status_recorded
  AFTER INSERT ON agent_lifecycle_events
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded();
