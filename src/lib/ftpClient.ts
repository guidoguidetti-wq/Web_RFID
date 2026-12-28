import * as ftp from 'basic-ftp';

/** auto = prova senza cifratura e passa a FTPS se il server lo richiede. */
export type FtpSecurity = 'auto' | 'none' | 'explicit' | 'implicit';

export interface FtpParams {
  host: string;
  port?: string | number;
  user?: string;
  password?: string;
  security?: FtpSecurity;
  /** accetta certificati self-signed o con nome host diverso */
  insecureCert?: boolean;
}

const TLS_REQUIRED = /SSL|TLS|AUTH|534|encrypt/i;
const CERT_ERROR = /certificate|self[- ]signed|altnames|UNABLE_TO_VERIFY|CERT_/i;

async function tryAccess(p: FtpParams, secure: boolean | 'implicit'): Promise<ftp.Client> {
  const client = new ftp.Client(30_000);
  client.ftp.verbose = false;
  const defPort = secure === 'implicit' ? 990 : 21;
  try {
    await client.access({
      host: p.host,
      port: Number(p.port) || defPort,
      user: p.user,
      password: p.password,
      secure,
      secureOptions: p.insecureCert ? { rejectUnauthorized: false } : undefined,
    });
    return client;
  } catch (err) {
    client.close();
    throw err;
  }
}

/** Apre la connessione FTP/FTPS. Restituisce il client e la modalità usata. */
export async function connectFtp(p: FtpParams): Promise<{ client: ftp.Client; mode: string }> {
  const security = p.security || 'auto';
  try {
    if (security === 'none') return { client: await tryAccess(p, false), mode: 'FTP' };
    if (security === 'explicit') return { client: await tryAccess(p, true), mode: 'FTPS' };
    if (security === 'implicit') return { client: await tryAccess(p, 'implicit'), mode: 'FTPS implicito' };
    try {
      return { client: await tryAccess(p, false), mode: 'FTP' };
    } catch (err: any) {
      if (!TLS_REQUIRED.test(String(err?.message))) throw err;
      return { client: await tryAccess(p, true), mode: 'FTPS' };
    }
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (CERT_ERROR.test(msg) && !p.insecureCert) {
      throw new Error(`${msg} — certificato del server non verificabile: attiva "Accetta certificato non verificato" se il server è affidabile`);
    }
    throw err;
  }
}

/** Cerca una cartella in `parent` ignorando maiuscole/minuscole; se manca la crea con `name`. */
export async function findOrCreateDir(client: ftp.Client, parent: string, name: string, create = true): Promise<string | null> {
  const list = await client.list(parent);
  const hit = list.find(f => f.isDirectory && f.name.toLowerCase() === name.toLowerCase());
  const base = parent.endsWith('/') ? parent : parent + '/';
  if (hit) return base + hit.name;
  if (!create) return null;
  const path = base + name;
  await client.ensureDir(path);
  await client.cd(parent);
  return path;
}
