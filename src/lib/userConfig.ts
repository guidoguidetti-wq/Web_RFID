import { query } from '@/lib/db';

/**
 * Parametri di configurations (per utente) modificabili dall'utente stesso nelle pagine dell'app,
 * senza passare dalla gestione configurations riservata agli admin. Solo le chiavi elencate qui.
 */
export const USER_CONFIG_KEYS: Record<string, { group: string; description: string; default: string }> = {
  WO_Generate_Checklist: {
    group: 'Importers',
    description: "Import Work Orders: genera anche la checklist con codice = numero WO (1 = sì, 0 = no)",
    default: '1',
  },
};

/** Valore del parametro per l'utente (id); se manca, il default della chiave. */
export async function getUserConfig(userId: number | null, key: string): Promise<string> {
  const def = USER_CONFIG_KEYS[key]?.default ?? '';
  if (userId == null || !Number.isFinite(userId)) return def;
  const r = await query(
    'SELECT config_value FROM configurations WHERE usr_id = $1 AND lower(config_key) = lower($2) LIMIT 1',
    [userId, key]
  );
  const v = r.rows[0]?.config_value;
  return v == null || String(v).trim() === '' ? def : String(v).trim();
}

/** Come getUserConfig, con l'utente identificato dal nome (usr_name). */
export async function getUserConfigByName(userName: string | null | undefined, key: string): Promise<string> {
  if (!userName) return USER_CONFIG_KEYS[key]?.default ?? '';
  const u = await query('SELECT usr_id FROM users WHERE usr_name = $1 LIMIT 1', [userName]);
  return getUserConfig(u.rows[0]?.usr_id ?? null, key);
}

export async function setUserConfig(userId: number, key: string, value: string) {
  const meta = USER_CONFIG_KEYS[key];
  if (!meta) throw new Error(`Parametro ${key} non modificabile`);
  // la chiave può esistere con maiuscole diverse: si aggiorna quella
  const upd = await query(
    'UPDATE configurations SET config_value = $3, updated_at = now() WHERE usr_id = $1 AND lower(config_key) = lower($2)',
    [userId, key, value]
  );
  if (!upd.rowCount) {
    await query(
      `INSERT INTO configurations (usr_id, config_key, config_value, config_group, description, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [userId, key, value, meta.group, meta.description]
    );
  }
}
