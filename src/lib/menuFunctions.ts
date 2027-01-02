import { query } from '@/lib/db';
import { NAV_SECTIONS } from '@/components/shell/nav';

/**
 * Allinea le tabelle `functions` e `users_functions` alle voci di menù (`nav.ts`, campo `fn`).
 *
 * - ogni voce con `fn` che manca in `functions` viene inserita (fun_label = fn, fun_des = sezione · percorso,
 *   fun_group = sezione del menù);
 * - fun_des / fun_group vuoti vengono valorizzati con i dati di nav.ts (i valori già presenti non si toccano:
 *   fun_group modificato dall'utente sposta la voce in un'altra sezione del menù);
 * - ogni utente riceve in `users_functions` le funzioni che non ha ancora: abilitate per gli admin
 *   (usr_role = '0'), disabilitate per gli altri (si abilitano da Utenti → Gestione Funzioni).
 *
 * Le funzioni hanno una piattaforma (functions.fun_platform): 'desktop' = voci di nav.ts, 'mobile' = pulsanti
 * della Dashboard dell'app Android (MOBILE_FUNCTIONS). Il menù di questa applicazione usa solo le desktop.
 *
 * Non elimina funzioni né abilitazioni. Eseguita una volta per processo
 * (al login, in /api/auth/me e quando si leggono funzioni / funzioni utente).
 */
export type FunPlatform = 'desktop' | 'mobile';

/**
 * Funzioni dell'app Android (Android_RFID, DashboardActivity). Se l'app aggiunge un pulsante, aggiungerlo qui:
 * viene inserito in `functions` con fun_platform = 'mobile' e collegato agli utenti come le voci desktop.
 */
export const MOBILE_FUNCTIONS: { label: string; des: string }[] = [
  { label: 'Locate Tag', des: 'Android · LocateActivity' },
  { label: 'Tag Info', des: 'Android · TagInfoActivity' },
  { label: 'Inventario', des: 'Android · InventoryListActivity' },
  { label: 'Letture', des: 'Android · LettureActivity' },
  { label: 'Shipping', des: 'Android · ShippingActivity (letture con checklist e spostamento)' },
  { label: 'Encoding Scan', des: 'Android · EncodingScanActivity (associazione)' },
  { label: 'Encoding Write', des: 'Android · EncodingScanActivity (scrittura SGTIN-96)' },
  { label: 'Encoding BarCode/BarCode', des: 'Android · EncodingBarcodeActivity (barcode prodotto + datamatrix)' },
  { label: 'Settings', des: 'Android · SettingsActivity' },
];
export const MOBILE_GROUP = 'Android';

export function menuFunctionList() {
  const list: { label: string; des: string; group: string }[] = [];
  for (const s of NAV_SECTIONS) {
    for (const i of s.items) {
      if (i.fn && !list.some((f) => f.label.toLowerCase() === i.fn!.toLowerCase())) {
        list.push({ label: i.fn, des: `${s.label ?? 'Menù'} · ${i.href}`, group: s.label ?? '' });
      }
    }
  }
  return list;
}

async function syncPlatform(platform: FunPlatform, list: { label: string; des: string; group: string }[]) {
  const labels = list.map((f) => f.label);
  const des = list.map((f) => f.des);
  const groups = list.map((f) => f.group);
  const added = await query(
    `INSERT INTO functions (fun_label, fun_des, fun_group, fun_platform)
     SELECT m.label, m.des, NULLIF(m.grp, ''), $4::varchar
     FROM unnest($1::varchar[], $2::text[], $3::varchar[]) AS m(label, des, grp)
     WHERE NOT EXISTS (SELECT 1 FROM functions f WHERE f.fun_platform = $4::varchar AND lower(f.fun_label) = lower(m.label))
     RETURNING fun_id, fun_label, fun_platform`,
    [labels, des, groups, platform]
  );
  // Descrizione e sezione mancanti sulle funzioni già presenti
  await query(
    `UPDATE functions f
     SET fun_des = CASE WHEN f.fun_des IS NULL OR f.fun_des = '' THEN m.des ELSE f.fun_des END,
         fun_group = CASE WHEN f.fun_group IS NULL OR f.fun_group = '' THEN NULLIF(m.grp, '') ELSE f.fun_group END
     FROM unnest($1::varchar[], $2::text[], $3::varchar[]) AS m(label, des, grp)
     WHERE f.fun_platform = $4::varchar AND lower(f.fun_label) = lower(m.label)
       AND (f.fun_des IS NULL OR f.fun_des = '' OR f.fun_group IS NULL OR f.fun_group = '')`,
    [labels, des, groups, platform]
  );
  return added.rows;
}

export async function syncMenuFunctions() {
  const added = [
    ...(await syncPlatform('desktop', menuFunctionList())),
    ...(await syncPlatform('mobile', MOBILE_FUNCTIONS.map((f) => ({ ...f, group: MOBILE_GROUP })))),
  ];
  const linked = await query(
    `INSERT INTO users_functions (usr_f_usr_id, usr_f_fun_id, usr_f_prog, usr_f_label, usr_f_enabled)
     SELECT u.usr_id, f.fun_id, 0, f.fun_label, (u.usr_role = '0')
     FROM users u CROSS JOIN functions f
     WHERE NOT EXISTS (
       SELECT 1 FROM users_functions uf WHERE uf.usr_f_usr_id = u.usr_id AND uf.usr_f_fun_id = f.fun_id
     )
     RETURNING usr_f_usr_id, usr_f_fun_id, usr_f_enabled`
  );
  return { functionsAdded: added, userLinksAdded: linked.rows };
}

let done: Promise<unknown> | null = null;

/** Come syncMenuFunctions, una sola volta per processo; in caso di errore riprova alla chiamata successiva. */
export function ensureMenuFunctions() {
  if (!done) {
    done = syncMenuFunctions().catch((e) => {
      console.warn('syncMenuFunctions:', e);
      done = null;
    });
  }
  return done;
}

/**
 * Funzioni dell'utente per il menù: etichette abilitate, se è gestito (ha righe in users_functions)
 * e la sezione di ogni funzione (fun_group, chiave = etichetta minuscola).
 */
export async function getUserMenu(userId: number) {
  await ensureMenuFunctions();
  const fn = await query(
    `SELECT uf.usr_f_label, uf.usr_f_enabled, f.fun_label
     FROM users_functions uf JOIN functions f ON f.fun_id = uf.usr_f_fun_id
     WHERE uf.usr_f_usr_id = $1 AND f.fun_platform = 'desktop'`,
    [userId]
  );
  let groups: Record<string, string> = {};
  try {
    const g = await query(`SELECT fun_label, fun_group FROM functions WHERE fun_platform = 'desktop' AND fun_group IS NOT NULL AND fun_group <> ''`);
    groups = Object.fromEntries(g.rows.map((r: any) => [String(r.fun_label).toLowerCase(), String(r.fun_group)]));
  } catch {
    // colonna fun_group non disponibile: sezioni di nav.ts
  }
  return {
    functionsManaged: fn.rows.length > 0,
    functions: fn.rows.filter((r: any) => r.usr_f_enabled === true).map((r: any) => r.usr_f_label ?? r.fun_label),
    groups,
  };
}
