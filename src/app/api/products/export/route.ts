import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getProductColumns, buildProductWhere } from '@/lib/products';
import { csvResponse, fileStamp, toCsv } from '@/lib/csv';

/**
 * Export CSV dei prodotti filtrati (stessi parametri filter_<col> della griglia), tutti i campi.
 * Intestazioni = etichette di Products_labels (come il template PRO_), altrimenti il nome del campo.
 */
export async function GET(req: NextRequest) {
  try {
    const { whereSQL, params } = buildProductWhere(req.nextUrl.searchParams, await getProductColumns());
    const result = await query(`SELECT * FROM "Products" ${whereSQL} ORDER BY product_id ASC`, params);

    const labels: Record<string, string> = {};
    try {
      const l = await query('SELECT field_name, label_text FROM "Products_labels"');
      for (const r of l.rows) {
        const text = String(r.label_text ?? '').replace(/[;\r\n]+/g, ' ').trim();
        if (text) labels[String(r.field_name).toLowerCase()] = text;
      }
    } catch {
      // senza labels si usano i nomi dei campi
    }

    const cols = result.fields.map((f) => f.name);
    const header = cols.map((c) => labels[c.toLowerCase()] ?? c);
    const csv = toCsv(header, result.rows.map((r: any) => cols.map((c) => r[c])));
    return csvResponse(csv, `PRODOTTI_${fileStamp()}.csv`);
  } catch (e: any) {
    console.error('Products export error:', e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
