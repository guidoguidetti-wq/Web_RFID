import { query } from '@/lib/db';
import type { FtpParams, FtpSecurity } from '@/lib/ftpClient';

/** Parametri FTP degli Importers, salvati nella tabella globale app_settings (gruppo 'ftp'). */
export interface FtpSettings {
  host: string;
  port: string;
  user: string;
  password: string;
  security: FtpSecurity;
  insecureCert: boolean;
}

const KEYS = {
  host: 'ftp_host',
  port: 'ftp_port',
  user: 'ftp_user',
  password: 'ftp_password',
  security: 'ftp_security',
  insecureCert: 'ftp_insecure_cert',
} as const;

const SECURITY: FtpSecurity[] = ['auto', 'none', 'explicit', 'implicit'];

export async function getFtpSettings(): Promise<FtpSettings> {
  const r = await query(`SELECT setting_key, setting_value FROM app_settings WHERE setting_group = 'ftp'`);
  const v: Record<string, string> = {};
  for (const row of r.rows) v[row.setting_key] = row.setting_value ?? '';
  const security = v[KEYS.security] as FtpSecurity;
  return {
    host: v[KEYS.host] ?? '',
    port: v[KEYS.port] || '21',
    user: v[KEYS.user] ?? '',
    password: v[KEYS.password] ?? '',
    security: SECURITY.includes(security) ? security : 'auto',
    insecureCert: v[KEYS.insecureCert] === '1',
  };
}

/** Aggiorna solo i campi presenti in `s`. */
export async function saveFtpSettings(s: Partial<FtpSettings>, userId: number | null): Promise<void> {
  const entries: [string, string][] = [];
  if (s.host !== undefined) entries.push([KEYS.host, String(s.host).trim()]);
  if (s.port !== undefined) entries.push([KEYS.port, String(s.port).trim()]);
  if (s.user !== undefined) entries.push([KEYS.user, String(s.user)]);
  if (s.password !== undefined) entries.push([KEYS.password, String(s.password)]);
  if (s.security !== undefined) entries.push([KEYS.security, SECURITY.includes(s.security) ? s.security : 'auto']);
  if (s.insecureCert !== undefined) entries.push([KEYS.insecureCert, s.insecureCert ? '1' : '0']);
  for (const [key, value] of entries) {
    await query(
      `INSERT INTO app_settings (setting_key, setting_value, setting_group, updated_at, updated_by)
       VALUES ($1, $2, 'ftp', now(), $3)
       ON CONFLICT (setting_key) DO UPDATE
         SET setting_value = EXCLUDED.setting_value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [key, value, userId]
    );
  }
}

export const toFtpParams = (s: FtpSettings): FtpParams => ({ ...s });
