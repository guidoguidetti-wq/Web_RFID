import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';

/** Registra in Items gli EPC letti, associati al prodotto, con place/zone dell'utente. */
export async function POST(req: NextRequest) {
  const client = await pool.connect();
  try {
    const { productId, userId, wsId, epcs } = await req.json();
    if (!productId || !userId || !Array.isArray(epcs) || !epcs.length) {
      return NextResponse.json({ error: 'productId, userId ed epcs richiesti' }, { status: 400 });
    }
    const list = epcs as { epc: string; tid?: string | null }[];
    await client.query('BEGIN');
    const p = await client.query('SELECT 1 FROM "Products" WHERE product_id = $1', [productId]);
    if (!p.rows.length) throw new Error(`Prodotto ${productId} non trovato`);
    const u = await client.query('SELECT usr_def_place, usr_def_zone FROM users WHERE usr_id = $1', [userId]);
    if (!u.rows.length) throw new Error('Utente non trovato');
    const { usr_def_place: place, usr_def_zone: zone } = u.rows[0];

    let inserted = 0;
    let updated = 0;
    for (const { epc, tid } of list) {
      if (!epc) continue;
      const r = await client.query(
        `INSERT INTO "Items" (item_id, item_product_id, date_creation, date_lastseen, place_last, zone_last, tid)
         VALUES ($1, $2, now(), now(), $3, $4, $5)
         ON CONFLICT (item_id) DO UPDATE SET
           item_product_id = EXCLUDED.item_product_id,
           date_lastseen = now(),
           place_last = EXCLUDED.place_last,
           zone_last = EXCLUDED.zone_last,
           tid = COALESCE(EXCLUDED.tid, "Items".tid)
         RETURNING (xmax = 0) AS inserted`,
        [epc, productId, place ?? null, zone ?? null, tid || null]
      );
      if (r.rows[0].inserted) inserted++; else updated++;
    }
    if (wsId) {
      await client.query('DELETE FROM items_manager WHERE im_w_id = $1 AND im_usr_id = $2 AND im_epc = ANY($3)', [
        wsId,
        String(userId),
        list.map((e) => e.epc),
      ]);
    }
    await client.query('COMMIT');
    return NextResponse.json({ inserted, updated, place, zone });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}
