import { pool, query } from '@/lib/db';
import type { PoolClient } from 'pg';
import { getUserConfig, getUserConfigByName } from '@/lib/userConfig';

/**
 * Import dei file CSV (separatore ;) usati dagli Importers: PRO_ (prodotti), EPC_ (items),
 * CHK_ (checklist), WO_ (work orders: testata + dettagli in un unico file piatto).
 * Usate dall'import da FTP (/api/ftp/import) e da file locale (/api/import/file).
 */

// ─── Import PRO_ → Products ──────────────────────────────────────────────────

const PROD_COLS = [
  'product_id',
  'fld01','fld02','fld03','fld04','fld05','fld06','fld07','fld08','fld09','fld10',
  'fldd01','fldd02','fldd03','fldd04','fldd05',
];

export async function importPRO(content: string): Promise<number> {
  // PRO_ files have no header row: map columns positionally via PROD_COLS
  const lines = content.split(/\r?\n/).filter(l => l.trim());
  const rows: Record<string, string>[] = lines.map(line => {
    const cells = line.split(';').map(v => v.trim());
    const obj: Record<string, string> = {};
    PROD_COLS.forEach((col, i) => { obj[col] = cells[i] ?? ''; });
    return obj;
  }).filter(r => Object.values(r).some(v => v !== ''));

  let count = 0;

  for (const row of rows) {
    if (!row.product_id) continue;
    // riga di intestazione del template
    if (row.product_id.replace(/^\uFEFF/, '').toLowerCase() === 'product_id') continue;

    const cols = PROD_COLS.filter(c => row[c] !== undefined && row[c] !== '');
    if (!cols.includes('product_id')) cols.unshift('product_id');

    const vals = cols.map(c => row[c] || null);
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
    const updateSet = cols
      .filter(c => c !== 'product_id')
      .map(c => `${c} = EXCLUDED.${c}`)
      .join(', ');

    await query(
      `INSERT INTO products (${cols.join(', ')})
       VALUES (${placeholders})
       ON CONFLICT (product_id) DO UPDATE SET ${updateSet}`,
      vals
    );
    count++;
  }
  return count;
}

// ─── Import EPC_ → Items ─────────────────────────────────────────────────────

export async function importEPC(content: string): Promise<number> {
  // EPC_ files have no header row: col[0]=item_id (EPC), col[1]=product_id
  const lines = content.split(/\r?\n/).filter(l => l.trim());
  let count = 0;

  for (const line of lines) {
    const cells = line.split(';').map(v => v.trim());
    const itemId    = cells[0];
    const productId = cells[1] || null;

    if (!itemId) continue;

    // Ensure product exists; if not, create a minimal record
    if (productId) {
      const exists = await query('SELECT 1 FROM products WHERE product_id = $1', [productId]);
      if (exists.rows.length === 0) {
        await query(
          'INSERT INTO products (product_id) VALUES ($1) ON CONFLICT (product_id) DO NOTHING',
          [productId]
        );
      }
    }

    // Insert item only if not already present
    await query(
      `INSERT INTO items (item_id, item_product_id, date_creation, date_lastseen)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (item_id) DO NOTHING`,
      [itemId, productId]
    );
    count++;
  }
  return count;
}

// ─── Import CHK_ → checklist / checklist_products / checklist_items ──────────

