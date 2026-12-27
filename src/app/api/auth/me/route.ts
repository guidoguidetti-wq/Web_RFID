import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAdminRole } from '@/lib/adminGuard';
import { getUserMenu } from '@/lib/menuFunctions';

/**
 * Dati correnti dell'utente per il client: ruolo e funzioni del menù (abilitate, gestite, sezioni).
 * Il menù si aggiorna così senza dover rifare il login quando cambiano funzioni o abilitazioni.
 */
export async function GET(req: NextRequest) {
  const id = parseInt(req.nextUrl.searchParams.get('id') || '', 10);
  if (!Number.isFinite(id)) return NextResponse.json({ error: 'id richiesto' }, { status: 400 });
  try {
    const r = await query('SELECT usr_role FROM users WHERE usr_id = $1', [id]);
    if (!r.rows.length) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 });
    const role = r.rows[0].usr_role;
    let menu = {};
    try {
      menu = await getUserMenu(id);
    } catch (e) {
      console.warn('getUserMenu:', e);
    }
    return NextResponse.json({ role, admin: isAdminRole(role), ...menu });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
