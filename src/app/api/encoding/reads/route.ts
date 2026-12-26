import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/** EPC letti dalla workstation (items_manager), con l'eventuale prodotto già associato. */
export async function GET(req: NextRequest) {
  const wsId = req.nextUrl.searchParams.get('wsId');
  const userId = req.nextUrl.searchParams.get('userId');
  if (!wsId) return NextResponse.json({ error: 'wsId richiesto' }, { status: 400 });
  try {
    const params: any[] = [wsId];
    if (userId) params.push(userId);
    const r = await query(
      `SELECT DISTINCT ON (m.im_epc)
              m.im_id, m.im_epc, m.im_tid, m.im_rssi, m.im_timestamp, m.im_usr_id,
              i.item_product_id AS current_product
       FROM items_manager m
       LEFT JOIN "Items" i ON i.item_id = m.im_epc
       WHERE m.im_w_id = $1 AND m.im_epc IS NOT NULL ${userId ? 'AND m.im_usr_id = $2' : ''}
       ORDER BY m.im_epc, m.im_timestamp DESC`,
      params
    );
    const rows = r.rows.sort((a: any, b: any) => a.im_id - b.im_id);
    return NextResponse.json(rows);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** Elimina le letture precedenti di workstation e utente (a ogni START / Clear). */
export async function DELETE(req: NextRequest) {
  const wsId = req.nextUrl.searchParams.get('wsId');
  const userId = req.nextUrl.searchParams.get('userId');
  if (!wsId || !userId) return NextResponse.json({ error: 'wsId e userId richiesti' }, { status: 400 });
  try {
    const r = await query('DELETE FROM items_manager WHERE im_w_id = $1 AND im_usr_id = $2', [wsId, userId]);
    return NextResponse.json({ deleted: r.rowCount });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
