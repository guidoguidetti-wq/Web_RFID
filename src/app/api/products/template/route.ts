import { query } from '@/lib/db';

// Colonne del file PRO_ (l'import è posizionale: l'ordine deve restare questo)
const PROD_COLS = [
  'product_id',
  'fld01', 'fld02', 'fld03', 'fld04', 'fld05', 'fld06', 'fld07', 'fld08', 'fld09', 'fld10',
  'fldd01', 'fldd02', 'fldd03', 'fldd04', 'fldd05',
];

const clean = (s: string) => s.replace(/[;\r\n]+/g, ' ').trim();

export async function GET() {
  const labels: Record<string, string> = {};
  try {
    const res = await query('SELECT field_name, label_text FROM "Products_labels"');
    for (const r of res.rows) {
      const text = clean(String(r.label_text ?? ''));
      if (text) labels[String(r.field_name).toLowerCase()] = text;
    }
  } catch {
    // senza labels si usano i nomi dei campi
  }

  const header = PROD_COLS.map((c) => labels[c] ?? c).join(';');
  const legend = PROD_COLS.filter((c) => labels[c]).map((c) => `${labels[c]} = ${c}`);

  const lines = [
    header,
    '',
    'Note per la Compilazione (Eliminare dal file di Import)',
    '',
    'product_id = codice univoco SKU (es: barcode EAN)',
    'Le colonne seguono l\'ordine dei campi fld01->fld10 e fldd01->fldd05 (definizioni in Products_labels):',
    ...legend,
    'Le colonne senza descrizione riportano il nome del campo.',
    '',
    'nome del file: prefisso PRO_ seguito da timestamp.csv',
    '',
  ];

  return new Response('\uFEFF' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="PRO_.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
