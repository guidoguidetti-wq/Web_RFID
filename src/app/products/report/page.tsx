'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Loader2, Printer, X } from 'lucide-react';

/** Massimo di righe nel report (oltre, si chiede di restringere i filtri). */
const MAX_ROWS = 2000;

interface Label {
  pr_fld: string;
  pr_lab: string;
  pr_des: string;
}

/** EAN-13 valido (13 cifre con check digit corretto). */
function isEan13(v: string) {
  if (!/^\d{13}$/.test(v)) return false;
  const d = v.split('').map(Number);
  const sum = d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

/** Barcode grafico (SVG): EAN-13 se il codice è un EAN valido, altrimenti Code 128. */
function Barcode({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, value, {
        format: isEan13(value) ? 'EAN13' : 'CODE128',
        height: 34,
        width: 1.4,
        fontSize: 11,
        margin: 2,
        displayValue: true,
      });
      setError(false);
    } catch {
      setError(true);
    }
  }, [value]);
  if (!value) return null;
  return error ? <span className="text-[10px] text-red-600">barcode non generabile</span> : <svg ref={ref} />;
}

export default function ProductsReportPage() {
  const [labels, setLabels] = useState<Label[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<[string, string][]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const f: [string, string][] = [];
    const params = new URLSearchParams({ page: '1', limit: String(MAX_ROWS) });
    sp.forEach((v, k) => {
      if (k.startsWith('filter_') && v) {
        f.push([k.slice(7), v]);
        params.append(k, v);
      }
    });
    setFilters(f);
    Promise.all([
      fetch(`/api/products?${params.toString()}`).then((r) => r.json()),
      fetch('/api/products/labels').then((r) => r.json()),
    ])
      .then(([p, l]) => {
        if (p.error) throw new Error(p.error);
        setRows(p.products ?? []);
        setTotal(p.pagination?.total ?? 0);
        setLabels(Array.isArray(l) ? l : []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Stesse colonne della griglia prodotti: ID + campi di Products_labels
  const columns = useMemo(
    () => [
      { key: 'product_id', label: 'ID Prodotto' },
      ...labels.filter((l) => l.pr_fld && l.pr_fld !== 'product_id').map((l) => ({ key: l.pr_fld, label: l.pr_lab || l.pr_des || l.pr_fld })),
    ],
    [labels]
  );
  const labelOf = (k: string) => columns.find((c) => c.key === k)?.label ?? k;

  return (
    <div className="min-h-screen bg-white p-6 text-gray-900 print:p-0">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } thead { display: table-header-group; } tr { break-inside: avoid; } }`}</style>

      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">Report Prodotti</h1>
          <p className="mt-1 text-xs text-gray-600">
            {new Date().toLocaleString('it-IT')} · {rows.length.toLocaleString('it-IT')} prodotti
            {total > rows.length ? ` (primi ${rows.length.toLocaleString('it-IT')} di ${total.toLocaleString('it-IT')})` : ''}
          </p>
          <p className="mt-0.5 text-xs text-gray-600">
            Filtri: {filters.length ? filters.map(([k, v]) => `${labelOf(k)} contiene "${v}"`).join(' · ') : 'nessuno (tutti i prodotti)'}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button
            onClick={() => window.print()}
            disabled={loading || !rows.length}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
          >
            <Printer className="size-4" /> Stampa / PDF
          </button>
          <button onClick={() => window.close()} className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-100">
            <X className="size-4" /> Chiudi
          </button>
        </div>
      </div>

      {total > rows.length && (
        <p className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 print:hidden">
          Il report è limitato a {MAX_ROWS.toLocaleString('it-IT')} prodotti: restringi i filtri per includerli tutti.
        </p>
      )}
      {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="size-4 animate-spin" /> Caricamento…
        </p>
      ) : (
        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b-2 border-gray-400">
              {columns.map((c) => (
                <th key={c.key} className="px-2 py-1.5 font-semibold whitespace-nowrap">{c.label}</th>
              ))}
              <th className="px-2 py-1.5 font-semibold">Barcode</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className="border-b border-gray-200 align-middle">
                {columns.map((c) => (
                  <td key={c.key} className={c.key === 'product_id' ? 'px-2 py-1 font-mono font-semibold whitespace-nowrap' : 'px-2 py-1'}>
                    {r[c.key] ?? ''}
                  </td>
                ))}
                <td className="px-2 py-1">
                  <Barcode value={String(r.product_id ?? '')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
