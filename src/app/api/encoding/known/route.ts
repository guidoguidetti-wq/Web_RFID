import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

const MAX = 5000;

/**
 * Prodotto già associato agli EPC letti dal manager locale (sola lettura).
 * Body { epcs } → { [epc]: product_id | null } per ogni EPC richiesto.
 */
export async function POST(req: NextRequest) {
  try {
    const { epcs } = await req.json();
    if (!Array.isArray(epcs) || epcs.length > MAX || !epcs.every((e) => typeof e === 'string')) {
      return NextResponse.json({ error: `epcs: elenco di testi, massimo ${MAX}` }, { status: 400 });
    }
    const r = await query('SELECT item_id, item_product_id FROM items WHERE item_id = ANY($1)', [epcs]);
    const found = new Map(r.rows.map((i: any) => [i.item_id, i.item_product_id]));
    return NextResponse.json(Object.fromEntries(epcs.map((e: string) => [e, found.get(e) ?? null])));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
