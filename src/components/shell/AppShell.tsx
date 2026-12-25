'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronRight, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { filterNav, isActive, SIDEBAR_KEY, type NavItem } from './nav';

/** Pagine a schermo intero, senza barra laterale. */
const BARE_PREFIXES = ['/login', '/qr', '/bett'];

interface StoredUser {
  id?: number;
  name?: string;
  place?: string;
  functions?: string[];
}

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

  useEffect(() => {
    setCollapsed(localStorage.getItem(SIDEBAR_KEY) === 'collapsed');
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('user');
      setUser(raw ? JSON.parse(raw) : null);
    } catch {
      setUser(null);
    }
  }, [pathname]);

  const sections = useMemo(() => filterNav(user?.functions), [user]);

  const current = useMemo(() => {
    for (const s of sections) {
      const item = s.items.find((i) => isActive(i, pathname));
      if (item) return { section: s.label, item: item.label };
    }
    return null;
  }, [sections, pathname]);

  const bare = pathname === '/' || BARE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (bare) return <>{children}</>;

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'open');
  };

  const logout = () => {
    localStorage.removeItem('user');
    router.push('/login');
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
            {sections.map((s, i) => (
              <div key={i} className="mt-4 first:mt-1">
                {s.label && (
                  <div className="mb-1.5 px-3">
                    <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{s.label}</p>
                    {s.description && <p className="text-[11px] text-muted-foreground/70">{s.description}</p>}
                  </div>
                )}
                <ul className="grid gap-0.5">
                  {s.items.map((item) => (
                    <NavLink key={item.href} item={item} pathname={pathname} />
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="flex items-center gap-3 border-t border-sidebar-border p-3">
            {avatar}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{userName}</p>
              {user?.place && <p className="truncate text-xs text-muted-foreground">Place: {user.place}</p>}
            </div>
            {logoutButton}
          </div>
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
            <span title={userName}>{avatar}</span>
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
