import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';

export async function GET(req: NextRequest) {
  try {
    const place = new URL(req.url).searchParams.get('place');
    const result = place
      ? await query('SELECT * FROM "Zones" WHERE zone_def_place = $1 ORDER BY zone_id ASC', [place])
      : await query('SELECT * FROM "Zones" ORDER BY zone_id ASC');
    return NextResponse.json(result.rows);
  } catch (error) {
    return NextResponse.json({ error: 'Errore nel recupero zones' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { zone_id, zone_name, zone_type, zone_def_place } = await req.json();
    const result = await query(
      'INSERT INTO "Zones" (zone_id, zone_name, zone_type, zone_def_place) VALUES ($1, $2, $3, $4) RETURNING *',
      [zone_id, zone_name, zone_type, zone_def_place || null]
    );
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella creazione zone' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { zone_id, zone_name, zone_type, zone_def_place } = await req.json();
    const result = await query(
      'UPDATE "Zones" SET zone_name = $1, zone_type = $2, zone_def_place = $3 WHERE zone_id = $4 RETURNING *',
      [zone_name, zone_type, zone_def_place || null, zone_id]
    );
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return NextResponse.json({ error: 'Errore nell\'aggiornamento zone' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    await query('DELETE FROM "Zones" WHERE zone_id = $1', [id]);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella cancellazione zone' }, { status: 500 });
  }
}
