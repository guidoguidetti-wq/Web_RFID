import { query } from '@/lib/db';
import { NAV_SECTIONS } from '@/components/shell/nav';

/**
 * Allinea le tabelle `functions` e `users_functions` alle voci di menù (`nav.ts`, campo `fn`).
 *
 * - ogni voce con `fn` che manca in `functions` viene inserita (fun_label = fn, fun_des = sezione · percorso);
 * - ogni utente riceve in `users_functions` le funzioni che non ha ancora: abilitate per gli admin
 *   (usr_role = '0'), disabilitate per gli altri (si abilitano da Utenti → Gestione Funzioni).
 *
 * Non elimina né modifica funzioni o abilitazioni esistenti. Eseguita una volta per processo
 * (al login e quando si leggono funzioni / funzioni utente): basta aggiungere `fn` alla voce di menù.
 */
export function menuFunctionList() {
  const list: { label: string; des: string }[] = [];
  for (const s of NAV_SECTIONS) {
    for (const i of s.items) {
      if (i.fn && !list.some((f) => f.label.toLowerCase() === i.fn!.toLowerCase())) {
        list.push({ label: i.fn, des: `${s.label ?? 'Menù'} · ${i.href}` });
      }
    }
  }
  return list;
}

export async function syncMenuFunctions() {
  const list = menuFunctionList();
  const labels = list.map((f) => f.label);
  const des = list.map((f) => f.des);
  const added = await query(
    `INSERT INTO functions (fun_label, fun_des)
     SELECT m.label, m.des
     FROM unnest($1::varchar[], $2::text[]) AS m(label, des)
     WHERE NOT EXISTS (SELECT 1 FROM functions f WHERE lower(f.fun_label) = lower(m.label))
     RETURNING fun_id, fun_label`,
    [labels, des]
  );
  // Descrizione mancante sulle funzioni già presenti
  await query(
    `UPDATE functions f SET fun_des = m.des
     FROM unnest($1::varchar[], $2::text[]) AS m(label, des)
     WHERE lower(f.fun_label) = lower(m.label) AND (f.fun_des IS NULL OR f.fun_des = '')`,
    [labels, des]
  );
  const linked = await query(
    `INSERT INTO users_functions (usr_f_usr_id, usr_f_fun_id, usr_f_prog, usr_f_label, usr_f_enabled)
     SELECT u.usr_id, f.fun_id, 0, f.fun_label, (u.usr_role = '0')
     FROM users u CROSS JOIN functions f
     WHERE NOT EXISTS (
       SELECT 1 FROM users_functions uf WHERE uf.usr_f_usr_id = u.usr_id AND uf.usr_f_fun_id = f.fun_id
     )
     RETURNING usr_f_usr_id, usr_f_fun_id, usr_f_enabled`
  );
  return { functionsAdded: added.rows, userLinksAdded: linked.rows };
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
