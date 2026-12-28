import { NextRequest, NextResponse } from 'next/server';
import * as ftp from 'basic-ftp';
import { connectFtp } from '@/lib/ftpClient';

export async function POST(req: NextRequest) {
  const { host, port, user, password, security, insecureCert, prefix, path } = await req.json();

  if (!host || !user) {
    return NextResponse.json({ error: 'Parametri FTP mancanti' }, { status: 400 });
  }

  let client: ftp.Client;
  try {
    ({ client } = await connectFtp({ host, port, user, password, security, insecureCert }));
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Connessione FTP fallita' }, { status: 500 });
  }

  try {
    const remotePath = path || '/root/imports';
    const list = await client.list(remotePath);

    const matched = list
      .filter(item => item.type === ftp.FileType.File && item.name.startsWith(prefix || ''))
      .map(item => item.name);

    return NextResponse.json({ files: matched });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Errore FTP' }, { status: 500 });
  } finally {
    client.close();
  }
}
