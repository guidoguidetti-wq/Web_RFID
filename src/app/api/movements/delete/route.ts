import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';

/** Elimina i movimenti indicati (riservato agli admin). Body: { ids: number[] } */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { ids } = await req.json();
    const list = (Array.isArray(ids) ? ids : []).map((v: unknown) => parseInt(String(v), 10)).filter(Number.isFinite);
    if (!list.length) return NextResponse.json({ error: 'Nessun movimento indicato' }, { status: 400 });
    const r = await query('DELETE FROM "Movements" WHERE mov_id = ANY($1::int[])', [list]);
    return NextResponse.json({ deleted: r.rowCount });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
