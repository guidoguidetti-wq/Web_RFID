import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/** Prodotto con le colonne descritte in Products_labels e il numero di items associati. */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) return NextResponse.json({ error: 'id richiesto' }, { status: 400 });
  try {
    const p = await query('SELECT * FROM "Products" WHERE product_id = $1', [id]);
    if (!p.rows.length) return NextResponse.json({ found: false });
    const product = p.rows[0];
    const labels = await query(
      'SELECT field_name, label_text FROM "Products_labels" ORDER BY field_name'
    );
    const fields = labels.rows
      .map((l: any) => ({ field: String(l.field_name).toLowerCase(), label: String(l.label_text ?? '').trim() }))
      .filter((l) => l.label && l.field in product)
      .map((l) => ({ ...l, value: product[l.field] ?? '' }));
    const c = await query('SELECT COUNT(*)::int AS n FROM "Items" WHERE item_product_id = $1', [id]);
    return NextResponse.json({ found: true, product_id: product.product_id, fields, itemsCount: c.rows[0].n });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
