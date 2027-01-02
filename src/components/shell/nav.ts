import {
  LayoutDashboard,
  Users,
  MapPin,
  Layers,
  Package,
  Tag,
  ArrowLeftRight,
  ClipboardList,
  Wrench,
  ListChecks,
  Network,
  ShieldCheck,
  ScanLine,
  UserCircle,
  MonitorCog,
  Radio,
  ListTodo,
  Printer,
  Info,
  Repeat2,
  ClipboardCheck,
  DatabaseBackup,
  type LucideIcon,
} from 'lucide-react';

/**
 * Voci di menù. Ogni nuova voce deve avere `fn`: all'avvio `src/lib/menuFunctions.ts` la inserisce in
 * `functions` e la collega a tutti gli utenti in `users_functions` (abilitata per gli admin).
 */
export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Etichetta in users_functions usata per abilitare la voce (case-insensitive). */
  fn?: string;
  exact?: boolean;
  /** Non compare nel menù; pagina e funzione restano. */
  hidden?: boolean;
}

export interface NavSection {
  label?: string;
  description?: string;
  items: NavItem[];
}

/** Sezione mostrata agli operatori nella pagina /station. */
export const OPERATIONS = 'Operazioni';

export const NAV_SECTIONS: NavSection[] = [
  {
    items: [{ href: '/menu', label: 'Dashboard', icon: LayoutDashboard, exact: true }],
  },
  {
    label: 'Setup',
    description: 'Configurazione Tabelle di Base',
    items: [
      { href: '/utenti', label: 'Utenti', icon: Users, fn: 'Utenti' },
      { href: '/places', label: 'Places', icon: MapPin, fn: 'Places' },
      { href: '/zones', label: 'Zones', icon: Layers, fn: 'Zones' },
    ],
  },
  {
    label: 'Prodotti Produzione Spedizioni',
    description: 'Prodotti, Items, Work Orders',
    items: [
      { href: '/products', label: 'Prodotti', icon: Package, fn: 'Prodotti' },
      { href: '/items', label: 'Items', icon: Tag, fn: 'Items' },
      { href: '/movimenti', label: 'Movimenti', icon: ArrowLeftRight, fn: 'Movimenti' },
      { href: '/inventories', label: 'Inventari', icon: ClipboardList, fn: 'Inventari' },
      { href: '/work-orders', label: 'Work Orders', icon: Wrench, fn: 'Work Orders' },
      { href: '/checklists', label: 'Checklists', icon: ListChecks, fn: 'CheckLists' },
    ],
  },
  {
    label: OPERATIONS,
    items: [
      { href: '/encoding', label: 'Encoding', icon: Radio, fn: 'Encoding' },
      { href: '/operations/print-encoding', label: 'PRINT/Encoding', icon: Printer, fn: 'PRINT/Encoding' },
      { href: '/operations/tag-info', label: 'TAG Info', icon: Info, fn: 'TAG Info' },
      { href: '/operations/movements', label: 'MOVEMENTS', icon: Repeat2, fn: 'MOVEMENTS' },
      { href: '/operations/inventories', label: 'Inventories', icon: ClipboardCheck, fn: 'Inventories' },
    ],
  },
  {
    label: 'Controllo Accessi',
    items: [{ href: '/persone', label: 'Persone', icon: UserCircle, fn: 'Persone' }],
  },
  {
    label: 'Importers ed Interfacce',
    items: [{ href: '/interfacce', label: 'Interfacce', icon: Network, fn: 'Interfacce' }],
  },
  {
    label: 'Settings',
    items: [
      { href: '/workstations', label: 'Workstations', icon: MonitorCog, fn: 'Workstations' },
      { href: '/jobs', label: 'Jobs Managers', icon: ListTodo, fn: 'Jobs Managers', hidden: true },
      { href: '/backup', label: 'Backup Data Base', icon: DatabaseBackup, fn: 'Backup Data Base' },
    ],
  },
  {
    label: 'Applicazioni Accessorie',
    items: [
      { href: '/bett', label: 'Landing Bett', icon: ShieldCheck, fn: 'Landing Bett' },
      { href: '/hid-reads', label: 'Letture HID', icon: ScanLine, fn: 'Letture HID' },
    ],
  },
];

/**
 * Filtra le voci in base alle funzioni abilitate dell'utente.
 * managed = l'utente ha righe in users_functions: si mostrano solo le abilitate, anche nessuna.
 * Senza righe (o sessioni di login precedenti, senza il flag) con lista vuota resta tutto visibile.
 */
export function filterNav(
  functions: string[] | undefined,
  managed?: boolean,
  groups?: Record<string, string>
): NavSection[] {
  const base = groupNav(groups)
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.hidden) }))
    .filter((s) => s.items.length > 0);
  if (!Array.isArray(functions) || (functions.length === 0 && !managed)) return base;
  const enabled = new Set(functions.map((f) => f.toLowerCase()));
  return base.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.fn || enabled.has(i.fn.toLowerCase())),
  })).filter((s) => s.items.length > 0);
}

/**
 * Sezioni del menù secondo functions.fun_group (chiave = fn minuscolo): una voce il cui gruppo
 * differisce dalla sezione di nav.ts viene spostata nella sezione con quel nome (case-insensitive),
 * creata in fondo se non esiste. Senza gruppi restano le sezioni di nav.ts.
 */
export function groupNav(groups?: Record<string, string>): NavSection[] {
  if (!groups || Object.keys(groups).length === 0) return NAV_SECTIONS;
  const sections: NavSection[] = NAV_SECTIONS.map((s) => ({ ...s, items: [] }));
  const find = (name: string) => sections.find((s) => (s.label ?? '').toLowerCase() === name.toLowerCase());
  NAV_SECTIONS.forEach((s, idx) => {
    for (const item of s.items) {
      const g = item.fn ? groups[item.fn.toLowerCase()]?.trim() : undefined;
      let target = sections[idx];
      if (g && g.toLowerCase() !== (s.label ?? '').toLowerCase()) {
        target = find(g) ?? (sections.push({ label: g, items: [] }), sections[sections.length - 1]);
      }
      target.items.push(item);
    }
  });
  return sections.filter((s) => s.items.length > 0);
}

export function isActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(item.href + '/');
}

export const SIDEBAR_KEY = 'rfid_sidebar';
export const SECTIONS_KEY = 'rfid_sidebar_sections';
