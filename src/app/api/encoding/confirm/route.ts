import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';

/**
 * Registra in Items gli EPC letti, associati al prodotto, con place/zone dell'utente.
 * target opzionale { kind: 'wo' | 'chk', rowId }: incrementa il contatore Encoded della riga
 * (work_orders_raws.wor_encoded / checklist_products.ckp_encoded) del numero di EPC che non erano
 * già associati al prodotto (rilettura dello stesso tag = nessun incremento).
 */
export async function POST(req: NextRequest) {
  const client = await pool.connect();
  try {
    const { productId, userId, wsId, epcs, target } = await req.json();
    if (!productId || !userId || !Array.isArray(epcs) || !epcs.length) {
      return NextResponse.json({ error: 'productId, userId ed epcs richiesti' }, { status: 400 });
    }
    const list = epcs as { epc: string; tid?: string | null }[];
    await client.query('BEGIN');
    const p = await client.query('SELECT 1 FROM products WHERE product_id = $1', [productId]);
    if (!p.rows.length) throw new Error(`Prodotto ${productId} non trovato`);
    const u = await client.query('SELECT usr_def_place, usr_def_zone FROM users WHERE usr_id = $1', [userId]);
    if (!u.rows.length) throw new Error('Utente non trovato');
    const { usr_def_place: place, usr_def_zone: zone } = u.rows[0];

    const before = await client.query('SELECT item_id, item_product_id FROM items WHERE item_id = ANY($1)', [
      list.map((e) => e.epc).filter(Boolean),
    ]);
    const already = new Set(before.rows.filter((r: any) => r.item_product_id === productId).map((r: any) => r.item_id));
    const fresh = new Set(list.map((e) => e.epc).filter((e) => e && !already.has(e))).size;

    let inserted = 0;
    let updated = 0;
    for (const { epc, tid } of list) {
      if (!epc) continue;
      const r = await client.query(
        `INSERT INTO items (item_id, item_product_id, date_creation, date_lastseen, place_last, zone_last, tid)
         VALUES ($1, $2, now(), now(), $3, $4, $5)
         ON CONFLICT (item_id) DO UPDATE SET
           item_product_id = EXCLUDED.item_product_id,
           date_lastseen = now(),
           place_last = EXCLUDED.place_last,
           zone_last = EXCLUDED.zone_last,
           tid = COALESCE(EXCLUDED.tid, items.tid)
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
    let encoded: number | null = null;
    if (target && (target.kind === 'wo' || target.kind === 'chk') && target.rowId) {
      const r = target.kind === 'wo'
        ? await client.query(
            'UPDATE work_orders_raws SET wor_encoded = wor_encoded + $2 WHERE wor_id = $1 AND wor_sku = $3 RETURNING wor_encoded AS n',
            [target.rowId, fresh, productId])
        : await client.query(
            'UPDATE checklist_products SET ckp_encoded = ckp_encoded + $2 WHERE ckp_id = $1 AND ckp_product_id = $3 RETURNING ckp_encoded AS n',
            [target.rowId, fresh, productId]);
      if (!r.rows.length) throw new Error('Riga del documento non trovata o con un prodotto diverso');
      encoded = r.rows[0].n;
    }
    await client.query('COMMIT');
    return NextResponse.json({ inserted, updated, place, zone, fresh, encoded });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}
