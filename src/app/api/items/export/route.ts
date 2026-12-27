import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { buildItemsWhere } from '@/lib/items';
import { csvResponse, fileStamp, toCsv } from '@/lib/csv';

/** Export CSV degli items filtrati (stessi filtri della griglia), tutti i campi della tabella Items. */
export async function GET(req: NextRequest) {
  try {
    const { whereSQL, params } = buildItemsWhere(req.nextUrl.searchParams);
    const result = await query(
      `SELECT i.* FROM "Items" i
       LEFT JOIN "Products" p ON i.item_product_id = p.product_id
       ${whereSQL}
       ORDER BY i.date_creation DESC`,
      params
    );
    const cols = result.fields.map((f) => f.name);
    const csv = toCsv(cols, result.rows.map((r: any) => cols.map((c) => r[c])));
    return csvResponse(csv, `ITEMS_${fileStamp()}.csv`);
  } catch (e: any) {
    console.error('Items export error:', e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
