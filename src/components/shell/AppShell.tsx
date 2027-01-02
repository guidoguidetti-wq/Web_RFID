'use client';

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, ChevronDown, ChevronRight, LayoutDashboard, LogOut, MapPin, PanelLeftClose, PanelLeftOpen, Radio } from 'lucide-react';
import { cn } from '@/lib/utils';
import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { filterNav, isActive, SECTIONS_KEY, SIDEBAR_KEY, type NavItem } from './nav';
import { isAdminUser, type StoredUser } from '@/lib/clientAuth'; // aggiunge anche l'header utente alle chiamate /api
import { isStationOnly, operationItems, STATION_KEY, STATION_PATH } from '@/lib/station';
import { changeActiveWorkstation, WS_CHANGED_EVENT, type ActiveWsState } from '@/lib/workstationEvents';

/** Pagine a schermo intero, senza barra laterale. */
const BARE_PREFIXES = ['/login', '/qr', '/bett', '/products/report', '/work-orders/report', '/rfid-hub'];

const itemBase =
  'group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring';
const itemIdle = 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground';
const itemActive = 'bg-sidebar-accent text-sidebar-accent-foreground';

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isActive(item, pathname);
  return (
    <li>
      <Link href={item.href} aria-current={active ? 'page' : undefined} className={cn(itemBase, active ? itemActive : itemIdle)}>
        <Icon className={cn('size-4 shrink-0', active && 'text-sidebar-primary')} />
        <span className="truncate">{item.label}</span>
        {active && <span className="ml-auto h-4 w-1 rounded-full bg-brand-gradient" />}
      </Link>
    </li>
  );
}

function RailLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isActive(item, pathname);
  return (
    <li>
      <Link
        href={item.href}
        title={item.label}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'grid size-10 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
          active ? itemActive : itemIdle,
        )}
      >
        <Icon className={cn('size-[18px]', active && 'text-sidebar-primary')} />
      </Link>
    </li>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [user, setUser] = useState<StoredUser | null>(null);
  const [mounted, setMounted] = useState(false);
  /** Sezioni del menù chiuse (per etichetta); persistite in localStorage. */
  const [closed, setClosed] = useState<Set<string>>(new Set());

  useEffect(() => {
    setCollapsed(localStorage.getItem(SIDEBAR_KEY) === 'collapsed');
    try {
      const saved = JSON.parse(localStorage.getItem(SECTIONS_KEY) || '[]');
      if (Array.isArray(saved)) setClosed(new Set(saved));
    } catch { /* ignore */ }
  }, []);

  const toggleSection = (label: string) => {
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label); else next.add(label);
      localStorage.setItem(SECTIONS_KEY, JSON.stringify(Array.from(next)));
      return next;
    });
  };

  useLayoutEffect(() => {
    try {
      const raw = localStorage.getItem('user');
      setUser(raw ? JSON.parse(raw) : null);
    } catch {
      setUser(null);
    }
    setMounted(true);
  }, [pathname]);

  // Funzioni e sezioni del menù aggiornate dal server (non solo quelle salvate al login)
  const userId = user?.id;
  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    fetch(`/api/auth/me?id=${userId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || d.error || !Array.isArray(d.functions)) return;
        const cur = JSON.parse(localStorage.getItem('user') || 'null');
        if (!cur || cur.id !== userId) return;
        const next = { ...cur, role: d.role, functions: d.functions, functionsManaged: d.functionsManaged, groups: d.groups };
        localStorage.setItem('user', JSON.stringify(next));
        setUser(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Place, zone e workstation attiva (configurations.DefaultWorkstationId)
  const [ws, setWs] = useState<ActiveWsState | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);
  useEffect(() => {
    if (userId == null) {
      setWs(null);
      return;
    }
    let cancelled = false;
    fetch('/api/workstations/active')
      .then((r) => r.json())
      .then((d) => !cancelled && !d.error && setWs(d))
      .catch(() => {});
    const onChange = (e: Event) => setWs((e as CustomEvent<ActiveWsState>).detail);
    window.addEventListener(WS_CHANGED_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(WS_CHANGED_EVENT, onChange);
    };
  }, [userId]);

  const pickWorkstation = async (id: number) => {
    setWsError(null);
    try {
      const d = await changeActiveWorkstation(id);
      if (!d) setWsError('Ferma il reader prima di cambiare workstation.');
    } catch (e: any) {
      setWsError(e.message);
    }
  };

  const sections = useMemo(() => filterNav(user?.functions, user?.functionsManaged, user?.groups), [user]);

  const current = useMemo(() => {
    for (const s of sections) {
      const item = s.items.find((i) => isActive(i, pathname));
      if (item) return { section: s.label, item: item.label };
    }
    return null;
  }, [sections, pathname]);

  const bare = pathname === '/' || BARE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));

  // Modalità operatore: inizia da /station e vale per la scheda, finché non si apre la Dashboard.
  // Per chi ha solo operazioni abilitate vale sempre.
  const station =
    mounted && !bare &&
    (pathname === STATION_PATH || isStationOnly(user) || (pathname !== '/menu' && sessionStorage.getItem(STATION_KEY) === '1'));
  const redirect = !station
    ? null
    : !user
      ? `/login?next=${STATION_PATH}`
      : pathname === STATION_PATH || operationItems(user).some((i) => isActive(i, pathname))
        ? null
        : STATION_PATH;

  useEffect(() => {
    if (!mounted || bare) return;
    if (station) sessionStorage.setItem(STATION_KEY, '1');
    else sessionStorage.removeItem(STATION_KEY);
    if (redirect) router.replace(redirect);
  }, [mounted, bare, station, redirect, router]);

  if (bare) return <>{children}</>;
  if (!mounted || redirect) return <div className="min-h-dvh bg-background" />;

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'open');
  };

  const logout = () => {
    localStorage.removeItem('user');
    sessionStorage.removeItem(STATION_KEY);
    router.push(station ? `/login?next=${STATION_PATH}` : '/login');
  };

  const userName = user?.name || 'Utente';
  const initials = userName.slice(0, 2).toUpperCase();

  // Sotto 1024px la barra e' sempre compatta; sopra decide l'utente.
  const full = collapsed ? 'hidden' : 'hidden lg:flex';
  const rail = collapsed ? 'flex' : 'flex lg:hidden';

  const avatar = (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-gradient text-xs font-bold text-white">
      {initials}
    </span>
  );
  const logoutButton = (
    <button
      type="button"
      onClick={logout}
      title="Esci"
      aria-label="Esci"
      className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
    >
      <LogOut className="size-4" />
    </button>
  );
  /** Utente, place/zone di default e workstation attiva. */
  const userBlock = (
    <div className="grid gap-2 border-t border-sidebar-border p-3">
      <div className="flex items-center gap-3">
        {avatar}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{userName}</p>
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground" title="Place e zone di default dell'utente">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">
              {ws?.place ?? user?.place ?? '—'}
              {' / '}
              {ws ? ws.zone || '—' : '…'}
            </span>
          </p>
        </div>
        {logoutButton}
      </div>
      {ws && (
        <label
          className="flex items-center gap-1.5 rounded-md border border-sidebar-border bg-sidebar-accent/30 py-0.5 pl-2 text-xs"
          title="Workstation attiva (configurations.DefaultWorkstationId)"
        >
          <Radio className="size-3.5 shrink-0 text-muted-foreground" />
          <select
            value={ws.workstationId ?? ''}
            onChange={(e) => pickWorkstation(Number(e.target.value))}
            className="min-w-0 flex-1 truncate border-0 bg-transparent py-1 pr-6 pl-0 text-xs font-medium"
            aria-label="Workstation attiva"
          >
            {!ws.workstation && <option value="">Nessuna workstation</option>}
            {ws.list.map((w) => (
              <option key={w.w_id} value={w.w_id} disabled={w.w_active === false}>
                {w.w_id} · {w.w_description || 'Workstation'}
                {w.w_active === false ? ' (non attiva)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {wsError && <p className="text-[11px] leading-tight text-red-600">{wsError}</p>}
    </div>
  );

  if (station) {
    return (
      <div className="flex min-h-dvh flex-col lg:flex-row">
        <aside className="flex shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:border-r lg:border-b-0">
          <Link href={STATION_PATH} title="Operazioni" className="px-4 pt-4 pb-2">
            <Logo className="mx-auto h-16 lg:h-24" />
          </Link>
          <div className="grid gap-1 px-3 pb-3">
            {pathname !== STATION_PATH && (
              <Link href={STATION_PATH} className={cn(itemBase, 'border border-sidebar-border py-3', itemIdle)}>
                <ArrowLeft className="size-4 shrink-0" />
                Operazioni
              </Link>
            )}
            {isAdminUser(user) && (
              <Link href="/menu" className={cn(itemBase, itemIdle)}>
                <LayoutDashboard className="size-4 shrink-0" />
                Menù completo
              </Link>
            )}
          </div>
          <div className="mt-auto">
            <ThemeToggle className="mx-3 mb-3 w-fit" />
            {userBlock}
          </div>
        </aside>
        <main className="w-full min-w-0 flex-1">{children}</main>
      </div>
    );
  }

  const toggle = (
    <button
      type="button"
      onClick={toggleCollapsed}
      title={collapsed ? 'Espandi menù' : 'Comprimi menù'}
      aria-label={collapsed ? 'Espandi menù' : 'Comprimi menù'}
      className="hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground lg:grid"
    >
      {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
    </button>
  );

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cn(
          'sticky top-0 z-30 h-dvh shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
          collapsed ? 'w-16' : 'w-16 lg:w-64',
        )}
      >
        {/* Barra completa */}
        <div className={cn('h-full flex-col', full)}>
          <div className="flex items-start gap-2 px-4 pt-4 pb-2">
            <Link href="/menu" className="min-w-0 flex-1" title="Dashboard">
              <Logo className="mx-auto h-24" />
            </Link>
            {toggle}
          </div>
          <nav aria-label="Menù principale" className="flex-1 overflow-y-auto px-3 pb-4">
            {sections.map((s, i) => {
              const hasActive = s.items.some((it) => isActive(it, pathname));
              // La sezione della pagina corrente resta sempre aperta
              const open = !s.label || hasActive || !closed.has(s.label);
              return (
                <div key={i} className="mt-3 first:mt-1">
                  {s.label && (
                    <button
                      type="button"
                      onClick={() => toggleSection(s.label!)}
                      aria-expanded={open}
                      className="group/sec flex w-full items-start gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-sidebar-accent/40"
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-[11px] font-semibold tracking-wider uppercase', hasActive ? 'text-sidebar-primary' : 'text-muted-foreground')}>
                          {s.label}
                        </span>
                        {s.description && <span className="block text-[11px] text-muted-foreground/70">{s.description}</span>}
                      </span>
                      <ChevronDown
                        className={cn('mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')}
                      />
                    </button>
                  )}
                  {open && (
                    <ul className={cn('grid gap-0.5', s.label && 'mt-0.5')}>
                      {s.items.map((item) => (
                        <NavLink key={item.href} item={item} pathname={pathname} />
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </nav>
          {userBlock}
        </div>

        {/* Barra compatta (icone) */}
        <div className={cn('h-full flex-col items-center', rail)}>
          <Link href="/menu" className="py-3" title="Dashboard">
            <img src="/Logo_Sfondo_Chiaro.png" alt="RFID" className="size-10 object-contain dark:hidden" />
            <img src="/Logo_Sfondo_Scuro.png" alt="RFID" className="hidden size-10 object-contain dark:block" />
          </Link>
          {toggle}
          <nav aria-label="Menù principale" className="flex-1 overflow-y-auto px-3 pb-4">
            {sections.map((s, i) => (
              <ul key={i} className={cn('grid gap-1', i > 0 && 'mt-3 border-t border-sidebar-border pt-3')}>
                {s.items.map((item) => (
                  <RailLink key={item.href} item={item} pathname={pathname} />
                ))}
              </ul>
            ))}
          </nav>
          <div className="grid justify-items-center gap-2 border-t border-sidebar-border py-3">
            <span
              title={`${userName}\nPlace: ${ws?.place ?? user?.place ?? '—'} · Zone: ${ws?.zone || '—'}\nWorkstation: ${ws?.workstation ? `${ws.workstation.w_id} · ${ws.workstation.w_description}` : '—'}`}
            >
              {avatar}
            </span>
            {logoutButton}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6">
          {current && (
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              {current.section && (
                <>
                  <span className="truncate text-muted-foreground">{current.section}</span>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                </>
              )}
              <span className="truncate font-semibold">{current.item}</span>
            </div>
          )}
          <div className="ml-auto flex items-center gap-3">
            <ThemeToggle />
          </div>
        </header>
        <main className="w-full min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
