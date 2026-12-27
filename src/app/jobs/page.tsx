'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { useIsAdmin } from '@/lib/clientAuth';
import { cn } from '@/lib/utils';

/** Comandi riconosciuti da RFID_Manager. */
const ALLOWED_COMMANDS = ['CONNECT', 'READ START', 'READ STOP', 'DISCONNECT', 'READ', 'WRITE'];

interface Job {
  j_id: number;
  j_user_id: string | null;
  j_workstation_id: number | null;
  j_command: string | null;
  j_param: string | null;
  j_datestart: string | null;
  j_done: boolean | null;
  j_datedone: string | null;
  j_response: number | null;
  j_responsetext: string | null;
  j_registred: boolean | null;
  w_description: string | null;
  usr_name: string | null;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmt = (v: string | null) => (v ? new Date(v).toLocaleString('it-IT') : '—');

function ResponseBadge({ job }: { job: Job }) {
  if (job.j_response === 1) return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">1 · OK</span>;
  if (job.j_response === 2) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">2 · KO</span>;
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
      {job.j_response ?? '—'} · {job.j_done ? 'preso in carico' : 'in attesa'}
    </span>
  );
}

const Bool = ({ v }: { v: boolean | null }) => (
  <span className={cn('text-xs font-medium', v ? 'text-foreground' : 'text-muted-foreground')}>{v == null ? '—' : v ? 'true' : 'false'}</span>
);

export default function JobsPage() {
  const isAdmin = useIsAdmin();
  const [mode, setMode] = useState<'date' | 'all'>('date');
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<Job[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(5000);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = mode === 'date' && date ? `/api/jobs?date=${date}` : '/api/jobs';
      const d = await fetch(url).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setRows(d.rows);
      setTotal(d.total);
      setLimit(d.limit);
      setSelected((prev) => new Set(Array.from(prev).filter((id) => d.rows.some((r: Job) => r.j_id === id))));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [mode, date]);

  useEffect(() => {
    load();
  }, [load]);

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.j_id)));
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deleteSelected = async () => {
    if (!selected.size) return;
    if (!window.confirm(`Eliminare ${selected.size} job selezionati dalla tabella jobs? L'operazione non è reversibile.`)) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/jobs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: Array.from(selected) }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Errore eliminazione');
      setSelected(new Set());
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDeleting(false);
    }
  };

  const counts = useMemo(
    () => ({
      ok: rows.filter((r) => r.j_response === 1).length,
      ko: rows.filter((r) => r.j_response === 2).length,
      pending: rows.filter((r) => r.j_response !== 1 && r.j_response !== 2).length,
    }),
    [rows]
  );

  return (
    <div className="mx-auto grid w-full max-w-[1600px] gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Settings</p>
          <h1 className="text-2xl font-bold tracking-tight">Jobs Managers</h1>
          <p className="mt-1 text-sm text-muted-foreground">Comandi accodati per RFID_Manager (tabella jobs).</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Comandi permessi:</span>
          {ALLOWED_COMMANDS.map((c) => (
            <span key={c} className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-xs font-semibold">
              {c}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm">
        <div className="flex rounded-lg border border-border p-0.5 text-sm">
          {(['date', 'all'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={cn('rounded-md px-3 py-1 font-medium', mode === m ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
            >
              {m === 'date' ? 'Data' : 'Tutti'}
            </button>
          ))}
        </div>
        {mode === 'date' && (
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-sm"
          />
        )}
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw className={cn('size-4', loading && 'animate-spin')} /> Aggiorna
        </button>
        <span className="text-sm text-muted-foreground">
          {total.toLocaleString('it-IT')} job{total > rows.length ? `, mostrati i più recenti ${limit.toLocaleString('it-IT')}` : ''} ·{' '}
          <span className="text-emerald-700">{counts.ok} OK</span> · <span className="text-red-700">{counts.ko} KO</span> · {counts.pending} senza esito
        </span>
        {isAdmin && (
          <button
            onClick={deleteSelected}
            disabled={!selected.size || deleting}
            className="ml-auto flex items-center gap-2 rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} Elimina selezionati ({selected.size})
          </button>
        )}
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="max-h-[calc(100vh-280px)] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-border text-xs whitespace-nowrap text-muted-foreground">
                {isAdmin && (
                  <th className="px-3 py-2">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Seleziona tutti" />
                  </th>
                )}
                <th className="px-3 py-2 font-medium">j_id</th>
                <th className="px-3 py-2 font-medium">j_command</th>
                <th className="px-3 py-2 font-medium">j_param</th>
                <th className="px-3 py-2 font-medium">j_workstation_id</th>
                <th className="px-3 py-2 font-medium">j_user_id</th>
                <th className="px-3 py-2 font-medium">j_datestart</th>
                <th className="px-3 py-2 font-medium">j_done</th>
                <th className="px-3 py-2 font-medium">j_datedone</th>
                <th className="px-3 py-2 font-medium">j_response</th>
                <th className="px-3 py-2 font-medium">j_responsetext</th>
                <th className="px-3 py-2 font-medium">j_registred</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((j) => (
                <tr
                  key={j.j_id}
                  onClick={isAdmin ? () => toggle(j.j_id) : undefined}
                  className={cn('align-top', isAdmin && 'cursor-pointer', selected.has(j.j_id) ? 'bg-primary/10' : 'hover:bg-muted/50')}
                >
                  {isAdmin && (
                    <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(j.j_id)} onChange={() => toggle(j.j_id)} aria-label={`Seleziona job ${j.j_id}`} />
                    </td>
                  )}
                  <td className="px-3 py-1.5 tabular-nums">{j.j_id}</td>
                  <td className="px-3 py-1.5 font-mono text-xs font-semibold whitespace-nowrap">
                    {j.j_command}
                    {j.j_command && !ALLOWED_COMMANDS.includes(j.j_command) && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-sans text-[10px] font-medium text-amber-800">non permesso</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs">{j.j_param || '—'}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {j.j_workstation_id ?? '—'}
                    {j.w_description && <span className="ml-1 text-xs text-muted-foreground">· {j.w_description}</span>}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {j.j_user_id ?? '—'}
                    {j.usr_name && <span className="ml-1 text-xs text-muted-foreground">· {j.usr_name}</span>}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums whitespace-nowrap">{fmt(j.j_datestart)}</td>
                  <td className="px-3 py-1.5"><Bool v={j.j_done} /></td>
                  <td className="px-3 py-1.5 tabular-nums whitespace-nowrap">{fmt(j.j_datedone)}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap"><ResponseBadge job={j} /></td>
                  <td className="max-w-md px-3 py-1.5 text-xs break-words">{j.j_responsetext || '—'}</td>
                  <td className="px-3 py-1.5"><Bool v={j.j_registred} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && !rows.length && (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {mode === 'date' ? `Nessun job il ${new Date(date + 'T00:00').toLocaleDateString('it-IT')}.` : 'Nessun job.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
