'use client';

import { useEffect, useState } from 'react';
import { localPermission, type HubState } from '@/lib/rfidHub';

/** Cosa fare quando la pagina non è collegata a RFID_HUB: permesso del browser, programma spento, abbinamento. */
export default function HubNotice({ state, onPair }: { state: HubState; onPair: (code: string, name: string) => Promise<unknown> }) {
  const [permission, setPermission] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let status: PermissionStatus | null = null;
    let gone = false;
    const update = () => setPermission(status?.state ?? '');
    localPermission().then((s) => {
      if (gone) return;
      status = s;
      update();
      s?.addEventListener('change', update);
    });
    return () => {
      gone = true;
      status?.removeEventListener('change', update);
    };
  }, []);

  if (state === 'ready') return null;
  const box = 'rounded-xl border border-border bg-card p-4 text-sm';

  if (state === 'unpaired') {
    return (
      <form
        className={`${box} flex flex-wrap items-end gap-3`}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await onPair(code, /Edg\//.test(navigator.userAgent) ? 'Edge' : 'Chrome');
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          <span className="mb-1 block">In RFID_HUB premi “Abbina browser” e scrivi qui il codice</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="off"
            aria-label="Codice di abbinamento"
            className="w-40 rounded-lg border border-input bg-background px-3 py-2 font-mono text-lg tracking-widest"
          />
        </label>
        <button className="rounded-lg border border-border px-3 py-2 font-medium hover:bg-muted disabled:opacity-40" disabled={busy || code.length !== 6}>
          Abbina
        </button>
        {error && <p role="alert" className="w-full text-red-700">{error}</p>}
      </form>
    );
  }

  if (permission === 'prompt') {
    return (
      <p className={box}>
        <b>Serve il tuo permesso.</b> Il browser sta chiedendo se questo sito può accedere ad altre app e servizi su questo dispositivo: scegli Consenti. Se il
        messaggio non si vede, ricarica la pagina.
      </p>
    );
  }
  if (permission === 'denied') {
    return (
      <p className={box}>
        <b>Permesso negato.</b> Apri le impostazioni del sito dall&apos;icona a sinistra dell&apos;indirizzo, consenti l&apos;accesso alle app di questo dispositivo e
        ricarica la pagina.
      </p>
    );
  }
  if (state !== 'offline') return null;
  return (
    <div className={box}>
      <p className="font-medium">Il browser non riesce a parlare con RFID_HUB su questo PC.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>Verifica che RFID_HUB sia avviato.</li>
        <li>In RFID_HUB, apri Siti e abbinamenti e aggiungi l&apos;indirizzo di questo sito.</li>
        <li>Usa Chrome o Edge.</li>
      </ul>
    </div>
  );
}
