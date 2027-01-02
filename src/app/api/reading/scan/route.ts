import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';

/**
 * Registra gli EPC letti nella sessione (inventory_items_temp, int_id = username).
 * Con checklist (tipi 2 e 3) gli attesi sono già presenti come "lost" da /api/reading/start: letti diventano
 * "expected", gli altri "unexpected". Senza checklist (tipo 4) è "expected" un EPC presente in items.
 * Gli EPC già registrati non cambiano.
 */
export async function POST(req: NextRequest) {
  const { username, epcs, type } = await req.json();
  if (!username || !Array.isArray(epcs) || ![2, 3, 4].includes(Number(type))) {
    return NextResponse.json({ error: 'username, epcs e type richiesti' }, { status: 400 });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE inventory_items_temp SET inv_expected = true, inv_lost = false
       WHERE int_id = $1::varchar AND int_epc = ANY($2::text[]) AND inv_lost = true`,
      [username, epcs]
    );
    await client.query(
      `INSERT INTO inventory_items_temp (int_id, int_inv_id, int_epc, inv_expected, inv_unexpected, inv_lost)
       SELECT $1::varchar, 0, r.epc, r.known, NOT r.known, false
       FROM (
         SELECT e.epc, ($3::int = 4 AND EXISTS (SELECT 1 FROM items i WHERE i.item_id = e.epc)) AS known
         FROM (SELECT DISTINCT unnest($2::text[]) AS epc) e
       ) r
       WHERE NOT EXISTS (SELECT 1 FROM inventory_items_temp t WHERE t.int_id = $1::varchar AND t.int_epc = r.epc)`,
      [username, epcs, Number(type)]
    );
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error processing scan:', error);
    return NextResponse.json({ error: error.message || 'Errore elaborazione lettura' }, { status: 500 });
  } finally {
    client.release();
  }
}
