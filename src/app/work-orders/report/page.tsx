'use client';

import { useEffect, useState } from 'react';
import { Loader2, Printer, X } from 'lucide-react';
import Barcode from '@/components/Barcode';

/** Report stampabile di un work order: testata + righe come nella pagina di dettaglio, con barcode Code 128 dello SKU. */

interface WorkOrder {
  wo_id: number;
  wo_number: string;
  wo_title: string;
  wo_description: string | null;
  wo_status: string;
  wo_priority: string;
  wo_assigned_to: string | null;
  wo_due_date: string | null;
  wo_notes: string | null;
  wo_template: string | null;
  wo_prefix: string | null;
}

interface Raw {
  wor_id: number;
  wor_sku: string;
  wor_qta: number;
  wor_printed: number;
  wor_attr1: string | null;
  wor_attr2: string | null;
  wor_attr3: string | null;
  sku_description: string | null;
  sku_info: string | null;
}

export default function WorkOrderReportPage() {
  const [wo, setWo] = useState<WorkOrder | null>(null);
  const [raws, setRaws] = useState<Raw[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('id'));
    if (!id) {
      setError('Work order non indicato.');
      setLoading(false);
      return;
    }
    Promise.all([
      fetch('/api/work-orders?page=1&limit=9999').then((r) => r.json()),
      fetch(`/api/work-orders/raws?wo_id=${id}`).then((r) => r.json()),
    ])
      .then(([list, rows]) => {
        const found = list.workOrders?.find((w: WorkOrder) => w.wo_id === id);
        if (!found) throw new Error('Work order non trovato.');
        if (!Array.isArray(rows)) throw new Error(rows?.error || 'Errore nel caricamento delle righe.');
        setWo(found);
        setRaws(rows);
        document.title = `Report WO ${found.wo_number}`;
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const totalQta = raws.reduce((s, r) => s + r.wor_qta, 0);
  const totalPrinted = raws.reduce((s, r) => s + r.wor_printed, 0);

  const info: [string, string | null][] = wo
    ? [
        ['Stato', wo.wo_status],
        ['Priorità', wo.wo_priority],
        ['Assegnato a', wo.wo_assigned_to],
        ['Scadenza', wo.wo_due_date ? new Date(wo.wo_due_date).toLocaleDateString('it-IT') : null],
        ['Template', wo.wo_template && wo.wo_template !== 'false' ? wo.wo_template : null],
        ['Prefisso EPC', wo.wo_prefix],
      ]
    : [];

  return (
    <div className="min-h-screen bg-white p-6 text-gray-900 print:p-0">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } thead { display: table-header-group; } tr { break-inside: avoid; } }`}</style>

      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
          <h1 className="text-xl font-bold">
            Work Order {wo?.wo_number ?? ''}
            {wo?.wo_title && <span className="font-normal text-gray-600"> — {wo.wo_title}</span>}
          </h1>
          <p className="mt-1 text-xs text-gray-600">
            {new Date().toLocaleString('it-IT')} · {raws.length} righe · Tot. qtà {totalQta} · Stampate {totalPrinted} · Rimanenti {totalQta - totalPrinted}
          </p>
          </div>
          {wo && <Barcode value={wo.wo_number} format="CODE128" height={36} />}
        </div>
        <div className="flex gap-2 print:hidden">
          <button
            onClick={() => window.print()}
            disabled={loading || !wo}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
          >
            <Printer className="size-4" /> Stampa / PDF
          </button>
          <button onClick={() => window.close()} className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-100">
            <X className="size-4" /> Chiudi
          </button>
        </div>
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="size-4 animate-spin" /> Caricamento…
        </p>
      ) : wo && (
        <>
          <div className="mb-4 flex flex-wrap gap-x-8 gap-y-1 border-y border-gray-300 py-2 text-xs">
            {info.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}>
                <span className="text-gray-500">{k}: </span>
                <span className="font-semibold">{v}</span>
              </div>
            ))}
            {wo.wo_description && (
              <div className="w-full">
                <span className="text-gray-500">Descrizione: </span>
                {wo.wo_description}
              </div>
            )}
            {wo.wo_notes && (
              <div className="w-full">
                <span className="text-gray-500">Note: </span>
                {wo.wo_notes}
              </div>
            )}
          </div>

          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b-2 border-gray-400">
                <th className="px-2 py-1.5 font-semibold whitespace-nowrap">SKU (Product ID)</th>
                <th className="px-2 py-1.5 font-semibold">Descrizione</th>
                <th className="px-2 py-1.5 font-semibold">Barcode (Code 128)</th>
                <th className="px-2 py-1.5 font-semibold">Attr1</th>
                <th className="px-2 py-1.5 font-semibold">Attr2</th>
                <th className="px-2 py-1.5 font-semibold">Attr3</th>
                <th className="px-2 py-1.5 font-semibold text-right">Qtà Ordine</th>
                <th className="px-2 py-1.5 font-semibold text-right">Stampate</th>
                <th className="px-2 py-1.5 font-semibold text-right">Rimanenti</th>
              </tr>
            </thead>
            <tbody>
              {raws.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-2 py-4 text-center text-gray-500">Nessuna riga.</td>
                </tr>
              ) : raws.map((r) => (
                <tr key={r.wor_id} className="border-b border-gray-200 align-middle">
                  <td className="px-2 py-1 font-mono font-semibold whitespace-nowrap">{r.wor_sku}</td>
                  <td className="px-2 py-1">
                    {r.sku_description ?? ''}
                    {r.sku_info && <span className="block text-[10px] text-gray-500">{r.sku_info}</span>}
                  </td>
                  <td className="px-2 py-1">
                    <Barcode value={r.wor_sku} format="CODE128" />
                  </td>
                  <td className="px-2 py-1">{r.wor_attr1 ?? ''}</td>
                  <td className="px-2 py-1">{r.wor_attr2 ?? ''}</td>
                  <td className="px-2 py-1">{r.wor_attr3 ?? ''}</td>
                  <td className="px-2 py-1 text-right font-semibold">{r.wor_qta}</td>
                  <td className="px-2 py-1 text-right">{r.wor_printed}</td>
                  <td className="px-2 py-1 text-right">{r.wor_qta - r.wor_printed}</td>
                </tr>
              ))}
            </tbody>
            {raws.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-gray-400 font-semibold">
                  <td className="px-2 py-1.5" colSpan={6}>Totale</td>
                  <td className="px-2 py-1.5 text-right">{totalQta}</td>
                  <td className="px-2 py-1.5 text-right">{totalPrinted}</td>
                  <td className="px-2 py-1.5 text-right">{totalQta - totalPrinted}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </>
      )}
    </div>
  );
}
