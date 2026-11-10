-- Append-only guard (docs/DATABASE_SCHEMA.md, "Database invariants").
--
-- Audit records, constitution versions, lifecycle and domain events and
-- ledger postings are never changed or removed; a correction is a new record.
-- Tables opt in with two triggers:
--
--   CREATE TRIGGER <table>_append_only
--     BEFORE UPDATE OR DELETE ON <table>
--     FOR EACH ROW EXECUTE FUNCTION enforce_append_only();
--   CREATE TRIGGER <table>_append_only_truncate
--     BEFORE TRUNCATE ON <table>
--     FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only();
--
-- Violations raise SQLSTATE 23001 (restrict_violation).
CREATE FUNCTION enforce_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% on %.% is not allowed: the table is append-only', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation',
          HINT = 'Record a new, correcting entry instead of changing history.';
END;
$$;
