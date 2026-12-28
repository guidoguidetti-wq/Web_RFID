import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest, requireAdmin, USER_HEADER } from '@/lib/adminGuard';
import { getFtpSettings, saveFtpSettings } from '@/lib/ftpSettings';

/** Parametri FTP degli Importers: tutti li leggono (password solo agli admin), solo gli admin li modificano. */
export async function GET(req: NextRequest) {
  try {
    const admin = await isAdminRequest(req);
    const s = await getFtpSettings();
    const { password, ...rest } = s;
    return NextResponse.json({
      ...rest,
      hasPassword: password !== '',
      ...(admin ? { password } : {}),
      admin,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const userId = parseInt(req.headers.get(USER_HEADER) || '', 10);
    await saveFtpSettings(
      {
        host: body.host,
        port: body.port,
        user: body.user,
        password: body.password,
        security: body.security,
        insecureCert: body.insecureCert,
      },
      Number.isFinite(userId) ? userId : null
    );
    const { password, ...rest } = await getFtpSettings();
    return NextResponse.json({ ...rest, password, hasPassword: password !== '', admin: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
