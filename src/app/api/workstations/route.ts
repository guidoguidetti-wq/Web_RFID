import { NextRequest, NextResponse } from 'next/server';
import { query, pool } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';

interface ColInfo { name: string; type: string }

/** Colonne modificabili di workstations (tutte tranne w_id), con il tipo per la conversione. */
async function getColumns(): Promise<ColInfo[]> {
  const res = await query(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'workstations' AND column_name <> 'w_id'
     ORDER BY ordinal_position`
  );
  return res.rows
    .filter((r: any) => /^w_[a-z0-9_]+$/.test(r.column_name))
    .map((r: any) => ({ name: r.column_name, type: r.data_type }));
}

function coerce(value: any, type: string) {
  if (value === undefined || value === null || value === '') return null;
  if (type === 'integer' || type === 'smallint' || type === 'bigint') {
    const n = parseInt(String(value), 10);
    return Number.isNaN(n) ? null : n;
  }
  if (type === 'boolean') return value === true || value === 'true' || value === 1 || value === '1';
  return String(value);
}

function pickValues(body: any, cols: ColInfo[]) {
  const used = cols.filter((c) => Object.prototype.hasOwnProperty.call(body, c.name));
  return { used, values: used.map((c) => coerce(body[c.name], c.type)) };
}

export async function GET() {
  try {
    const result = await query('SELECT * FROM workstations ORDER BY w_id ASC');
    return NextResponse.json(result.rows);
  } catch (error) {
    console.error('Error fetching workstations:', error);
    return NextResponse.json({ error: 'Errore nel recupero workstations' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { used, values } = pickValues(body, await getColumns());
    if (used.length === 0) return NextResponse.json({ error: 'Nessun dato' }, { status: 400 });
    const sql = `INSERT INTO workstations (${used.map((c) => `"${c.name}"`).join(', ')})
                 VALUES (${used.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`;
    const result = await query(sql, values);
    return NextResponse.json(result.rows[0], { status: 201 });
  } catch (error) {
    console.error('Error creating workstation:', error);
    return NextResponse.json({ error: 'Errore nella creazione workstation' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const id = parseInt(String(body.w_id), 10);
    if (!id) return NextResponse.json({ error: 'w_id mancante' }, { status: 400 });
    const { used, values } = pickValues(body, await getColumns());
    if (used.length === 0) return NextResponse.json({ error: 'Nessun dato da aggiornare' }, { status: 400 });
    const sql = `UPDATE workstations SET ${used.map((c, i) => `"${c.name}" = $${i + 2}`).join(', ')}
                 WHERE w_id = $1 RETURNING *`;
    const result = await query(sql, [id, ...values]);
    if (result.rowCount === 0) return NextResponse.json({ error: 'Workstation non trovata' }, { status: 404 });
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating workstation:', error);
    return NextResponse.json({ error: "Errore nell'aggiornamento workstation" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const id = parseInt(new URL(req.url).searchParams.get('id') || '', 10);
  if (!id) return NextResponse.json({ error: 'ID mancante' }, { status: 400 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Gli utenti che la usavano come workstation di default restano senza
    const users = await client.query('UPDATE users SET usr_def_work = NULL WHERE usr_def_work = $1', [id]);
    await client.query(
      `UPDATE configurations SET config_value = '', updated_at = now()
       WHERE lower(config_key) = 'defaultworkstationid' AND trim(config_value) = $1::text`,
      [id]
    );
    await client.query('DELETE FROM workstations WHERE w_id = $1', [id]);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, usersUpdated: users.rowCount });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error deleting workstation:', error);
    return NextResponse.json({ error: 'Errore nella cancellazione workstation' }, { status: 500 });
  } finally {
    client.release();
  }
}
