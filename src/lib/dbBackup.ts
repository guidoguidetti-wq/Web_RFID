import type { PoolClient } from 'pg';

/** Ultima riga del file: se manca, il backup è incompleto. */
export const BACKUP_END = '-- Fine backup RFID';

const FETCH_ROWS = 5000;
const INSERT_ROWS = 500;

/**
 * Backup completo dello schema public in SQL: struttura, dati, sequenze, vincoli, indici, viste e trigger.
 * Su Vercel non c'è pg_dump: le definizioni si leggono dai cataloghi di PostgreSQL. Una sola transazione in
 * lettura, quindi i dati sono tutti dello stesso istante. Ripristino: psql -v ON_ERROR_STOP=1 -f file.sql
 * su un database vuoto.
 */
export async function* dumpDatabase(client: PoolClient): AsyncGenerator<string> {
  const rows = async (sql: string, params?: unknown[]) => (await client.query(sql, params)).rows;
  const column = async (sql: string) => (await rows(sql)).map((r: any) => r.sql as string);
  const block = (list: string[]) => (list.length ? list.join('\n') + '\n\n' : '');
  /** Esclude gli oggetti creati dalle estensioni. */
  const own = (oid: string, catalog: string) =>
    `NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.classid = '${catalog}'::regclass AND x.objid = ${oid} AND x.deptype = 'e')`;

  await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  // search_path vuoto: le definizioni riportano sempre lo schema, come fa pg_dump
  await client.query(`SET LOCAL search_path = ''`);
  await client.query(`SET LOCAL datestyle = 'ISO, MDY'`);
  await client.query(`SET LOCAL intervalstyle = 'postgres'`);
  await client.query(`SET LOCAL timezone = 'UTC'`);
  await client.query(`SET LOCAL statement_timeout = 0`);

  // Meglio nessun backup che uno a cui manca qualcosa senza dirlo
  const unknown = await rows(`
    SELECT c.relname AS name FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND ${own('c.oid', 'pg_class')}
      AND (c.relkind IN ('m', 'p', 'f') OR c.relrowsecurity OR c.relispartition OR (c.relkind = 'r' AND c.relnatts = 0))
    UNION ALL
    SELECT t.typname FROM pg_type t
    WHERE t.typnamespace = 'public'::regnamespace AND ${own('t.oid', 'pg_type')}
      AND (t.typtype IN ('d', 'r') OR (t.typtype = 'c' AND (SELECT relkind FROM pg_class WHERE oid = t.typrelid) = 'c'))
    UNION ALL
    SELECT p.proname FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'a' AND ${own('p.oid', 'pg_proc')}`);
  if (unknown.length) throw new Error(`Oggetti non gestiti dal backup: ${unknown.map((u: any) => u.name).join(', ')}`);

  const [info] = await rows(`SELECT current_database() AS db, current_setting('server_version') AS version, now()::text AS at`);
  yield `-- Backup completo RFID: struttura e dati\n-- Database ${info.db}, PostgreSQL ${info.version}, ${info.at}\n` +
    `-- Ripristino su un database vuoto: psql -v ON_ERROR_STOP=1 -d NUOVO_DB -f QUESTO_FILE\n\n` +
    `SET client_encoding = 'UTF8';\nSET standard_conforming_strings = on;\nSET check_function_bodies = false;\n` +
    `SET datestyle = 'ISO, MDY';\nSET intervalstyle = 'postgres';\nSET timezone = 'UTC';\n\nBEGIN;\n\n`;

  yield block(await column(`
    SELECT format('CREATE EXTENSION IF NOT EXISTS %I WITH SCHEMA %I;', e.extname, n.nspname) AS sql
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname <> 'plpgsql' AND n.nspname = 'public' ORDER BY e.extname`));

  yield block(await column(`
    SELECT format('CREATE TYPE %I.%I AS ENUM (%s);', 'public', t.typname, string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder)) AS sql
    FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typnamespace = 'public'::regnamespace AND ${own('t.oid', 'pg_type')}
    GROUP BY t.oid, t.typname ORDER BY t.oid`));

  // Sequenze: quelle delle colonne IDENTITY (deptype 'i') nascono con la tabella
  const sequences = await rows(`
    SELECT format('%I.%I', 'public', c.relname) AS name, s.seqtypid::regtype::text AS type, s.seqstart::text AS start,
           s.seqincrement::text AS inc, s.seqmin::text AS min, s.seqmax::text AS max, s.seqcache::text AS cache, s.seqcycle AS cycle,
           EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'i') AS identity,
           (SELECT format('%I.%I.%I', 'public', tc.relname, a.attname)
            FROM pg_depend d JOIN pg_class tc ON tc.oid = d.refobjid JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = d.refobjsubid
            WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'a' AND d.refobjsubid > 0) AS owner
    FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
    WHERE c.relnamespace = 'public'::regnamespace AND ${own('c.oid', 'pg_class')} ORDER BY c.relname`);
  const options = (s: any) =>
    `START WITH ${s.start} INCREMENT BY ${s.inc} MINVALUE ${s.min} MAXVALUE ${s.max} CACHE ${s.cache}${s.cycle ? ' CYCLE' : ''}`;
  yield block(sequences.filter((s: any) => !s.identity).map((s: any) => `CREATE SEQUENCE ${s.name} AS ${s.type} ${options(s)};`));

  yield block(await column(`
    SELECT pg_get_functiondef(p.oid) || ';' AS sql FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p', 'w') AND ${own('p.oid', 'pg_proc')} ORDER BY p.oid`));

  const columns = await rows(`
    SELECT c.oid::text AS oid, format('%I.%I', 'public', c.relname) AS tbl, quote_ident(a.attname) AS col,
           format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull, a.attidentity AS ident, a.attgenerated AS gen,
           pg_get_expr(d.adbin, d.adrelid) AS def,
           CASE WHEN a.attidentity <> '' THEN (
             SELECT format('%I.%I', 'public', sc.relname) FROM pg_depend x JOIN pg_class sc ON sc.oid = x.objid AND sc.relkind = 'S'
             WHERE x.classid = 'pg_class'::regclass AND x.refobjid = c.oid AND x.refobjsubid = a.attnum AND x.deptype = 'i') END AS seq,
           CASE WHEN a.attcollation <> 0 AND a.attcollation <> t.typcollation THEN a.attcollation::regcollation::text END AS coll
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND ${own('c.oid', 'pg_class')}
    ORDER BY c.relname, a.attnum`);
  const tables = new Map<string, any[]>();
  for (const c of columns) tables.set(c.tbl, [...(tables.get(c.tbl) ?? []), c]);

  for (const [table, cols] of Array.from(tables)) {
    const lines = cols.map((c) => {
      let line = `    ${c.col} ${c.type}`;
      if (c.coll) line += ` COLLATE ${c.coll}`;
      if (c.ident) {
        const s = sequences.find((x: any) => x.name === c.seq);
        line += ` GENERATED ${c.ident === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME ${s.name} ${options(s)})`;
      } else if (c.gen) line += ` GENERATED ALWAYS AS (${c.def}) STORED`;
      else if (c.def != null) line += ` DEFAULT ${c.def}`;
      return c.notnull ? line + ' NOT NULL' : line;
    });
    yield `CREATE TABLE ${table} (\n${lines.join(',\n')}\n);\n\n`;
  }
  yield block(sequences.filter((s: any) => s.owner).map((s: any) => `ALTER SEQUENCE ${s.name} OWNED BY ${s.owner};`));

  // Dati: i valori li scrive PostgreSQL (testo esatto), senza conversioni in JavaScript
  for (const [table, all] of Array.from(tables)) {
    const cols = all.filter((c) => !c.gen);
    if (!cols.length) continue;
    const head = `INSERT INTO ${table} (${cols.map((c) => c.col).join(', ')})${cols.some((c) => c.ident) ? ' OVERRIDING SYSTEM VALUE' : ''} VALUES\n`;
    await client.query(
      `DECLARE dump NO SCROLL CURSOR FOR SELECT '(' || ${cols.map((c) => `quote_nullable(${c.col}::text)`).join(` || ',' || `)} || ')' AS sql FROM ONLY ${table}`
    );
    let count = 0;
    for (;;) {
      const list = await column(`FETCH ${FETCH_ROWS} FROM dump`);
      if (!count) yield `-- Dati: ${table}\n`;
      count += list.length;
      let text = '';
      for (let i = 0; i < list.length; i += INSERT_ROWS) text += `${head}${list.slice(i, i + INSERT_ROWS).join(',\n')};\n`;
      if (text) yield text;
      if (list.length < FETCH_ROWS) break;
    }
    await client.query('CLOSE dump');
    yield `-- ${table}: ${count} righe\n\n`;
  }

  const values: string[] = [];
  for (const s of sequences) {
    const [v] = await rows(`SELECT last_value::text AS value, is_called AS called FROM ${s.name}`);
    values.push(`SELECT setval('${s.name.replace(/'/g, "''")}', ${v.value}, ${v.called});`);
  }
  yield block(values);

  // Prima chiavi primarie, univoche e controlli; le chiavi esterne dopo gli indici univoci
  const constraints = (filter: string) => column(`
    SELECT format('ALTER TABLE ONLY %I.%I ADD CONSTRAINT %I %s;', 'public', c.relname, k.conname, pg_get_constraintdef(k.oid)) AS sql
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND ${own('c.oid', 'pg_class')} AND ${filter}
    ORDER BY c.relname, k.contype DESC, k.conname`);
  yield block(await constraints(`k.contype IN ('p', 'u', 'c', 'x')`));
  yield block(await column(`
    SELECT pg_get_indexdef(i.indexrelid) || ';' AS sql
    FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND ${own('c.oid', 'pg_class')}
      AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x'))
    ORDER BY ic.relname`));
  yield block(await constraints(`k.contype = 'f'`));

  yield block(await column(`
    SELECT format('CREATE VIEW %I.%I%s AS', 'public', c.relname, coalesce(' WITH (' || array_to_string(c.reloptions, ', ') || ')', ''))
           || E'\\n' || pg_get_viewdef(c.oid) AS sql
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'v' AND ${own('c.oid', 'pg_class')} ORDER BY c.oid`));
  yield block(await column(`
    SELECT pg_get_triggerdef(t.oid) || ';' AS sql FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`));
  yield block(await column(`
    SELECT CASE WHEN d.objsubid = 0
             THEN format('COMMENT ON %s %I.%I IS %L;', CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'S' THEN 'SEQUENCE' WHEN 'i' THEN 'INDEX' ELSE 'TABLE' END, 'public', c.relname, d.description)
             ELSE format('COMMENT ON COLUMN %I.%I.%I IS %L;', 'public', c.relname, a.attname, d.description) END AS sql
    FROM pg_description d JOIN pg_class c ON c.oid = d.objoid AND d.classoid = 'pg_class'::regclass
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.objsubid
    WHERE c.relnamespace = 'public'::regnamespace AND ${own('c.oid', 'pg_class')} ORDER BY c.relname, d.objsubid`));

  await client.query('COMMIT');
  yield `COMMIT;\n\n${BACKUP_END}\n`;
}
