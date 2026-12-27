import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAdminRole } from '@/lib/adminGuard';

/** Ruolo dell'utente (per sessioni salvate prima che il login lo restituisse). */
export async function GET(req: NextRequest) {
  const id = parseInt(req.nextUrl.searchParams.get('id') || '', 10);
  if (!Number.isFinite(id)) return NextResponse.json({ error: 'id richiesto' }, { status: 400 });
  try {
    const r = await query('SELECT usr_role FROM users WHERE usr_id = $1', [id]);
    if (!r.rows.length) return NextResponse.json({ error: 'Utente non trovato' }, { status: 404 });
    const role = r.rows[0].usr_role;
    return NextResponse.json({ role, admin: isAdminRole(role) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
