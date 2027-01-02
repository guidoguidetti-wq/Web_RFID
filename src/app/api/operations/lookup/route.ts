import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/** Dati degli EPC letti. Body { epcs } → solo quelli censiti in items. */
export async function POST(req: NextRequest) {
  try {
    const { epcs } = await req.json();
    if (!Array.isArray(epcs)) return NextResponse.json({ error: 'epcs richiesti' }, { status: 400 });
    const r = await query(
      `SELECT i.item_id AS epc, i.item_product_id AS product, p.fld01, p.fld02, p.fld03, p.fldd01,
              i.place_last AS place, i.zone_last AS zone
       FROM items i LEFT JOIN products p ON p.product_id = i.item_product_id
       WHERE i.item_id = ANY($1::text[])`,
      [epcs]
    );
    return NextResponse.json(r.rows);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
