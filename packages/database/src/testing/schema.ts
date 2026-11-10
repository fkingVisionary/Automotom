import type { Database } from "../client.js";

// Test-only: describes every user-visible object in a database, from the
// PostgreSQL catalogs, so tests can assert an exact schema state.

const USER_NAMESPACE = `n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_toast%' and n.nspname not like 'pg\\_temp\\_%'`;

const DESCRIBE = `
select entry from (
  select 'schema ' || n.nspname as entry from pg_namespace n where ${USER_NAMESPACE}
  union all
  select 'extension ' || extname from pg_extension
  union all
  select (case c.relkind when 'r' then 'table ' when 'p' then 'table ' when 'v' then 'view '
            when 'm' then 'materialized view ' when 'S' then 'sequence ' else 'relation ' end)
         || n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p', 'v', 'm', 'S', 'f') and ${USER_NAMESPACE}
  union all
  select 'column ' || n.nspname || '.' || c.relname || '.' || a.attname || ' '
         || format_type(a.atttypid, a.atttypmod)
         || case when a.attnotnull then ' not null' else '' end
         || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p') and ${USER_NAMESPACE}
  union all
  select 'constraint ' || n.nspname || '.' || c.relname || '.' || con.conname || ' '
         || pg_get_constraintdef(con.oid)
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
   where ${USER_NAMESPACE}
  union all
  select 'index ' || n.nspname || '.' || ci.relname || ' ' || pg_get_indexdef(i.indexrelid)
    from pg_index i
    join pg_class ci on ci.oid = i.indexrelid
    join pg_namespace n on n.oid = ci.relnamespace
   where ${USER_NAMESPACE}
  union all
  select 'function ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid)
         || ') returns ' || pg_get_function_result(p.oid) || ' language ' || l.lanname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where ${USER_NAMESPACE}
  union all
  select 'trigger ' || pg_get_triggerdef(t.oid) from pg_trigger t where not t.tgisinternal
) as objects
order by entry`;

// Full definitions, hashed, so a test can prove nothing changed at all.
const DIGEST = `
select md5(coalesce(string_agg(definition, E'\\n' order by definition), '')) as digest from (
  select pg_get_functiondef(p.oid) as definition
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${USER_NAMESPACE}
  union all
  select pg_get_triggerdef(t.oid) from pg_trigger t where not t.tgisinternal
) as definitions`;

export async function describeSchema(database: Database): Promise<string[]> {
  const { rows } = await database.$client.query<{ entry: string }>(DESCRIBE);
  return rows.map((row) => row.entry);
}

/** describeSchema plus a digest of every function and trigger definition. */
export async function schemaFingerprint(database: Database): Promise<{
  objects: string[];
  definitions: string | undefined;
}> {
  const { rows } = await database.$client.query<{ digest: string }>(DIGEST);
  return { objects: await describeSchema(database), definitions: rows[0]?.digest };
}
