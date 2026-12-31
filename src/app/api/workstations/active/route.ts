import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { USER_HEADER } from '@/lib/adminGuard';
import { getActiveWorkstationId, setActiveWorkstationId } from '@/lib/activeWorkstation';

/**
 * Workstation attiva dell'utente collegato (header x-rfid-user), con place e zone di default.
 * GET → { place, zone, workstation, list }   PUT { wsId } → cambia la workstation attiva.
 */
function userOf(req: NextRequest) {
  const id = parseInt(req.headers.get(USER_HEADER) || '', 10);
  return Number.isFinite(id) ? id : null;
}

async function state(uid: number) {
  const u = await query('SELECT usr_def_place, usr_def_zone FROM users WHERE usr_id = $1', [uid]);
  if (!u.rows.length) return null;
  const wsId = await getActiveWorkstationId(uid);
  const list = await query(
    `SELECT w_id, w_description, w_reader, w_connection, w_active, w_job_polling_interval
     FROM workstations ORDER BY w_id`
  );
  return {
    place: u.rows[0].usr_def_place,
    zone: u.rows[0].usr_def_zone,
    workstation: list.rows.find((w: any) => w.w_id === wsId) ?? null,
    workstationId: wsId,
    list: list.rows,
  };
}

export async function GET(req: NextRequest) {
  const uid = userOf(req);
  if (uid == null) return NextResponse.json({ error: 'Utente non identificato' }, { status: 401 });
  try {
    const s = await state(uid);
    if (!s) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 });
    return NextResponse.json(s);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const uid = userOf(req);
  if (uid == null) return NextResponse.json({ error: 'Utente non identificato' }, { status: 401 });
  try {
    const { wsId } = await req.json();
    const id = parseInt(String(wsId), 10);
    if (!Number.isFinite(id)) return NextResponse.json({ error: 'wsId richiesto' }, { status: 400 });
    const w = await query('SELECT w_active FROM workstations WHERE w_id = $1', [id]);
    if (!w.rows.length) return NextResponse.json({ error: 'Workstation non trovata' }, { status: 404 });
    if (w.rows[0].w_active === false) return NextResponse.json({ error: 'Workstation non attiva' }, { status: 400 });
    await setActiveWorkstationId(uid, id);
    return NextResponse.json(await state(uid));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
