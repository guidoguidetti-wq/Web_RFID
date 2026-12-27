/** Filtri della griglia Items: parametri filter_<col> (ILIKE, AND). */
export const ITEM_FILTER_COLUMNS = ['item_id', 'item_product_id', 'date_creation', 'date_lastseen', 'place_last', 'zone_last', 'fld01', 'fld02', 'fld03', 'fldd01'];
const PRODUCT_COLS = ['fld01', 'fld02', 'fld03', 'fldd01'];

/** WHERE su "Items" i LEFT JOIN "Products" p (stessa logica della GET /api/items). */
export function buildItemsWhere(searchParams: URLSearchParams): { whereSQL: string; params: any[] } {
  const clauses: string[] = [];
  const params: any[] = [];
  for (const col of ITEM_FILTER_COLUMNS) {
    const v = searchParams.get(`filter_${col}`);
    if (!v) continue;
    params.push(`%${v}%`);
    clauses.push(`${PRODUCT_COLS.includes(col) ? 'p' : 'i'}."${col}"::text ILIKE $${params.length}`);
  }
  return { whereSQL: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}