export async function importCHK(
  content: string,
  logUser: string
): Promise<{ count: number; errors: string[] }> {
  // Resolve logged user's default place
  const userRes = await query('SELECT usr_def_place FROM users WHERE usr_name = $1', [logUser]);
  const userPlace = userRes.rows[0]?.usr_def_place ?? null;

  const lines = content.split(/\r?\n/).filter(l => l.trim());
  let count = 0;
  const errors: string[] = [];
  const seenCodes = new Set<string>(); // tracks codes already cleaned this import run

  for (const line of lines) {
    const cells   = line.split(';').map(v => v.trim());
    const chkCode  = cells[0] || null;
    const chkNotes = cells[1] || null;
    const productId = cells[2] || null;
    const qty       = cells[3] || null;
    const epcId     = cells[4] || null; // empty → SKU-level; populated → item-level

    if (!chkCode) continue;

    // 1. Get or create checklist header
    let chkId: number;
    const existing = await query('SELECT chk_id FROM "checklist" WHERE chk_code = $1', [chkCode]);
    if (existing.rows.length > 0) {
      chkId = existing.rows[0].chk_id;
      // First encounter of this code in the current import: purge dependent rows
      if (!seenCodes.has(chkCode)) {
        await query('DELETE FROM checklist_products WHERE ckp_chl_id = $1', [chkId]);
        await query('DELETE FROM checklist_items    WHERE ckp_chl_id = $1', [chkId]);
      }
    } else {
      const ins = await query(
        `INSERT INTO "checklist" (chk_code, chk_place, chk_zone, chk_notes, chk_creationdate)
         VALUES ($1, $2, 'IMPORT', $3, NOW()) RETURNING chk_id`,
        [chkCode, userPlace, chkNotes]
      );
      chkId = ins.rows[0].chk_id;
    }
    seenCodes.add(chkCode);

    // 2. Verify product exists
    if (!productId) continue;
    const prodCheck = await query('SELECT 1 FROM products WHERE product_id = $1', [productId]);
    if (prodCheck.rows.length === 0) {
      errors.push(`Prodotto non trovato: ${productId}`);
      continue;
    }

    // 3a. SKU-level (col[4] empty)
    if (!epcId) {
      await query(
        `INSERT INTO checklist_products (ckp_chl_id, ckp_product_id, ckp_qta)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [chkId, productId, qty || null]
      );
    } else {
      // 3b. Item-level (col[4] populated)
      const itemCheck = await query('SELECT 1 FROM items WHERE item_id = $1', [epcId]);
      if (itemCheck.rows.length === 0) {
        await query(
          `INSERT INTO items (item_id, item_product_id, date_creation, date_lastseen, place_last, zone_last)
           VALUES ($1, $2, NOW(), NOW(), $3, 'IMPORT CHK')`,
          [epcId, productId, userPlace]
        );
      }
      await query(
        `INSERT INTO checklist_items (ckp_chl_id, ckp_epc_id, ckp_qta)
         VALUES ($1, $2, 1)
         ON CONFLICT DO NOTHING`,
        [chkId, epcId]
      );
    }
    count++;
  }
  return { count, errors };
}

// ─── Route handler ───────────────────────────────────────────────────────────


// ─── Import WO_ → work_orders (testata) + work_orders_raws (dettagli) ─────────

/** Colonne del file WO_ (posizionali; la riga di intestazione del template viene saltata). */
export const WO_COLS = [
  'wo_number', 'wo_title', 'wo_description', 'wo_status', 'wo_priority',
  'wo_assigned_to', 'wo_due_date', 'wo_notes', 'wo_template', 'wo_prefix',
  'wor_sku', 'wor_qta', 'wor_attr1', 'wor_attr2', 'wor_attr3',
] as const;
type WoCol = (typeof WO_COLS)[number];

export const WO_STATUSES = ['APERTO', 'IN CORSO', 'CHIUSO', 'ANNULLATO'];
export const WO_PRIORITIES = ['BASSA', 'NORMALE', 'ALTA', 'URGENTE'];

const HEADER_FIELDS: WoCol[] = [
  'wo_title', 'wo_description', 'wo_status', 'wo_priority',
  'wo_assigned_to', 'wo_due_date', 'wo_notes', 'wo_template', 'wo_prefix',
];

/** YYYY-MM-DD oppure DD/MM/YYYY (anche con - o .) → YYYY-MM-DD; null se vuota; undefined se non valida. */
function parseDate(v: string): string | null | undefined {
  if (!v) return null;
  let y: number, m: number, d: number;
  let r = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else {
    r = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (!r) return undefined;
    d = +r[1]; m = +r[2]; y = +r[3];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export interface WoImportResult {
  count: number;       // righe di dettaglio importate
  orders: number;      // work order creati o aggiornati
  created: number;
  checklists: number;  // checklist create o aggiornate (una per WO)
  errors: string[];
  warnings: string[];
}

/**
 * File piatto: una riga per dettaglio, con i dati di testata ripetuti; le righe con lo stesso wo_number
 * formano un work order. La testata viene creata o aggiornata (i campi vuoti non cancellano i valori presenti);
 * i dettagli si allineano al file: stessa chiave SKU + Attr1-3 → aggiorna la quantità (le stampate restano),
 * nuova chiave → riga nuova, righe del WO assenti dal file → eliminate se non ancora stampate (altrimenti restano,
 * con un avviso). Tutto il file in un'unica transazione: con un errore non viene importato nulla.
 *
 * Se il parametro WO_Generate_Checklist dell'utente (configurations, default 1) è attivo, ogni WO è anche una checklist: `checklist.chk_code` = wo_number (note = titolo; luogo = luogo di default
 * dell'utente che importa, zona 'IMPORT WO' alla creazione), `checklist_products` = SKU del WO con la somma
 * delle quantità (su tutti gli Attr). Le righe di prodotto esistenti mantengono i risultati del controllo
 * (qta_exp/unexp/missing), quelle di SKU non più nel WO vengono eliminate; `checklist_items` non è toccata.
 */
export async function importWO(content: string, logUser = '', withChecklist = true): Promise<WoImportResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);

  type Row = Record<WoCol, string> & { line: number };
  const groups = new Map<string, Row[]>();
  lines.forEach((text, i) => {
    if (!text.trim() || text.trim().startsWith('#')) return; // vuote e note/esempi del template
    const cells = text.split(';').map(v => v.trim());
    if (cells.every(c => c === '')) return;
    if (cells[0].toLowerCase() === 'wo_number') return; // intestazione del template
    const row = { line: i + 1 } as Row;
    WO_COLS.forEach((c, j) => { row[c] = cells[j] ?? ''; });
    if (!row.wo_number) { errors.push(`riga ${row.line}: wo_number mancante`); return; }
    const key = row.wo_number;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  });

  // Validazione completa prima di scrivere
  type Detail = { sku: string; qta: number; a1: string | null; a2: string | null; a3: string | null; line: number };
  const orders: { number: string; header: Record<string, string | null>; details: Detail[] }[] = [];
  for (const [number, rows] of Array.from(groups.entries())) {
    const header: Record<string, string | null> = {};
    for (const f of HEADER_FIELDS) {
      // primo valore non vuoto fra le righe del WO; valori diversi → avviso
      const norm = (v: string) => (f === 'wo_status' || f === 'wo_priority' ? v.toUpperCase() : v);
      const values = Array.from(new Set(rows.map((r: Row) => norm(r[f])).filter((v: string) => v !== '')));
      header[f] = values[0] ?? null;
      if (values.length > 1) warnings.push(`${number}: ${f} con valori diversi, usato "${values[0]}"`);
    }
    if (header.wo_status) {
      header.wo_status = header.wo_status.toUpperCase();
      if (!WO_STATUSES.includes(header.wo_status)) errors.push(`${number}: wo_status "${header.wo_status}" non valido (${WO_STATUSES.join(', ')})`);
    }
    if (header.wo_priority) {
      header.wo_priority = header.wo_priority.toUpperCase();
      if (!WO_PRIORITIES.includes(header.wo_priority)) errors.push(`${number}: wo_priority "${header.wo_priority}" non valida (${WO_PRIORITIES.join(', ')})`);
    }
    if (header.wo_due_date) {
      const d = parseDate(header.wo_due_date);
      if (d === undefined) errors.push(`${number}: wo_due_date "${header.wo_due_date}" non valida (AAAA-MM-GG o GG/MM/AAAA)`);
      else header.wo_due_date = d;
    }

    const details: Detail[] = [];
    const seen = new Map<string, Detail>();
    for (const r of rows) {
      if (!r.wor_sku) {
        if (r.wor_qta || r.wor_attr1 || r.wor_attr2 || r.wor_attr3) errors.push(`riga ${r.line}: wor_sku mancante`);
        continue; // riga di sola testata
      }
      const qta = r.wor_qta === '' ? 1 : Number(r.wor_qta);
      if (!Number.isInteger(qta) || qta < 0) { errors.push(`riga ${r.line}: wor_qta "${r.wor_qta}" non valida`); continue; }
      const d: Detail = { sku: r.wor_sku, qta, a1: r.wor_attr1 || null, a2: r.wor_attr2 || null, a3: r.wor_attr3 || null, line: r.line };
      const key = [d.sku, d.a1, d.a2, d.a3].join('\u0001');
      const prev = seen.get(key);
      if (prev) { prev.qta += d.qta; warnings.push(`riga ${r.line}: ${number} ${d.sku} ripetuto, quantità sommate`); continue; }
      seen.set(key, d);
      details.push(d);
    }
    orders.push({ number, header, details });
  }

  const result: WoImportResult = { count: 0, orders: 0, created: 0, checklists: 0, errors, warnings };
  if (errors.length) throw new Error(errors.slice(0, 5).join(' | ') + (errors.length > 5 ? ` (+${errors.length - 5} errori)` : ''));
  if (!orders.length) return result;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const allSkus = Array.from(new Set(orders.flatMap(o => o.details.map(d => d.sku))));
    const known = new Set(
      (await client.query('SELECT product_id FROM products WHERE product_id = ANY($1)', [allSkus])).rows.map((r: any) => r.product_id)
    );
    const missing = allSkus.filter(s => !known.has(s));
    if (missing.length) warnings.push(`SKU non presenti in Prodotti: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` (+${missing.length - 10})` : ''}`);
    const userPlace = logUser
      ? (await client.query('SELECT usr_def_place FROM users WHERE usr_name = $1', [logUser])).rows[0]?.usr_def_place ?? null
      : null;

    for (const o of orders) {
      const h = o.header;
      const ins = await client.query(
        `INSERT INTO work_orders
           (wo_number, wo_title, wo_description, wo_status, wo_priority,
            wo_assigned_to, wo_due_date, wo_notes, wo_template, wo_prefix)
         VALUES ($1::varchar, COALESCE($2::varchar, $1::varchar), $3::text, COALESCE($4::varchar, 'APERTO'), COALESCE($5::varchar, 'NORMALE'), $6::varchar, $7::date, $8::text, $9::varchar, $10::varchar)
         ON CONFLICT (wo_number) DO UPDATE SET
           wo_title       = COALESCE($2, work_orders.wo_title),
           wo_description = COALESCE($3, work_orders.wo_description),
           wo_status      = COALESCE($4, work_orders.wo_status),
           wo_priority    = COALESCE($5, work_orders.wo_priority),
           wo_assigned_to = COALESCE($6, work_orders.wo_assigned_to),
           wo_due_date    = COALESCE($7::date, work_orders.wo_due_date),
           wo_notes       = COALESCE($8, work_orders.wo_notes),
           wo_template    = COALESCE($9, work_orders.wo_template),
           wo_prefix      = COALESCE($10, work_orders.wo_prefix),
           wo_updated_at  = now()
         RETURNING wo_id, (xmax = 0) AS inserted`,
        [o.number, h.wo_title, h.wo_description, h.wo_status, h.wo_priority,
         h.wo_assigned_to, h.wo_due_date, h.wo_notes, h.wo_template, h.wo_prefix]
      );
      const woId = ins.rows[0].wo_id;
      if (ins.rows[0].inserted) result.created++;
      result.orders++;

      const existing = (await client.query(
        `SELECT wor_id, wor_sku, wor_printed, wor_attr1, wor_attr2, wor_attr3 FROM work_orders_raws WHERE wor_wo_id = $1`,
        [woId]
      )).rows;
      const keyOf = (sku: string, a1: string | null, a2: string | null, a3: string | null) => [sku, a1, a2, a3].join('\u0001');
      const byKey = new Map(existing.map((e: any) => [keyOf(e.wor_sku, e.wor_attr1, e.wor_attr2, e.wor_attr3), e]));
      const used = new Set<number>();

      for (const d of o.details) {
        const match: any = byKey.get(keyOf(d.sku, d.a1, d.a2, d.a3));
        if (match && !used.has(match.wor_id)) {
          used.add(match.wor_id);
          await client.query('UPDATE work_orders_raws SET wor_qta = $2 WHERE wor_id = $1', [match.wor_id, d.qta]);
          if (match.wor_printed > d.qta) warnings.push(`${o.number} ${d.sku}: quantità ${d.qta} inferiore alle stampate (${match.wor_printed})`);
        } else {
          await client.query(
            `INSERT INTO work_orders_raws (wor_wo_id, wor_sku, wor_qta, wor_printed, wor_attr1, wor_attr2, wor_attr3)
             VALUES ($1, $2, $3, 0, $4, $5, $6)`,
            [woId, d.sku, d.qta, d.a1, d.a2, d.a3]
          );
        }
        result.count++;
      }

      // righe del WO non presenti nel file (solo se il file ha dettagli per questo WO)
      if (o.details.length) {
        for (const e of existing as any[]) {
          if (used.has(e.wor_id)) continue;
          if (e.wor_printed > 0) warnings.push(`${o.number} ${e.wor_sku}: riga non presente nel file ma con ${e.wor_printed} stampate, mantenuta`);
          else await client.query('DELETE FROM work_orders_raws WHERE wor_id = $1', [e.wor_id]);
        }
      }

      if (withChecklist) {
        await syncWoChecklist(client, woId, o.number, h.wo_title, userPlace);
        result.checklists++;
      }
    }
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Checklist del work order (chk_code = wo_number): crea o aggiorna la testata e allinea checklist_products
 * alle righe del WO (somma delle quantità per SKU). Va chiamata dentro la transazione dell'import.
 */
async function syncWoChecklist(client: PoolClient, woId: number, woNumber: string, title: string | null, place: string | null) {
  const chk = await client.query(
    `INSERT INTO checklist (chk_code, chk_place, chk_zone, chk_notes, chk_creationdate)
     VALUES ($1::varchar, $2::varchar, 'IMPORT WO', COALESCE($3::text, $1::text), NOW())
     ON CONFLICT (chk_code) DO UPDATE SET chk_notes = COALESCE($3::text, checklist.chk_notes)
     RETURNING chk_id`,
    [woNumber, place, title]
  );
  const chkId = chk.rows[0].chk_id;
  const want = new Map<string, number>(
    (await client.query(
      `SELECT wor_sku, SUM(wor_qta)::int AS qta FROM work_orders_raws WHERE wor_wo_id = $1 GROUP BY wor_sku`, [woId]
    )).rows.map((r: any) => [r.wor_sku, r.qta])
  );
  const have = (await client.query(
    'SELECT ckp_id, ckp_product_id FROM checklist_products WHERE ckp_chl_id = $1 ORDER BY ckp_id', [chkId]
  )).rows;
  const done = new Set<string>();
  for (const r of have as any[]) {
    if (want.has(r.ckp_product_id) && !done.has(r.ckp_product_id)) {
      done.add(r.ckp_product_id);
      await client.query('UPDATE checklist_products SET ckp_qta = $2 WHERE ckp_id = $1', [r.ckp_id, want.get(r.ckp_product_id)]);
    } else {
      await client.query('DELETE FROM checklist_products WHERE ckp_id = $1', [r.ckp_id]); // SKU non più nel WO o doppione
    }
  }
  for (const [sku, qta] of Array.from(want.entries())) {
    if (!done.has(sku)) {
      await client.query('INSERT INTO checklist_products (ckp_chl_id, ckp_product_id, ckp_qta) VALUES ($1, $2, $3)', [chkId, sku, qta]);
    }
  }
}

// ─── Dispatch per prefisso del nome file ────────────────────────────────────

export type ImportKind = 'PRO' | 'EPC' | 'CHK' | 'WO';
export const IMPORT_PREFIXES: { kind: ImportKind; prefix: string }[] = [
  { kind: 'PRO', prefix: 'PRO' },
  { kind: 'EPC', prefix: 'EPC' },
  { kind: 'CHK', prefix: 'CHK' },
  { kind: 'WO', prefix: 'WO_' },
];

/** Tipo di import dal nome del file (prefisso, maiuscole/minuscole indifferenti). */
export function importKindOf(fileName: string): ImportKind | null {
  const n = fileName.toUpperCase();
  return IMPORT_PREFIXES.find(p => n.startsWith(p.prefix))?.kind ?? null;
}

export interface ImportResult { rows: number; status: string; errors?: string[] }

/** Importa il contenuto di un file; lancia un'eccezione se il file è da scartare (→ failed). */
/** userId: utente collegato (header x-rfid-user), per i parametri di configurations; senza, si usa logUser (nome). */
export async function importFile(kind: ImportKind, content: string, logUser: string, userId?: number | null): Promise<ImportResult> {
  if (kind === 'PRO') return { rows: await importPRO(content), status: 'ok' };
  if (kind === 'EPC') return { rows: await importEPC(content), status: 'ok' };
  if (kind === 'CHK') {
    const r = await importCHK(content, logUser);
    return { rows: r.count, status: r.errors.length ? `ok (${r.errors.length} errori)` : 'ok', errors: r.errors.length ? r.errors : undefined };
  }
  const flag = userId != null && Number.isFinite(userId)
    ? await getUserConfig(userId, 'WO_Generate_Checklist')
    : await getUserConfigByName(logUser, 'WO_Generate_Checklist');
  const withChecklist = flag !== '0';
  const r = await importWO(content, logUser, withChecklist);
  return {
    rows: r.count,
    status: `ok (${r.orders} WO, ${r.created} nuovi, ${withChecklist ? `${r.checklists} checklist` : 'checklist non generate'}${r.warnings.length ? `, ${r.warnings.length} avvisi` : ''})`,
    errors: r.warnings.length ? r.warnings : undefined,
  };
}
