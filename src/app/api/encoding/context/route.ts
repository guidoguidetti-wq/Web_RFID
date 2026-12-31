import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getActiveWorkstationId } from '@/lib/activeWorkstation';

/** Dati dell'utente e della sua workstation di default per la pagina Encoding. */
export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get('userId');
  if (!userId) return NextResponse.json({ error: 'userId richiesto' }, { status: 400 });
  try {
    const u = await query(
      'SELECT usr_id, usr_name, usr_def_place, usr_def_zone, usr_def_work FROM users WHERE usr_id = $1',
      [userId]
    );
    if (!u.rows.length) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 });
    const user = u.rows[0];
    // workstation attiva: configurations.DefaultWorkstationId (riserva users.usr_def_work)
    user.usr_def_work = await getActiveWorkstationId(Number(userId));
    let workstation = null;
    if (user.usr_def_work != null) {
      const w = await query(
        `SELECT w_id, w_description, w_reader, w_connection, w_active, w_job_polling_interval
         FROM workstations WHERE w_id = $1`,
        [user.usr_def_work]
      );
      workstation = w.rows[0] ?? null;
    }
    // Encoding_Type dell'utente (configurations): 0 = Associazione, 1 = SGTIN-96 WRITE
    const cfg = await query(
      `SELECT config_value FROM configurations WHERE usr_id = $1 AND lower(config_key) = 'encoding_type' LIMIT 1`,
      [userId]
    );
    const encodingType = String(cfg.rows[0]?.config_value ?? '').trim() === '1' ? 1 : 0;
    return NextResponse.json({ user, workstation, encodingType });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
