import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/**
 * TAG Info, sola lettura. ?epc=…               → item, prodotto, etichette e work order
 *                         ?epc=…&movements=1   → movimenti del tag, dal più recente
 * Il DB non lega un tag a un work order: link = 'item' (wo_item_id), 'movement' (riferimento di un suo
 * movimento) oppure 'product' (il work order contiene lo SKU del tag).
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const epc = sp.get('epc');
  if (!epc) return NextResponse.json({ error: 'epc richiesto' }, { status: 400 });
  try {
    if (sp.get('movements')) {
      const m = await query(
        `SELECT m.mov_id AS id, m.mov_timestamp AS at, m.mov_dest_place AS place, p.place_name, m.mov_dest_zone AS zone, z.zone_name,
                m.mov_user AS "user", m.mov_reader AS reader, m.mov_ref AS ref, m.mov_notes AS notes
         FROM movements m
         LEFT JOIN places p ON p.place_id = m.mov_dest_place
         LEFT JOIN zones z ON z.zone_id = m.mov_dest_zone
         WHERE m.mov_epc = $1 OR m.mov_item_id = $1
         ORDER BY m.mov_timestamp DESC NULLS LAST, m.mov_id DESC LIMIT 500`,
        [epc]
      );
      return NextResponse.json(m.rows);
    }

    const item = await query(
      `SELECT i.*, p.place_name, z.zone_name FROM items i
       LEFT JOIN places p ON p.place_id = i.place_last
       LEFT JOIN zones z ON z.zone_id = i.zone_last
       WHERE i.item_id = $1`,
      [epc]
    );
    if (!item.rows.length) return NextResponse.json({ error: 'Tag non censito' }, { status: 404 });
    const product = item.rows[0].item_product_id;
    const [p, labels, wo] = await Promise.all([
      query('SELECT * FROM products WHERE product_id = $1', [product]),
      query('SELECT lower(field_name) AS field, label_text AS label FROM products_labels'),
      query(
        `SELECT w.wo_id AS id, w.wo_number AS number, w.wo_title AS title, w.wo_status AS status, w.wo_due_date AS due,
                r.qta, r.encoded, r.attrs,
                CASE WHEN w.wo_item_id = $1 THEN 'item' WHEN m.ok THEN 'movement' ELSE 'product' END AS link
         FROM work_orders w
         LEFT JOIN LATERAL (
           SELECT sum(x.wor_qta)::int AS qta, sum(x.wor_encoded)::int AS encoded,
                  string_agg(DISTINCT nullif(concat_ws(' / ', nullif(x.wor_attr1, ''), nullif(x.wor_attr2, ''), nullif(x.wor_attr3, '')), ''), ', ') AS attrs
           FROM work_orders_raws x WHERE x.wor_wo_id = w.wo_id AND x.wor_sku = $2
         ) r ON true
         CROSS JOIN LATERAL (
           SELECT EXISTS (SELECT 1 FROM movements mm WHERE mm.mov_epc = $1 AND lower(mm.mov_ref) = lower(w.wo_number)) AS ok
         ) m
         WHERE w.wo_item_id = $1 OR m.ok OR r.qta IS NOT NULL
         ORDER BY (w.wo_item_id IS NOT DISTINCT FROM $1) DESC, m.ok DESC, w.wo_id DESC LIMIT 50`,
        [epc, product]
      ),
    ]);
    return NextResponse.json({
      item: item.rows[0],
      product: p.rows[0] ?? null,
      labels: Object.fromEntries(labels.rows.map((l: any) => [l.field, l.label])),
      workOrders: wo.rows,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
