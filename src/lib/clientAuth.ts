'use client';

import { useEffect, useState } from 'react';

const USER_HEADER = 'x-rfid-user';
const ROLE_EVENT = 'rfid-user-role';

export interface StoredUser {
  id: number;
  name: string;
  place?: string;
  role?: string | number | null;
  functions?: string[];
  functionsManaged?: boolean;
  groups?: Record<string, string>;
}

export function getStoredUser(): StoredUser | null {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem('user') || 'null');
  } catch {
    return null;
  }
}

/** usr_role: 0 = Admin */
export const isAdminUser = (u: StoredUser | null) => !!u && String(u.role ?? '').trim() === '0';

/**
 * Aggiunge l'id dell'utente collegato a ogni chiamata verso /api, così il server può
 * verificare i permessi (es. cancellazioni riservate agli admin).
 */
function installFetchUserHeader() {
  const w = window as any;
  if (w.__rfidFetchPatched) return;
  w.__rfidFetchPatched = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const sameOriginApi = url.startsWith('/api/') || url.startsWith(`${location.origin}/api/`);
    const user = sameOriginApi ? getStoredUser() : null;
    if (user?.id != null) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!headers.has(USER_HEADER)) headers.set(USER_HEADER, String(user.id));
      return original(input, { ...init, headers });
    }
    return original(input, init);
  };
}

if (typeof window !== 'undefined') installFetchUserHeader();

/** true se l'utente collegato è admin. Per sessioni vecchie senza ruolo lo chiede al server. */
export function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const update = () => setAdmin(isAdminUser(getStoredUser()));
    update();
    const u = getStoredUser();
    if (u?.id != null && (u.role === undefined || u.role === null)) {
      fetch(`/api/auth/me?id=${u.id}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.role === undefined) return;
          const cur = getStoredUser();
          if (cur?.id !== u.id) return;
          localStorage.setItem('user', JSON.stringify({ ...cur, role: d.role }));
          window.dispatchEvent(new Event(ROLE_EVENT));
        })
        .catch(() => {});
    }
    window.addEventListener(ROLE_EVENT, update);
    return () => window.removeEventListener(ROLE_EVENT, update);
  }, []);
  return admin;
}
