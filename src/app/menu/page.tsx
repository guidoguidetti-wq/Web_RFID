'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Package, Tag, ArrowLeftRight, ClipboardList, Wrench, ListChecks,
  MapPin, Layers, Users, UserCircle, RefreshCw, ArrowRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface DashboardData {
  products: { total: number } | null;
  items: { total: number; seen30: number; created30: number; last_seen: string | null } | null;
  movements: { total: number; last7: number; last: string | null } | null;
  inventories: { total: number; open: number } | null;
  workOrders: { total: number; open: number } | null;
  checklists: { total: number } | null;
  places: { total: number } | null;
  zones: { total: number } | null;
  users: { total: number } | null;
  people: { total: number } | null;
  itemsByPlace: { place_id: string | null; place_name: string; total: number }[];
  recentMovements: { mov_id: number; mov_epc: string; mov_dest_place: string; mov_dest_zone: string; mov_timestamp: string; mov_user: string }[];
  recentInventories: { inv_id: number; inv_name: string; inv_state: string; inv_start_date: string; inv_place_id: string }[];
}

const nf = new Intl.NumberFormat('it-IT');
const fmt = (n: number | null | undefined) => (n == null ? '—' : nf.format(n));
const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—';

function StatCard({
  label, value, hint, icon: Icon, href, accent = false,
}: {
  label: string; value: React.ReactNode; hint?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>; href?: string; accent?: boolean;
}) {
  const body = (
    <div
      className={cn(
        'relative h-full overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow',
        href && 'hover:shadow-md',
        accent && 'border-transparent bg-brand-gradient text-white',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className={cn('text-sm font-medium', accent ? 'text-white/85' : 'text-muted-foreground')}>{label}</p>
        <span className={cn('grid size-9 place-items-center rounded-xl', accent ? 'bg-white/20 text-white' : 'bg-accent text-accent-foreground')}>
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      {hint && <p className={cn('mt-1 text-xs', accent ? 'text-white/80' : 'text-muted-foreground')}>{hint}</p>}
    </div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}

function MiniStat({ label, value, icon: Icon, href }: { label: string; value: React.ReactNode; icon: React.ComponentType<{ className?: string }>; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm transition-colors hover:bg-muted">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex-1 truncate text-sm text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
    </Link>
  );
}

function Panel({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {href && (
          <Link href={href} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            Vedi tutti <ArrowRight className="size-3" />
          </Link>
        )}
      </div>
      <div className="flex-1 p-5">{children}</div>
    </section>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      if (res.ok) setData(await res.json());
    } catch (error) {
      console.error('Dashboard load error', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    try {
      setUserName(JSON.parse(localStorage.getItem('user') || '{}').name || '');
    } catch { /* ignore */ }
  }, []);

  const maxPlace = Math.max(1, ...(data?.itemsByPlace.map((p) => p.total) ?? [1]));
  const totalItems = data?.items?.total ?? 0;

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 p-4 sm:p-6 lg:p-8">
      {/* Intestazione */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-brand-gradient opacity-20 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-brand-gradient opacity-10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Dashboard</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {userName ? <>Ciao, <span className="text-brand-gradient">{userName}</span></> : <span className="text-brand-gradient">RFID System</span>}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Panoramica di prodotti, items, movimenti e attività in corso.
            </p>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} /> Aggiorna
          </button>
        </div>
      </section>

      {/* Contatori principali */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard accent label="Prodotti" value={fmt(data?.products?.total)} icon={Package} href="/products" hint="Anagrafica prodotti" />
        <StatCard
          label="Items" value={fmt(data?.items?.total)} icon={Tag} href="/items"
          hint={data?.items ? `${fmt(data.items.seen30)} letti negli ultimi 30 gg · ${fmt(data.items.created30)} creati` : undefined}
        />
        <StatCard
          label="Movimenti" value={fmt(data?.movements?.total)} icon={ArrowLeftRight} href="/movimenti"
          hint={data?.movements ? `${fmt(data.movements.last7)} negli ultimi 7 gg · ultimo ${fmtDate(data.movements.last)}` : undefined}
        />
        <StatCard
          label="Inventari aperti" value={fmt(data?.inventories?.open)} icon={ClipboardList} href="/inventories"
          hint={data?.inventories ? `su ${fmt(data.inventories.total)} inventari totali` : undefined}
        />
      </div>

      {/* Contatori secondari */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <MiniStat label="WO aperti" value={fmt(data?.workOrders?.open)} icon={Wrench} href="/work-orders" />
        <MiniStat label="Checklists" value={fmt(data?.checklists?.total)} icon={ListChecks} href="/checklists" />
        <MiniStat label="Places" value={fmt(data?.places?.total)} icon={MapPin} href="/places" />
        <MiniStat label="Zones" value={fmt(data?.zones?.total)} icon={Layers} href="/zones" />
        <MiniStat label="Utenti" value={fmt(data?.users?.total)} icon={Users} href="/utenti" />
        <MiniStat label="Persone" value={fmt(data?.people?.total)} icon={UserCircle} href="/persone" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Items per Place: una sola serie -> un solo colore, valori come testo */}
        <Panel title="Items per Place" href="/items">
          {data && data.itemsByPlace.length === 0 && <p className="text-sm text-muted-foreground">Nessun item.</p>}
          <ul className="grid gap-3">
            {data?.itemsByPlace.map((p) => {
              const pct = totalItems ? (p.total / totalItems) * 100 : 0;
              return (
                <li key={p.place_id ?? '__null'} className="group" title={`${p.place_name}: ${fmt(p.total)} items (${pct.toFixed(1)}%)`}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium">{p.place_name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {fmt(p.total)} <span className="text-xs">({pct.toFixed(1)}%)</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full bg-primary transition-opacity group-hover:opacity-80"
                      style={{ width: `${Math.max(1, (p.total / maxPlace) * 100)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title="Ultimi inventari" href="/inventories">
          {data && data.recentInventories.length === 0 && <p className="text-sm text-muted-foreground">Nessun inventario.</p>}
          <ul className="divide-y divide-border">
            {data?.recentInventories.map((inv) => (
              <li key={inv.inv_id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <Link href={`/inventories/${inv.inv_id}/items`} className="block truncate text-sm font-medium hover:underline">
                    {inv.inv_name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{fmtDate(inv.inv_start_date)} · {inv.inv_place_id || '—'}</p>
                </div>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs font-medium',
                    inv.inv_state === 'OPEN' ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {inv.inv_state === 'OPEN' ? 'Aperto' : 'Chiuso'}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Ultimi movimenti" href="/movimenti">
        {data && data.recentMovements.length === 0 && <p className="text-sm text-muted-foreground">Nessun movimento.</p>}
        {data && data.recentMovements.length > 0 && (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="px-5 py-2.5 font-medium">Data</th>
                  <th className="px-5 py-2.5 font-medium">EPC</th>
                  <th className="px-5 py-2.5 font-medium">Place</th>
                  <th className="px-5 py-2.5 font-medium">Zone</th>
                  <th className="px-5 py-2.5 font-medium">Utente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.recentMovements.map((m) => (
                  <tr key={m.mov_id} className="hover:bg-muted/50">
                    <td className="px-5 py-2 whitespace-nowrap tabular-nums">{fmtDate(m.mov_timestamp)}</td>
                    <td className="max-w-[260px] truncate px-5 py-2 font-mono text-xs" title={m.mov_epc}>{m.mov_epc}</td>
                    <td className="px-5 py-2">{m.mov_dest_place || '—'}</td>
                    <td className="px-5 py-2">{m.mov_dest_zone || '—'}</td>
                    <td className="px-5 py-2">{m.mov_user || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
