import { filterNav, OPERATIONS, type NavItem } from '@/components/shell/nav';
import { isAdminUser, type StoredUser } from '@/lib/clientAuth';

/** Pagina degli operatori: solo le operazioni abilitate, senza menù laterale. */
export const STATION_PATH = '/station';
/** sessionStorage: la scheda è in modalità operatore. */
export const STATION_KEY = 'rfid_station';

const isOperations = (label?: string) => label?.toLowerCase() === OPERATIONS.toLowerCase();

const sectionsOf = (u: StoredUser | null) => filterNav(u?.functions, u?.functionsManaged, u?.groups);

/** Operazioni abilitate per l'utente (Utenti → Gestione Funzioni). */
export const operationItems = (u: StoredUser | null): NavItem[] =>
  sectionsOf(u).filter((s) => isOperations(s.label)).flatMap((s) => s.items);

/** Utente non admin con sole operazioni abilitate: lavora sempre in /station. */
export function isStationOnly(u: StoredUser | null): boolean {
  if (!u || isAdminUser(u) || !u.functionsManaged) return false;
  const items = sectionsOf(u).filter((s) => s.items.some((i) => i.fn));
  return items.length > 0 && items.every((s) => isOperations(s.label));
}
