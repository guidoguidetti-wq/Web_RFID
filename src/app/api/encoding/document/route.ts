import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/**
 * Encoding da Work Order / Checklist.
 * GET ?kind=wo|chk&code=…  → testata e righe di dettaglio (SKU, quantità, contatore Encoded)
 * GET ?kind=wo|chk&list=1  → codici recenti, per i suggerimenti del campo codice
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get('kind');
  if (kind !== 'wo' && kind !== 'chk') return NextResponse.json({ error: 'kind = wo o chk' }, { status: 400 });
  try {
    if (sp.get('list')) {
      const r = kind === 'wo'
        ? await query(
            `SELECT wo_number AS code, wo_title AS title FROM work_orders
             WHERE wo_status NOT IN ('CHIUSO', 'ANNULLATO') ORDER BY wo_id DESC LIMIT 200`)
        : await query(`SELECT chk_code AS code, chk_notes AS title FROM checklist ORDER BY chk_id DESC LIMIT 200`);
      return NextResponse.json(r.rows);
    }
    const code = sp.get('code')?.trim();
    if (!code) return NextResponse.json({ error: 'code richiesto' }, { status: 400 });

    if (kind === 'wo') {
      const h = await query(
        `SELECT wo_id AS id, wo_number AS code, wo_title AS title, wo_status AS status FROM work_orders
         WHERE lower(wo_number) = lower($1) ORDER BY (wo_number = $1) DESC LIMIT 1`,
        [code]
      );
      if (!h.rows.length) return NextResponse.json({ found: false });
      const rows = await query(
        `SELECT r.wor_id AS row_id, r.wor_sku AS sku, p.fld02 AS description, r.wor_qta AS qta,
                r.wor_encoded AS encoded, r.wor_attr1 AS attr1, r.wor_attr2 AS attr2, r.wor_attr3 AS attr3,
                (p.product_id IS NOT NULL) AS known
         FROM work_orders_raws r LEFT JOIN products p ON p.product_id = r.wor_sku
         WHERE r.wor_wo_id = $1 ORDER BY r.wor_id`,
        [h.rows[0].id]
      );
      return NextResponse.json({ found: true, kind, ...h.rows[0], rows: rows.rows });
    }

    const h = await query(
      `SELECT chk_id AS id, chk_code AS code, chk_notes AS title, NULL AS status FROM checklist
       WHERE lower(chk_code) = lower($1) ORDER BY (chk_code = $1) DESC LIMIT 1`,
      [code]
    );
    if (!h.rows.length) return NextResponse.json({ found: false });
    const rows = await query(
      `SELECT c.ckp_id AS row_id, c.ckp_product_id AS sku, p.fld02 AS description, COALESCE(c.ckp_qta, 0) AS qta,
              c.ckp_encoded AS encoded, NULL AS attr1, NULL AS attr2, NULL AS attr3,
              (p.product_id IS NOT NULL) AS known
       FROM checklist_products c LEFT JOIN products p ON p.product_id = c.ckp_product_id
       WHERE c.ckp_chl_id = $1 ORDER BY c.ckp_id`,
      [h.rows[0].id]
    );
    return NextResponse.json({ found: true, kind, ...h.rows[0], rows: rows.rows });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
