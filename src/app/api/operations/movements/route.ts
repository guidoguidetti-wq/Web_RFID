import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { USER_HEADER } from '@/lib/adminGuard';

/**
 * Documento da controllare. ?kind=wo|chk&code=… → righe per SKU (quantità sommate) ed EPC attesi.
 * Una checklist con EPC si controlla per EPC, altrimenti per SKU, come Shipping nell'app Android.
 */
export async function GET(req: NextRequest) {
  const kind = req.nextUrl.searchParams.get('kind');
  const code = req.nextUrl.searchParams.get('code')?.trim();
  if ((kind !== 'wo' && kind !== 'chk') || !code) return NextResponse.json({ error: 'kind e code richiesti' }, { status: 400 });
  const name = kind === 'wo' ? 'Work Order' : 'Checklist';
  try {
    const h = await query(
      kind === 'wo'
        ? `SELECT wo_id AS id, wo_number AS code, wo_title AS title FROM work_orders
           WHERE lower(wo_number) = lower($1) ORDER BY (wo_number = $1) DESC LIMIT 1`
        : `SELECT chk_id AS id, chk_code AS code, chk_notes AS title FROM checklist
           WHERE lower(chk_code) = lower($1) ORDER BY (chk_code = $1) DESC LIMIT 1`,
      [code]
    );
    if (!h.rows.length) return NextResponse.json({ error: `${name} ${code} non trovato` }, { status: 404 });
    const { id, ...head } = h.rows[0];
    const epcs = kind === 'chk'
      ? (await query(`SELECT DISTINCT ckp_epc_id AS epc FROM checklist_items WHERE ckp_chl_id = $1 AND ckp_epc_id <> ''`, [id])).rows.map((r: any) => r.epc)
      : [];
    const rows = epcs.length
      ? []
      : (await query(
          `SELECT d.sku, p.fldd01 AS description, sum(d.qta)::int AS qta
           FROM (${kind === 'wo'
             ? 'SELECT wor_sku AS sku, wor_qta AS qta FROM work_orders_raws WHERE wor_wo_id = $1'
             : 'SELECT ckp_product_id AS sku, COALESCE(ckp_qta, 0) AS qta FROM checklist_products WHERE ckp_chl_id = $1'}) d
           LEFT JOIN products p ON p.product_id = d.sku
           GROUP BY d.sku, p.fldd01 HAVING sum(d.qta) > 0 ORDER BY d.sku`,
          [id]
        )).rows;
    if (!epcs.length && !rows.length) return NextResponse.json({ error: `${name} ${head.code}: nessuna riga con quantità` }, { status: 400 });
    return NextResponse.json({ kind, ...head, epcs, rows });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * Registra i movimenti verso place/zone e aggiorna la posizione degli item, tutto o niente.
 * Gli EPC non censiti in items sono ignorati.
 */
export async function POST(req: NextRequest) {
  const uid = parseInt(req.headers.get(USER_HEADER) || '', 10);
  if (!Number.isFinite(uid)) return NextResponse.json({ error: 'Utente non identificato: effettua di nuovo il login.' }, { status: 401 });
  const { epcs, place, zone, ref, notes, reader } = await req.json();
  if (!Array.isArray(epcs) || !epcs.length || !place || !zone) {
    return NextResponse.json({ error: 'epcs, place e zone richiesti' }, { status: 400 });
  }
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = await client.query(
      `SELECT (SELECT usr_name FROM users WHERE usr_id = $1) AS name,
              EXISTS (SELECT 1 FROM places WHERE place_id = $2) AS place,
              EXISTS (SELECT 1 FROM zones WHERE zone_id = $3) AS zone`,
      [uid, place, zone]
    );
    if (!c.rows[0].name) throw new Error('Utente non trovato');
    if (!c.rows[0].place) throw new Error(`Place ${place} non trovato`);
    if (!c.rows[0].zone) throw new Error(`Zone ${zone} non trovata`);
    const m = await client.query(
      `INSERT INTO movements (mov_epc, mov_dest_place, mov_dest_zone, mov_timestamp, mov_user, mov_reader, mov_ref, mov_notes)
       SELECT item_id, $2, $3, now(), $4, $5, $6, $7 FROM items WHERE item_id = ANY($1::text[])`,
      [epcs, place, zone, c.rows[0].name, text(reader, 30), text(ref, 255), text(notes, 10000)]
    );
    await client.query(
      `UPDATE items SET place_last = $2, zone_last = $3, date_lastseen = now() WHERE item_id = ANY($1::text[])`,
      [epcs, place, zone]
    );
    await client.query('COMMIT');
    return NextResponse.json({ moved: m.rowCount });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}
