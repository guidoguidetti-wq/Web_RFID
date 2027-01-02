import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { dumpDatabase } from '@/lib/dbBackup';
import { requireAdmin, USER_HEADER } from '@/lib/adminGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Backup completo in SQL, inviato mentre viene letto. Il file contiene tutto il database, password comprese:
 * l'header con l'id utente non basta, serve la password dell'admin.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { password } = await req.json().catch(() => ({}));
  const ok = await query('SELECT 1 FROM users WHERE usr_id = $1 AND usr_pwd = $2', [
    parseInt(req.headers.get(USER_HEADER)!, 10),
    String(password ?? ''),
  ]);
  if (!ok.rowCount) return NextResponse.json({ error: 'Password non corretta.' }, { status: 403 });

  const client = await pool.connect();
  const dump = dumpDatabase(client);
  const encoder = new TextEncoder();
  let released = false;
  const release = (error?: unknown) => {
    if (released) return;
    released = true;
    client.release(!!error); // con un errore la connessione si chiude: la transazione è ancora aperta
  };

  try {
    const first = await dump.next(); // gli errori iniziali arrivano come risposta leggibile
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(encoder.encode(first.value as string));
      },
      async pull(c) {
        try {
          const r = await dump.next();
          if (r.done) {
            release();
            c.close();
          } else if (r.value) c.enqueue(encoder.encode(r.value));
          else return this.pull!(c);
        } catch (e) {
          console.error('[backup]', e);
          release(e);
          c.error(e);
        }
      },
      cancel() {
        release(true);
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'application/sql; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    console.error('[backup]', e);
    release(e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
