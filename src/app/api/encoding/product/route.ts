import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/** Prodotto con le colonne descritte in Products_labels e il numero di items associati. */
export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams.get('search')?.trim();
  if (search) return searchProducts(search);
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

const SEARCH_LIMIT = 100;

/** Ricerca per codice parziale: prodotti il cui product_id contiene il testo digitato. */
async function searchProducts(text: string) {
  try {
    const labels = await query('SELECT field_name, label_text FROM "Products_labels" ORDER BY field_name');
    const cols = await query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'Products'`
    );
    const existing = new Set(cols.rows.map((c: any) => c.column_name));
    const fields = labels.rows
      .map((l: any) => ({ field: String(l.field_name).toLowerCase(), label: String(l.label_text ?? '').trim() }))
      .filter((l) => l.label && /^(fld\d+|fldd\d+)$/.test(l.field) && existing.has(l.field))
      .slice(0, 4);
    const like = `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    const select = ['product_id', ...fields.map((f) => `"${f.field}"`)].join(', ');
    const r = await query(
      `SELECT ${select}, COUNT(*) OVER()::int AS total FROM "Products"
       WHERE product_id ILIKE $1 ORDER BY product_id LIMIT ${SEARCH_LIMIT}`,
      [like]
    );
    return NextResponse.json({
      fields,
      total: r.rows[0]?.total ?? 0,
      rows: r.rows.map(({ total, ...row }: any) => row),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
