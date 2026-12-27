import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';

/** Gestione della tabella configurations: riservata agli utenti admin. */

/** ?userId= → configurazioni dell'utente; senza parametri → numero di record per utente. */
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const userId = req.nextUrl.searchParams.get('userId');
    if (userId) {
      const r = await query(
        `SELECT usr_id, config_key, config_value, config_group, description, updated_at
         FROM configurations WHERE usr_id = $1 ORDER BY config_group, config_key`,
        [userId]
      );
      return NextResponse.json(r.rows);
    }
    const r = await query(
      `SELECT u.usr_id, u.usr_name, COUNT(c.config_key)::int AS count
       FROM users u LEFT JOIN configurations c ON c.usr_id = u.usr_id
       GROUP BY u.usr_id, u.usr_name ORDER BY u.usr_name`
    );
    return NextResponse.json(r.rows);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * Copia da: { action: 'copy', from, to, overwrite }.
 * Se il destinatario ha già record e overwrite non è true risponde 409 con il numero di record.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { action, from, to, overwrite } = await req.json();
  const src = parseInt(String(from), 10);
  const dst = parseInt(String(to), 10);
  if (action !== 'copy' || !Number.isFinite(src) || !Number.isFinite(dst)) {
    return NextResponse.json({ error: 'Parametri non validi' }, { status: 400 });
  }
  if (src === dst) return NextResponse.json({ error: 'Utente origine e destinatario coincidono' }, { status: 400 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const srcCount = await client.query('SELECT COUNT(*)::int AS n FROM configurations WHERE usr_id = $1', [src]);
    if (!srcCount.rows[0].n) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: "L'utente origine non ha configurazioni" }, { status: 400 });
    }
    const existing = await client.query('SELECT COUNT(*)::int AS n FROM configurations WHERE usr_id = $1', [dst]);
    if (existing.rows[0].n > 0 && overwrite !== true) {
      await client.query('ROLLBACK');
      return NextResponse.json({ existing: existing.rows[0].n }, { status: 409 });
    }
    const del = await client.query('DELETE FROM configurations WHERE usr_id = $1', [dst]);
    const ins = await client.query(
      `INSERT INTO configurations (usr_id, config_key, config_value, config_group, description, updated_at)
       SELECT $2, config_key, config_value, config_group, description, now()
       FROM configurations WHERE usr_id = $1`,
      [src, dst]
    );
    await client.query('COMMIT');
    return NextResponse.json({ copied: ins.rowCount, replaced: del.rowCount });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}

/**
 * Inserimento / modifica: { userId, rows: [{config_key, config_value, config_group, description}], propagate }.
 * Con propagate i record vengono scritti (insert o update) anche per tutti gli altri utenti.
 */
export async function PUT(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { userId, rows, propagate } = await req.json();
  const uid = parseInt(String(userId), 10);
  const list = (Array.isArray(rows) ? rows : []).filter((r: any) => String(r?.config_key ?? '').trim());
  if (!Number.isFinite(uid) || !list.length) {
    return NextResponse.json({ error: 'Utente e record richiesti' }, { status: 400 });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const targets: number[] = propagate
      ? (await client.query('SELECT usr_id FROM users')).rows.map((r: any) => r.usr_id)
      : [uid];
    let written = 0;
    for (const r of list) {
      const key = String(r.config_key).trim();
      const group = String(r.config_group ?? '').trim() || 'general';
      const res = await client.query(
        `INSERT INTO configurations (usr_id, config_key, config_value, config_group, description, updated_at)
         SELECT u, $2, $3, $4, $5, now() FROM unnest($1::int[]) AS u
         ON CONFLICT (usr_id, config_key) DO UPDATE SET
           config_value = EXCLUDED.config_value,
           config_group = EXCLUDED.config_group,
           description = EXCLUDED.description,
           updated_at = now()`,
        [targets, key, r.config_value ?? null, group, r.description?.trim() || null]
      );
      written += res.rowCount ?? 0;
    }
    await client.query('COMMIT');
    return NextResponse.json({ saved: list.length, users: targets.length, written });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}
