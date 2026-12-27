import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

/** Header con l'id dell'utente collegato, aggiunto dal client a ogni chiamata /api (vedi clientAuth). */
export const USER_HEADER = 'x-rfid-user';

/** usr_role: 0 = Admin, 1 = KeyUser, 2 = User */
export const isAdminRole = (role: unknown) => String(role ?? '').trim() === '0';

/** true se la richiesta proviene da un utente admin (header x-rfid-user). */
export async function isAdminRequest(req: NextRequest): Promise<boolean> {
  const id = parseInt(req.headers.get(USER_HEADER) || '', 10);
  if (!Number.isFinite(id)) return false;
  try {
    const r = await query('SELECT usr_role FROM users WHERE usr_id = $1', [id]);
    return r.rows.length > 0 && isAdminRole(r.rows[0].usr_role);
  } catch {
    return false;
  }
}

/**
 * Le funzioni di cancellazione sono riservate agli utenti admin.
 * Ritorna una risposta 401/403 da restituire subito, oppure null se l'utente è admin.
 */
export async function requireAdmin(req: NextRequest): Promise<NextResponse | null> {
  const id = parseInt(req.headers.get(USER_HEADER) || '', 10);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: 'Utente non identificato: effettua di nuovo il login.' }, { status: 401 });
  }
  try {
    const r = await query('SELECT usr_role FROM users WHERE usr_id = $1', [id]);
    if (!r.rows.length || !isAdminRole(r.rows[0].usr_role)) {
      return NextResponse.json({ error: 'Operazione riservata agli utenti admin.' }, { status: 403 });
    }
    return null;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
