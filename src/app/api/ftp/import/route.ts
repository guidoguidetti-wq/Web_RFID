import { NextRequest, NextResponse } from 'next/server';
import { USER_HEADER } from '@/lib/adminGuard';
import * as ftp from 'basic-ftp';
import { Writable } from 'stream';
import { importFile, importKindOf } from '@/lib/importers';
import { connectFtp, findOrCreateDir } from '@/lib/ftpClient';
import { getFtpSettings } from '@/lib/ftpSettings';

// ─── FTP helpers ────────────────────────────────────────────────────────────

async function ftpDownload(client: ftp.Client, remotePath: string): Promise<string> {
  const chunks: Buffer[] = [];
  const writable = new Writable({
    write(chunk, _, cb) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
  });
  await client.downloadTo(writable, remotePath);
  return Buffer.concat(chunks)
    .toString('utf-8')
    .replace(/^\uFEFF/, ''); // strip BOM
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Sposta il file; se esiste già un file con lo stesso nome nella destinazione aggiunge data e ora. */
async function moveFile(client: ftp.Client, from: string, destDir: string, name: string): Promise<string> {
  try {
    await client.rename(from, `${destDir}/${name}`);
    return name;
  } catch {
    const dot = name.lastIndexOf('.');
    const alt = dot > 0 ? `${name.slice(0, dot)}_${stamp()}${name.slice(dot)}` : `${name}_${stamp()}`;
    await client.rename(from, `${destDir}/${alt}`);
    return alt;
  }
}

export async function POST(req: NextRequest) {
  try {
    const { prefix, logUser } = await req.json();

    // Parametri del server FTP dal DB (app_settings), non dal browser.
    const ftpCfg = await getFtpSettings();
    if (!ftpCfg.host) {
      return NextResponse.json({ error: 'Host FTP non configurato' }, { status: 400 });
    }

    const { client, mode } = await connectFtp(ftpCfg);

    try {
      // Cartella imports nella cartella iniziale dell'utente FTP (maiuscole/minuscole indifferenti),
      // con elapsed (importati) e failed (in errore), create se mancano.
      const home = await client.pwd();
      const importsDir = (await findOrCreateDir(client, home, 'imports'))!;
      const elapsedDir = (await findOrCreateDir(client, importsDir, 'elapsed'))!;
      const failedDir  = (await findOrCreateDir(client, importsDir, 'failed'))!;

      const list = await client.list(importsDir);
      const files = list.filter(f => f.type === ftp.FileType.File);

      const results: { file: string; rows: number; status: string; moved: string; errors?: string[] }[] = [];

      for (const file of files) {
        const kind = importKindOf(file.name);
        if (!kind) continue;

        // Filter by prefix if specified (stesso tipo di file)
        if (prefix && importKindOf(prefix) !== kind) continue;

        let imported = 0;
        let status = 'ok';
        let destDir = elapsedDir;
        let chkErrors: string[] = [];
        const src = `${importsDir}/${file.name}`;

        try {
          const content = await ftpDownload(client, src);
          const r = await importFile(kind, content, logUser ?? 'system', parseInt(req.headers.get(USER_HEADER) || '', 10));
          imported = r.rows;
          status = r.status;
          chkErrors = r.errors ?? [];
        } catch (fileErr: any) {
          status = `errore: ${fileErr.message}`;
          destDir = failedDir;
        }

        // Move file to elapsed or failed
        let moved = '';
        try {
          const finalName = await moveFile(client, src, destDir, file.name);
          moved = destDir.split('/').pop()! + (finalName !== file.name ? `/${finalName}` : '');
        } catch (mvErr: any) {
          moved = `spostamento fallito: ${mvErr.message}`;
        }

        results.push({ file: file.name, rows: imported, status, moved, errors: chkErrors.length ? chkErrors : undefined });
      }

      if (results.length === 0) {
        return NextResponse.json({ results: [], mode, message: `Nessun file da importare in ${importsDir} (${mode})` });
      }

      return NextResponse.json({ results, mode });
    } finally {
      client.close();
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Errore FTP' }, { status: 500 });
  }
}
