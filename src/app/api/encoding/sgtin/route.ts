import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { encodeSgtin96, normalizeGtin14 } from '@/lib/sgtin';

const ATTEMPTS = 10;

/**
 * EPC SGTIN-96 per la scrittura con il manager locale.
 * Body { productId, userId, reserve }: senza reserve controlla solo che il prodotto sia codificabile;
 * con reserve prende il prossimo seriale → { epc, gtin, serial }.
 * Company prefix (configurations.SGTIN_AZIENDA) e progressivi (sgtin_serials) sono gli stessi di RFID_MANAGER,
 * quindi i due programmi non assegnano mai lo stesso seriale. Un seriale non usato lascia un buco nella numerazione.
 */
export async function POST(req: NextRequest) {
  try {
    const { productId, userId, reserve } = await req.json();
    if (!productId || !userId) return NextResponse.json({ error: 'productId e userId richiesti' }, { status: 400 });
    const p = await query('SELECT 1 FROM products WHERE product_id = $1', [productId]);
    if (!p.rows.length) return NextResponse.json({ error: `Prodotto ${productId} non trovato` }, { status: 404 });

    // Valore dell'utente o, se manca, quello di un altro utente (come RFID_MANAGER)
    const c = await query(
      `SELECT config_value FROM configurations WHERE config_key = 'SGTIN_AZIENDA'
       ORDER BY (usr_id = $1) DESC, usr_id LIMIT 1`,
      [userId]
    );
    const prefix = String(c.rows[0]?.config_value ?? '').trim();
    let gtin: string;
    try {
      if (!prefix) throw new Error('Company prefix non configurato (SGTIN_AZIENDA)');
      gtin = normalizeGtin14(String(productId));
      encodeSgtin96(prefix, gtin, 0);
    } catch (e: any) {
      return NextResponse.json({ error: e.message }, { status: 422 });
    }
    if (!reserve) return NextResponse.json({ gtin });

    for (let i = 0; i < ATTEMPTS; i++) {
      const s = await query(
        `INSERT INTO sgtin_serials (ss_gtin, ss_last_serial) VALUES ($1, 1)
         ON CONFLICT (ss_gtin) DO UPDATE SET ss_last_serial = sgtin_serials.ss_last_serial + 1, ss_updated_at = now()
         RETURNING ss_last_serial`,
        [gtin]
      );
      const serial = Number(s.rows[0].ss_last_serial);
      const epc = encodeSgtin96(prefix, gtin, serial);
      const used = await query('SELECT 1 FROM items WHERE item_id = $1', [epc]);
      if (!used.rows.length) return NextResponse.json({ epc, gtin, serial });
    }
    return NextResponse.json({ error: `Nessun seriale libero: ${ATTEMPTS} EPC già presenti in Items` }, { status: 409 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
