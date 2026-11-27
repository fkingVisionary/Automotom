-- Audit records are append-only (docs/DATABASE_SCHEMA.md, "Database invariants").
-- A correction is a new record; nothing changes or removes an existing one.
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
