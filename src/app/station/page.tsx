'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { NavItem } from '@/components/shell/nav';
import { getStoredUser } from '@/lib/clientAuth';
import { operationItems } from '@/lib/station';

/** Dashboard degli operatori: un riquadro per ogni operazione abilitata. */
export default function StationPage() {
  const [items, setItems] = useState<NavItem[] | null>(null);

  // Le funzioni si rileggono dal server, così un'abilitazione nuova compare senza rifare il login
  useEffect(() => {
    const user = getStoredUser();
    setItems(operationItems(user));
    if (user?.id == null) return;
    let gone = false;
    fetch(`/api/auth/me?id=${user.id}`)
      .then((r) => r.json())
      .then((d) => !gone && Array.isArray(d.functions) && setItems(operationItems({ ...user, ...d })))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  if (!items) return null;
  return (
    <div className="p-4 sm:p-8">
      <h1 className="sr-only">Operazioni</h1>
      {items.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm">
          Nessuna operazione abilitata per questo utente. Un admin può abilitarle in Utenti → Gestione Funzioni.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:gap-8 md:grid-cols-3 2xl:grid-cols-4">
          {items.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex aspect-square flex-col items-center justify-center gap-5 rounded-2xl border-2 border-border bg-card p-4 text-center shadow-sm transition-colors outline-none hover:border-primary hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Icon className="size-16 sm:size-24" strokeWidth={1.75} aria-hidden />
                <span className="text-lg font-semibold sm:text-2xl">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
