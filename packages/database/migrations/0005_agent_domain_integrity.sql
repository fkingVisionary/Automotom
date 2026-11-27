-- The agent domain's integrity (M1; docs/DATABASE_SCHEMA.md, "Agent domain").
--
-- 1. Strategies and strategy versions are immutable, and lifecycle events
--    are append-only (enforce_append_only(), migration 0000).
-- 2. An agent's identity never changes: id, ordinal, slug, strategy version,
--    parent, generation, creator and creation time.
-- 3. Rejected and retired agents are terminal: their status never changes.
-- 4. Agents are never deleted or truncated.
-- 5. An agent's generation is its parent's plus one, and only an agent that
--    was registered can be a parent (not a proposed or rejected one).
-- Violations raise SQLSTATE 23001 (restrict_violation) or 23514 (check_violation).
CREATE TRIGGER strategies_append_only
  BEFORE UPDATE OR DELETE ON strategies
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER strategies_append_only_truncate
  BEFORE TRUNCATE ON strategies
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER strategy_versions_append_only
  BEFORE UPDATE OR DELETE ON strategy_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER strategy_versions_append_only_truncate
  BEFORE TRUNCATE ON strategy_versions
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER agent_lifecycle_events_append_only
  BEFORE UPDATE OR DELETE ON agent_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER agent_lifecycle_events_append_only_truncate
  BEFORE TRUNCATE ON agent_lifecycle_events
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE FUNCTION enforce_agent_integrity() RETURNS trigger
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
     OR NEW.strategy_version_id IS DISTINCT FROM OLD.strategy_version_id
     OR NEW.parent_agent_id IS DISTINCT FROM OLD.parent_agent_id
     OR NEW.generation IS DISTINCT FROM OLD.generation
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'an agent''s identity is immutable'
      USING ERRCODE = 'restrict_violation',
            HINT = 'Create a successor agent instead.';
  END IF;
  IF OLD.status IN ('rejected', 'retired') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'a % agent cannot change status', OLD.status
      USING ERRCODE = 'restrict_violation',
            HINT = 'Rejected and retired agents are terminal; create a new agent.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER agents_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON agents
  FOR EACH ROW EXECUTE FUNCTION enforce_agent_integrity();
--> statement-breakpoint
CREATE TRIGGER agents_integrity_truncate
  BEFORE TRUNCATE ON agents
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_agent_integrity();
