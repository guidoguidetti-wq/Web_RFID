import { query } from '@/lib/db';

/**
 * Workstation attiva dell'utente = configurations.DefaultWorkstationId (stessa chiave di RFID_Manager).
 * È l'id con cui l'app scrive i jobs e legge items_manager, quindi quello con cui dialoga con RFID_Manager.
 * Tenuta allineata a users.usr_def_work (usata come riserva se il record manca).
 */
export const WS_CONFIG_KEY = 'DefaultWorkstationId';
const WS_GROUP = 'Workstation';
const WS_DESC = 'Workstation attiva (workstations.w_id): jobs e items_manager per RFID_Manager';

type Q = (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount: number | null }>;
const q: Q = (t, p) => query(t, p) as any;

export async function getActiveWorkstationId(userId: number, run: Q = q): Promise<number | null> {
  const r = await run(
    `SELECT c.config_value, u.usr_def_work
     FROM users u
     LEFT JOIN configurations c ON c.usr_id = u.usr_id AND lower(c.config_key) = lower($2)
     WHERE u.usr_id = $1`,
    [userId, WS_CONFIG_KEY]
  );
  if (!r.rows.length) return null;
  const v = parseInt(String(r.rows[0].config_value ?? '').trim(), 10);
  if (Number.isFinite(v)) return v;
  return r.rows[0].usr_def_work ?? null;
}

/** Scrive configurations.DefaultWorkstationId e users.usr_def_work (null = nessuna). */
export async function setActiveWorkstationId(userId: number, wsId: number | null, run: Q = q) {
  const value = wsId == null ? '' : String(wsId);
  const upd = await run(
    'UPDATE configurations SET config_value = $3, updated_at = now() WHERE usr_id = $1 AND lower(config_key) = lower($2)',
    [userId, WS_CONFIG_KEY, value]
  );
  if (!upd.rowCount) {
    await run(
      `INSERT INTO configurations (usr_id, config_key, config_value, config_group, description, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [userId, WS_CONFIG_KEY, value, WS_GROUP, WS_DESC]
    );
  }
  await run('UPDATE users SET usr_def_work = $2 WHERE usr_id = $1', [userId, wsId]);
}
