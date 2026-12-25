import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Esegue la query e restituisce le righe; in caso di errore (tabella assente) null. */
async function safe<T = any>(sql: string): Promise<T[] | null> {
  try {
    return (await query(sql)).rows as T[];
  } catch (error) {
    console.warn('dashboard query failed:', sql, error);
    return null;
  }
}

const one = async (sql: string) => {
  const rows = await safe(sql);
  return rows ? rows[0] : null;
};

export async function GET() {
  const [
    products, items, movements, inventories, workOrders,
    checklists, places, zones, users, people, itemsByPlace, recentMovements, recentInventories,
  ] = await Promise.all([
    one(`SELECT COUNT(*)::int AS total FROM "Products"`),
    one(`SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE date_lastseen >= NOW() - INTERVAL '30 days')::int AS seen30,
                COUNT(*) FILTER (WHERE date_creation >= NOW() - INTERVAL '30 days')::int AS created30,
                MAX(date_lastseen) AS last_seen
         FROM "Items"`),
    one(`SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE mov_timestamp >= NOW() - INTERVAL '7 days')::int AS last7,
                MAX(mov_timestamp) AS last
         FROM "Movements"`),
    one(`SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE inv_state = 'OPEN')::int AS open
         FROM inventories`),
    one(`SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE wo_status NOT IN ('CHIUSO', 'ANNULLATO'))::int AS open
         FROM work_orders`),
    one(`SELECT COUNT(*)::int AS total FROM checklist`),
    one(`SELECT COUNT(*)::int AS total FROM "Places"`),
    one(`SELECT COUNT(*)::int AS total FROM "Zones"`),
    one(`SELECT COUNT(*)::int AS total FROM users`),
    one(`SELECT COUNT(*)::int AS total FROM "People"`),
    safe(`SELECT i.place_last AS place_id, COALESCE(p.place_name, i.place_last, 'Non assegnato') AS place_name,
                 COUNT(*)::int AS total
          FROM "Items" i LEFT JOIN "Places" p ON p.place_id = i.place_last
          GROUP BY i.place_last, p.place_name
          ORDER BY total DESC LIMIT 8`),
    safe(`SELECT mov_id, mov_epc, mov_dest_place, mov_dest_zone, mov_timestamp, mov_user
          FROM "Movements" ORDER BY mov_timestamp DESC NULLS LAST LIMIT 8`),
    safe(`SELECT inv_id, inv_name, inv_state, inv_start_date, inv_place_id
          FROM inventories ORDER BY inv_start_date DESC NULLS LAST LIMIT 5`),
  ]);

  return NextResponse.json({
    products, items, movements, inventories, workOrders,
    checklists, places, zones, users, people,
    itemsByPlace: itemsByPlace ?? [],
    recentMovements: recentMovements ?? [],
    recentInventories: recentInventories ?? [],
  });
}
