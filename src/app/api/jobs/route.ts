import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

const MAX_ROWS = 5000;

/**
 * Contenuto della tabella jobs (comandi per RFID_Manager), più recenti per primi.
 * ?date=YYYY-MM-DD → solo i job con j_datestart in quel giorno; senza date → tutti (max MAX_ROWS).
 */
export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get('date');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'date non valida (YYYY-MM-DD)' }, { status: 400 });
  }
  try {
    const where = date ? 'WHERE j.j_datestart >= $1::date AND j.j_datestart < $1::date + 1' : '';
    const params = date ? [date] : [];
    const [rows, total] = await Promise.all([
      query(
        `SELECT j.j_id, j.j_user_id, j.j_workstation_id, j.j_command, j.j_param, j.j_datestart, j.j_done,
                j.j_datedone, j.j_response, j.j_responsetext, j.j_registred,
                w.w_description, u.usr_name
         FROM jobs j
         LEFT JOIN workstations w ON w.w_id = j.j_workstation_id
         LEFT JOIN users u ON u.usr_id::text = j.j_user_id
         ${where}
         ORDER BY j.j_id DESC
         LIMIT ${MAX_ROWS}`,
        params
      ),
      query(`SELECT count(*)::int AS n FROM jobs j ${where}`, params),
    ]);
    return NextResponse.json({ rows: rows.rows, total: total.rows[0].n, limit: MAX_ROWS });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
