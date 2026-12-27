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
}

export interface NavSection {
  label?: string;
  description?: string;
  items: NavItem[];
}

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
    label: 'Operazioni',
    items: [{ href: '/encoding', label: 'Encoding', icon: Radio, fn: 'Encoding' }],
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
      { href: '/jobs', label: 'Jobs Managers', icon: ListTodo, fn: 'Jobs Managers' },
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
export function filterNav(functions: string[] | undefined, managed?: boolean): NavSection[] {
  if (!Array.isArray(functions) || (functions.length === 0 && !managed)) return NAV_SECTIONS;
  const enabled = new Set(functions.map((f) => f.toLowerCase()));
  return NAV_SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.fn || enabled.has(i.fn.toLowerCase())),
  })).filter((s) => s.items.length > 0);
}

export function isActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(item.href + '/');
}

export const SIDEBAR_KEY = 'rfid_sidebar';
export const SECTIONS_KEY = 'rfid_sidebar_sections';
