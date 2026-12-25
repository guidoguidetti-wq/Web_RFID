import type { PoolClient } from 'pg';
import { query } from '@/lib/db';

const FIELD_RE = /^(product_id|fld\d+|fldd\d+)$/;

/** Colonne realmente presenti in "Products" utilizzabili per filtri/griglia */
export async function getProductColumns(): Promise<string[]> {
  const res = await query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'Products'`
  );
  return res.rows.map((r: any) => r.column_name).filter((c: string) => FIELD_RE.test(c));
}

/** Costruisce la WHERE dai parametri filter_<col> (ILIKE, AND) */
export function buildProductWhere(
  searchParams: URLSearchParams,
  validColumns: string[],
  startIndex = 1
): { whereSQL: string; params: any[] } {
  const clauses: string[] = [];
  const params: any[] = [];
  let i = startIndex;
  for (const col of validColumns) {
    const val = searchParams.get(`filter_${col}`);
    if (val) {
      clauses.push(`"${col}"::text ILIKE $${i++}`);
      params.push(`%${val}%`);
    }
  }
  return { whereSQL: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export interface CascadeCounts {
  products: number;
  items: number;
  movements: number;
  checklistItems: number;
  checklistProducts: number;
  inventoryItems: number;
  workOrderRows: number;
}

async function tableExists(client: PoolClient, name: string) {
  const r = await client.query('SELECT to_regclass($1) AS t', [name]);
  return r.rows[0].t !== null;
}

/**
 * Elimina (o conta, se dryRun) i prodotti indicati e tutte le dipendenze:
 * Items (+ Items_Old), Movements, checklist_items, inventory_items(_temp),
 * checklist_products, work_orders_raws (+ work_orders_old).
 * Va chiamata dentro una transazione quando dryRun = false.
 */
export async function cascadeProducts(
  client: PoolClient,
  productIds: string[],
  dryRun: boolean
): Promise<CascadeCounts> {
  const counts: CascadeCounts = {
    products: 0, items: 0, movements: 0, checklistItems: 0,
    checklistProducts: 0, inventoryItems: 0, workOrderRows: 0,
  };
  if (productIds.length === 0) return counts;

  const run = async (table: string, where: string, params: any[]) => {
    if (!(await tableExists(client, table))) return 0;
    const sql = dryRun
      ? `SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`
      : `DELETE FROM ${table} WHERE ${where}`;
    const r = await client.query(sql, params);
    return dryRun ? r.rows[0].n : r.rowCount ?? 0;
  };

  const itemRes = await client.query(
    'SELECT item_id FROM "Items" WHERE item_product_id = ANY($1)',
    [productIds]
  );
  let itemIds: string[] = itemRes.rows.map((r: any) => r.item_id);

  if (await tableExists(client, '"Items_Old"')) {
    const oldRes = await client.query(
      'SELECT item_id FROM "Items_Old" WHERE item_product_id = ANY($1)',
      [productIds]
    );
    itemIds = Array.from(new Set([...itemIds, ...oldRes.rows.map((r: any) => r.item_id)]));
  }

  if (itemIds.length > 0) {
    counts.movements = await run('"Movements"', 'mov_item_id = ANY($1) OR mov_epc = ANY($1)', [itemIds]);
    counts.checklistItems = await run('checklist_items', 'ckp_epc_id = ANY($1)', [itemIds]);
    counts.inventoryItems = await run('inventory_items', 'int_epc = ANY($1)', [itemIds]);
    await run('inventory_items_temp', 'int_epc = ANY($1)', [itemIds]);
  }

  counts.items = await run('"Items"', 'item_product_id = ANY($1)', [productIds]);
  await run('"Items_Old"', 'item_product_id = ANY($1)', [productIds]);
  counts.checklistProducts = await run('checklist_products', 'ckp_product_id = ANY($1)', [productIds]);
  counts.workOrderRows = await run('work_orders_raws', 'wor_sku = ANY($1)', [productIds]);
  await run('work_orders_old', 'wo_sku = ANY($1)', [productIds]);
  counts.products = await run('"Products"', 'product_id = ANY($1)', [productIds]);

  return counts;
}
