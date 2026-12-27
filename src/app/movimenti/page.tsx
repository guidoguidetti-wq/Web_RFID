'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, RefreshCw, Trash2, X } from 'lucide-react';
import { useIsAdmin } from '@/lib/clientAuth';

interface Movement {
  mov_id: number;
  mov_epc: string | null;
  product_id: string | null;
  product_fldd01: string | null;
  Place: string | null;
  Zone: string | null;
  mov_timestamp: string | null;
  mov_user: string | null;
  mov_ref: string | null;
  mov_readcount: number | null;
  mov_rssiavg: string | number | null;
}

type FilterKey = 'epc' | 'product' | 'fldd01' | 'date' | 'place' | 'zone' | 'user' | 'ref';

const EMPTY_FILTERS: Record<FilterKey, string> = {
  epc: '', product: '', fldd01: '', date: '', place: '', zone: '', user: '', ref: '',
};

const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '');

const valueOf = (m: Movement, key: FilterKey): string => {
  switch (key) {
    case 'epc': return m.mov_epc || '';
    case 'product': return m.product_id || '';
    case 'fldd01': return m.product_fldd01 || '';
    case 'date': return formatDate(m.mov_timestamp);
    case 'place': return m.Place || '';
    case 'zone': return m.Zone || '';
    case 'user': return m.mov_user || '';
    case 'ref': return m.mov_ref || '';
  }
};

export default function MovementsPage() {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [movements, setMovements] = useState<Movement[]>([]);
  const [limit, setLimit] = useState(1000);
  const [fldd01Label, setFldd01Label] = useState('fldd01');
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  // Prodotto passato dalla griglia prodotti (?product=): movimenti di tutti i suoi EPC
  const [productScope, setProductScope] = useState<string | null>(null);
  const [scopeReady, setScopeReady] = useState(false);

  useEffect(() => {
    setProductScope(new URLSearchParams(window.location.search).get('product'));
    setScopeReady(true);
  }, []);

  const fetchMovements = async (product: string | null) => {
    setLoading(true);
    try {
      const url = product ? `/api/movements?product=${encodeURIComponent(product)}` : '/api/movements';
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore');
      setMovements(Array.isArray(data.rows) ? data.rows : []);
      setLimit(data.limit ?? 1000);
      setFldd01Label(data.fldd01Label || 'fldd01');
    } catch (error) {
      console.error('Error fetching movements', error);
      setMovements([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (scopeReady) fetchMovements(productScope);
  }, [scopeReady, productScope]);

  const filtered = useMemo(
    () =>
      movements.filter((m) =>
        (Object.keys(filters) as FilterKey[]).every((k) =>
          valueOf(m, k).toLowerCase().includes(filters[k].toLowerCase())
        )
      ),
    [movements, filters]
  );

  const anyFilter = Object.values(filters).some((v) => v) || !!productScope;

  const clearScope = () => {
    setProductScope(null);
    router.replace('/movimenti');
  };

  const deleteFiltered = async () => {
    if (!filtered.length) return;
    const what = anyFilter ? `i ${filtered.length} movimenti filtrati` : `TUTTI i ${filtered.length} movimenti visualizzati`;
    if (!confirm(`Eliminare ${what}?\nL'operazione non è reversibile.`)) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/movements/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: filtered.map((m) => m.mov_id) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore eliminazione');
      alert(`Eliminati ${data.deleted} movimenti.`);
      await fetchMovements(productScope);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setDeleting(false);
    }
  };

  const columns: { key: FilterKey | null; label: string; mono?: boolean }[] = [
    { key: 'epc', label: 'EPC', mono: true },
    { key: 'product', label: 'Prodotto (ID/UPC)', mono: true },
    { key: 'fldd01', label: fldd01Label },
    { key: 'date', label: 'Data/Ora' },
    { key: 'place', label: 'Luogo (Place)' },
    { key: 'zone', label: 'Zona (Zone)' },
    { key: 'user', label: 'Utente' },
    { key: 'ref', label: 'Riferimento' },
    { key: null, label: 'Read Count' },
    { key: null, label: 'RSSI Avg' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button onClick={() => router.push('/menu')} className="text-gray-600 hover:text-gray-800">
          <ArrowLeft size={24} />
        </button>
        <h1 className="text-xl font-bold text-gray-800 sm:text-2xl">Tutti i Movimenti</h1>
        <div className="flex-1" />
        <span className="text-xs text-gray-500">
          {filtered.length} di {movements.length}
          {movements.length >= limit ? ` (ultimi ${limit})` : ''}
        </span>
        <button
          onClick={() => fetchMovements(productScope)}
          className="flex items-center gap-1 rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Aggiorna
        </button>
        {isAdmin && (
          <button
            onClick={deleteFiltered}
            disabled={!filtered.length || deleting || loading}
            className="flex items-center gap-1 rounded bg-red-700 px-2 py-1 text-xs text-white hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
            title={anyFilter ? 'Elimina tutti i movimenti filtrati' : 'Nessun filtro attivo: elimina tutti i movimenti visualizzati'}
          >
            <Trash2 size={12} /> {anyFilter ? `Elimina filtrati (${filtered.length})` : `Elimina tutti (${filtered.length})`}
          </button>
        )}
      </div>

      {productScope && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800">
          Movimenti di tutti gli EPC del prodotto <span className="font-mono font-semibold">{productScope}</span>
          <button onClick={clearScope} className="ml-auto flex items-center gap-1 text-xs hover:underline">
            <X size={12} /> Mostra tutti
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-max table-auto border-collapse text-left md:min-w-full">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-100">
                {columns.map((c) => (
                  <th key={c.label} className="px-3 py-3 align-top text-[10px] font-bold tracking-wider text-gray-700 uppercase sm:text-xs">
                    <div className="flex flex-col gap-2">
                      <span className={c.key ? '' : 'pt-1'}>{c.label}</span>
                      {c.key && (
                        <input
                          type="text"
                          placeholder="Filtra..."
                          className="w-full rounded border border-gray-300 p-1 text-[10px] font-normal"
                          value={filters[c.key]}
                          onChange={(e) => setFilters((prev) => ({ ...prev, [c.key as FilterKey]: e.target.value }))}
                        />
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr><td colSpan={columns.length} className="p-8 text-center text-xs text-gray-500">Caricamento movimenti...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={columns.length} className="p-8 text-center text-xs text-gray-500">Nessun movimento corrispondente ai filtri.</td></tr>
              ) : (
                filtered.map((mov) => (
                  <tr key={mov.mov_id} className="hover:bg-gray-50">
                    <td className="px-3 py-2 font-mono text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.mov_epc}</td>
                    <td className="px-3 py-2 font-mono text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.product_id || '-'}</td>
                    <td className="max-w-64 truncate px-3 py-2 text-[10px] text-gray-700 sm:text-xs" title={mov.product_fldd01 || ''}>{mov.product_fldd01 || '-'}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{formatDate(mov.mov_timestamp)}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.Place || '-'}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.Zone || '-'}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.mov_user}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.mov_ref}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.mov_readcount}</td>
                    <td className="px-3 py-2 text-[10px] whitespace-nowrap text-gray-700 sm:text-xs">{mov.mov_rssiavg}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
