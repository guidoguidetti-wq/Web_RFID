import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

const COMMANDS = ['CONNECT', 'READ START', 'READ STOP', 'DISCONNECT', 'WRITE'];

/** Accoda un comando per RFID_Manager nella tabella jobs. */
export async function POST(req: NextRequest) {
  try {
    const { wsId, userId, command, param } = await req.json();
    if (!wsId || !COMMANDS.includes(command)) {
      return NextResponse.json({ error: 'wsId e command validi richiesti' }, { status: 400 });
    }
    // WRITE (SGTIN-96): j_param = codice prodotto da codificare nel tag
    const p = param != null && String(param).trim() !== '' ? String(param).trim() : null;
    if (command === 'WRITE' && !p) {
      return NextResponse.json({ error: 'WRITE richiede il codice prodotto (param)' }, { status: 400 });
    }
    const r = await query(
      `INSERT INTO jobs (j_workstation_id, j_user_id, j_command, j_datestart, j_done, j_registred, j_param)
       VALUES ($1, $2, $3, LOCALTIMESTAMP, false, false, $4) RETURNING j_id`,
      [wsId, userId != null ? String(userId) : null, command, p]
    );
    return NextResponse.json({ j_id: r.rows[0].j_id });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** Stato di un job: j_done, j_response (0 = in corso, 1 = ok, 2 = errore). */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id richiesto' }, { status: 400 });
  try {
    const r = await query('SELECT j_id, j_command, j_param, j_done, j_response, j_responsetext, j_datedone FROM jobs WHERE j_id = $1', [id]);
    if (!r.rows.length) return NextResponse.json({ error: 'Job non trovato' }, { status: 404 });
    return NextResponse.json(r.rows[0]);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
