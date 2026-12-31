import { NextRequest, NextResponse } from 'next/server';
import { USER_HEADER } from '@/lib/adminGuard';
import { USER_CONFIG_KEYS, getUserConfig, setUserConfig } from '@/lib/userConfig';

/** Parametri di configurations dell'utente collegato (header x-rfid-user), solo le chiavi di USER_CONFIG_KEYS. */
function userOf(req: NextRequest) {
  const id = parseInt(req.headers.get(USER_HEADER) || '', 10);
  return Number.isFinite(id) ? id : null;
}

/** GET ?key=… → { key, value } */
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') ?? '';
  if (!USER_CONFIG_KEYS[key]) return NextResponse.json({ error: 'Parametro non previsto' }, { status: 400 });
  try {
    return NextResponse.json({ key, value: await getUserConfig(userOf(req), key) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PUT { key, value } */
export async function PUT(req: NextRequest) {
  const uid = userOf(req);
  if (uid == null) return NextResponse.json({ error: 'Utente non identificato: effettua di nuovo il login.' }, { status: 401 });
  try {
    const { key, value } = await req.json();
    if (!USER_CONFIG_KEYS[key]) return NextResponse.json({ error: 'Parametro non previsto' }, { status: 400 });
    await setUserConfig(uid, key, String(value ?? ''));
    return NextResponse.json({ key, value: await getUserConfig(uid, key) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
