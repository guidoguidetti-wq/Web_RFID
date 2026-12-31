import { setActiveWorkstationId } from '@/lib/activeWorkstation';
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAdminRequest, requireAdmin } from '@/lib/adminGuard';

async function syncUserFunctions(usrId: number) {
  try {
    await query(
      `INSERT INTO users_functions (usr_f_usr_id, usr_f_fun_id, usr_f_prog, usr_f_label, usr_f_enabled)
       SELECT $1, fun_id, 0, fun_label, false
       FROM functions
       WHERE fun_id NOT IN (
         SELECT usr_f_fun_id FROM users_functions WHERE usr_f_usr_id = $1
       )`,
      [usrId]
    );
  } catch (error) {
    console.warn('syncUserFunctions skipped:', error);
  }
}

const toWork = (v: unknown) => {
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? n : null;
};

/** La password è visibile solo agli admin: per gli altri usr_pwd è null. */
const hidePwd = (row: any, admin: boolean) => (admin || !row ? row : { ...row, usr_pwd: null });

export async function GET(req: NextRequest) {
  try {
    const admin = await isAdminRequest(req);
    const result = await query('SELECT * FROM users ORDER BY usr_id ASC');
    return NextResponse.json(result.rows.map((r: any) => hidePwd(r, admin)));
  } catch (error) {
    return NextResponse.json({ error: 'Errore nel recupero utenti' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { usr_name, usr_pwd, usr_def_place, usr_role, usr_def_zone, usr_def_work } = await req.json();
    const result = await query(
      'INSERT INTO users (usr_name, usr_pwd, usr_def_place, usr_role, usr_def_zone, usr_def_work) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [usr_name, usr_pwd, usr_def_place, usr_role, usr_def_zone || null, toWork(usr_def_work)]
    );
    const newUser = result.rows[0];
    await setActiveWorkstationId(newUser.usr_id, newUser.usr_def_work ?? null); // configurations.DefaultWorkstationId
    await syncUserFunctions(newUser.usr_id);
    return NextResponse.json(hidePwd(newUser, await isAdminRequest(req)));
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella creazione utente' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { usr_id, usr_name, usr_pwd, usr_def_place, usr_role, usr_def_zone, usr_def_work } = await req.json();
    const result = await query(
      // password vuota = invariata (chi non è admin non la riceve e la rimanda vuota)
      'UPDATE users SET usr_name = $1, usr_pwd = COALESCE(NULLIF($2, \'\'), usr_pwd), usr_def_place = $3, usr_role = $4, usr_def_zone = $5, usr_def_work = $6 WHERE usr_id = $7 RETURNING *',
      [usr_name, usr_pwd, usr_def_place, usr_role, usr_def_zone || null, toWork(usr_def_work), usr_id]
    );
    if (result.rows[0]) await setActiveWorkstationId(result.rows[0].usr_id, result.rows[0].usr_def_work ?? null);
    await syncUserFunctions(usr_id);
    return NextResponse.json(hidePwd(result.rows[0], await isAdminRequest(req)));
  } catch (error) {
    return NextResponse.json({ error: "Errore nell'aggiornamento utente" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    await query('DELETE FROM users_functions WHERE usr_f_usr_id = $1', [id]);
    await query('DELETE FROM users WHERE usr_id = $1', [id]);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella cancellazione utente' }, { status: 500 });
  }
}
