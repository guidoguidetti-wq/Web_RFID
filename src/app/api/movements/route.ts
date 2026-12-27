import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

const LIMIT = 1000;

/** Movimenti (ultimi 1000) con prodotto dell'EPC e relativo fldd01. ?product= limita agli EPC del prodotto. */
export async function GET(req: NextRequest) {
  try {
    const product = req.nextUrl.searchParams.get('product')?.trim();
    const params: any[] = [];
    let where = '';
    if (product) {
      params.push(product);
      where = 'WHERE i.item_product_id = $1';
    }
    const sql = `
      SELECT
        m.mov_id,
        m.mov_epc,
        i.item_product_id AS product_id,
        pr.fldd01 AS product_fldd01,
        p.place_name as "Place",
        z.zone_name as "Zone",
        m.mov_timestamp,
        m.mov_user,
        m.mov_ref,
        m.mov_readscount as mov_readcount,
        m.mov_rssiavg
      FROM "Movements" m
      LEFT JOIN "Items" i ON i.item_id = COALESCE(m.mov_item_id, m.mov_epc)
      LEFT JOIN "Products" pr ON pr.product_id = i.item_product_id
      LEFT JOIN "Places" p ON m.mov_dest_place = p.place_id
      LEFT JOIN "Zones" z ON m.mov_dest_zone = z.zone_id
      ${where}
      ORDER BY m.mov_timestamp DESC
      LIMIT ${LIMIT}
    `;
    const [result, label] = await Promise.all([
      query(sql, params),
      query(`SELECT label_text FROM "Products_labels" WHERE lower(field_name) = 'fldd01'`).catch(() => ({ rows: [] as any[] })),
    ]);
    return NextResponse.json({
      rows: result.rows,
      limit: LIMIT,
      fldd01Label: String(label.rows[0]?.label_text ?? '').trim() || 'fldd01',
    });
  } catch (error) {
    console.error('Error fetching all movements:', error);
    return NextResponse.json({ error: 'Errore nel recupero movimenti' }, { status: 500 });
  }
}
