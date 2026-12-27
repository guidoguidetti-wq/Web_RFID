import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { getProductColumns, buildProductWhere, cascadeProducts } from '@/lib/products';
import { requireAdmin } from '@/lib/adminGuard';

/**
 * Eliminazione (anche massiva) dei prodotti con cascata sulle dipendenze.
 * Body:
 *  - ids: string[]                        -> prodotti selezionati manualmente
 *  - filters: { [col]: string }           -> tutti i prodotti che soddisfano i filtri (se ids assente)
 *  - dryRun: boolean                      -> restituisce solo i conteggi (per la conferma)
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const client = await pool.connect();
  let inTx = false;
  try {
    const body = await req.json();
    const dryRun = body.dryRun === true;
    let ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];

    if (!Array.isArray(body.ids)) {
      const filters = body.filters && typeof body.filters === 'object' ? body.filters : {};
      const sp = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => { if (v) sp.append(`filter_${k}`, String(v)); });
      const { whereSQL, params } = buildProductWhere(sp, await getProductColumns());
      const r = await client.query(`SELECT product_id FROM "Products" ${whereSQL}`, params);
      ids = r.rows.map((row: any) => row.product_id);
    }

    if (ids.length === 0) {
      return NextResponse.json({ success: true, products: 0, ids: [] });
    }

    if (!dryRun) {
      await client.query('BEGIN');
      inTx = true;
    }
    const counts = await cascadeProducts(client, ids, dryRun);
    if (inTx) await client.query('COMMIT');

    return NextResponse.json({ success: true, dryRun, ...counts });
  } catch (error) {
    if (inTx) await client.query('ROLLBACK');
    console.error('Error bulk deleting products:', error);
    return NextResponse.json({ error: 'Errore nella cancellazione prodotti' }, { status: 500 });
  } finally {
    client.release();
  }
}
