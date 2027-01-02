'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { localPermission, RfidHub, type HubDevice, type HubState, type HubSummary, type HubTag } from '@/lib/rfidHub';

/**
 * Pagina di prova (fase 1 di RFID_HUB): verifica che il browser comandi il manager installato sul PC.
 * Non usa le API né il DB e non è nel menù.
 */

const STATE_LABEL: Record<HubState, string> = {
  connecting: 'Collegamento…',
  offline: 'Manager non raggiungibile',
  unpaired: 'Browser da abbinare',
  ready: 'Manager collegato',
};
const DEVICE_LABEL: Record<HubDevice['state'], string> = {
  disconnected: 'Disconnesso',
  connecting: 'Connessione…',
  connected: 'Connesso',
  reading: 'In lettura',
  error: 'Errore',
};

/** Parametri di partenza per marca: la fase 3 li prenderà dalla workstation. */
const SAMPLE: Record<string, object> = {
  SIMULATOR: { tags: 12, intervalMs: 50 },
  CAEN: { comPort: 'COM4', power: 50, q: 4, readCycle: 0, session: 'S0' },
  IMPINJ: { ip: '192.168.1.100', antennas: [{ port: 1, enabled: true, power: 30, rssiMin: -70 }], rfMode: 1000, searchMode: 2, session: 1, population: 200 },
  NORDICID: { connection: 'TCPIP', ip: '192.168.1.100', port: 4333, txLevel: 0, q: 4, session: 0, antenna: 0, antennaMask: 1 },
};

const button =
  'rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40';
const time = (v: string) => new Date(v).toLocaleTimeString('it-IT');

export default function RfidHubPage() {
  const hub = useRef<RfidHub | null>(null);
  const sessionRef = useRef('');
  const seqRef = useRef(0);
  const devRef = useRef('');
  const [state, setState] = useState<HubState>('connecting');
  const [devices, setDevices] = useState<Record<string, HubDevice>>({});
  const [dev, setDev] = useState('');
  const [tags, setTags] = useState<Map<string, HubTag>>(new Map());
  const [summary, setSummary] = useState<HubSummary | null>(null);
  const [code, setCode] = useState('');
  const [permission, setPermission] = useState('');
  const [driver, setDriver] = useState('SIMULATOR');
  const [settings, setSettings] = useState(JSON.stringify(SAMPLE.SIMULATOR));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const showTags = useCallback((s: HubSummary) => {
    sessionRef.current = s.session;
    seqRef.current = s.seq;
    setTags(new Map(s.tags.map((t) => [t.epc, t])));
  }, []);

  useEffect(() => {
    const h = new RfidHub({
      onState: (s) => {
        setState(s);
        if (s !== 'ready') setDevices({});
      },
      onDevice: (d) => {
        setDevices((prev) => ({ ...prev, [d.dev]: d }));
        setDev((cur) => (devRef.current = cur || d.dev));
      },
      onTags: (from, session, seq, list) => {
        if (from !== devRef.current) return;
        const fresh = session !== sessionRef.current;
        const expected = fresh ? 1 : seqRef.current + 1;
        sessionRef.current = session;
        seqRef.current = seq;
        setTags((prev) => {
          const next = fresh ? new Map<string, HubTag>() : new Map(prev);
          list.forEach((t) => next.set(t.epc, t));
          return next;
        });
        // Blocchi persi (es. dopo una riconnessione): si richiede la sessione completa
        if (seq > expected) h.getTags(from).then(showTags).catch(() => {});
      },
    });
    hub.current = h;
    h.open();
    return () => h.close();
  }, [showTags]);

  useEffect(() => {
    let status: PermissionStatus | null = null;
    const update = () => setPermission(status?.state ?? '');
    localPermission().then((s) => {
      status = s;
      update();
      s?.addEventListener('change', update);
    });
    return () => status?.removeEventListener('change', update);
  }, []);

  const device = devices[dev];
  const rows = useMemo(() => Array.from(tags.values()).sort((a, b) => a.first.localeCompare(b.first)), [tags]);
  const reads = rows.reduce((n, t) => n + t.count, 0);

  const run = async (label: string, action: (h: RfidHub) => Promise<string | void>) => {
    if (!hub.current) return;
    setBusy(true);
    setMessage(null);
    const started = performance.now();
    try {
      const text = await action(hub.current);
      setMessage({ ok: true, text: `${text || label + ' eseguito'} (${Math.round(performance.now() - started)} ms)` });
    } catch (e: any) {
      setMessage({ ok: false, text: `${label}: ${e.message}` });
    } finally {
      setBusy(false);
    }
  };

  const pick = (id: string) => {
    devRef.current = id;
    setDev(id);
    setTags(new Map());
    setSummary(null);
    sessionRef.current = '';
  };

  const st = device?.state;
  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">Prova RFID_HUB</h1>
        <span
          data-testid="hub-state"
          className={cn(
            'rounded-full px-3 py-1 text-xs font-semibold',
            state === 'ready' ? 'bg-emerald-100 text-emerald-800' : state === 'unpaired' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700',
          )}
        >
          {STATE_LABEL[state]}
        </span>
      </header>

      {state !== 'ready' && state !== 'unpaired' && permission === 'prompt' && (
        <p className="rounded-lg border border-border bg-card p-4 text-sm">
          <b>Serve il tuo permesso.</b> Il browser sta chiedendo se questo sito può accedere ad altre app e servizi su questo dispositivo: scegli Consenti. Se
          il messaggio non si vede, ricarica la pagina.
        </p>
      )}

      {state !== 'ready' && state !== 'unpaired' && permission === 'denied' && (
        <p className="rounded-lg border border-border bg-card p-4 text-sm">
          <b>Permesso negato.</b> Apri le impostazioni del sito dall&apos;icona a sinistra dell&apos;indirizzo, consenti l&apos;accesso alle app di questo dispositivo e
          ricarica la pagina.
        </p>
      )}

      {state === 'offline' && permission !== 'prompt' && permission !== 'denied' && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm">
          <p className="font-medium">Il browser non riesce a parlare con RFID_HUB su questo PC.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Verifica che RFID_HUB sia avviato.</li>
            <li>In RFID_HUB, apri Siti e abbinamenti e aggiungi l&apos;indirizzo di questo sito.</li>
            <li>Usa Chrome o Edge.</li>
          </ul>
        </div>
      )}

      {state === 'unpaired' && (
        <form
          className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run('Abbinamento', (h) => h.pair(code, /Edg\//.test(navigator.userAgent) ? 'Edge' : 'Chrome').then(() => 'Browser abbinato'));
          }}
        >
          <label className="text-sm">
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
          <button className={button} disabled={busy || code.length !== 6}>Abbina</button>
        </form>
      )}

      {state === 'ready' && (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={dev}
              onChange={(e) => pick(e.target.value)}
              aria-label="Reader"
              className="rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              {Object.values(devices).sort((a, b) => a.dev.localeCompare(b.dev)).map((d) => (
                <option key={d.dev} value={d.dev}>{d.dev} · {d.driver}</option>
              ))}
            </select>
            {device && (
              <span data-testid="device-state" className={cn('text-sm font-medium', st === 'error' && 'text-red-700')}>
                {DEVICE_LABEL[device.state]}
                {device.error && ` – ${device.error}`}
                {device.owner && ` · in uso da ${device.owner.name}`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={driver}
              onChange={(e) => {
                setDriver(e.target.value);
                setSettings(JSON.stringify(SAMPLE[e.target.value]));
              }}
              aria-label="Marca"
              className="rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              {Object.keys(SAMPLE).map((d) => <option key={d}>{d}</option>)}
            </select>
            <input
              value={settings}
              onChange={(e) => setSettings(e.target.value)}
              aria-label="Parametri (JSON)"
              spellCheck={false}
              className="min-w-64 flex-1 rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"
            />
            <button className={button} disabled={busy || !device || st === 'reading'} onClick={() => run('Setup', (h) => h.setup(dev, driver, JSON.parse(settings)).then((r) => (r.applied ? 'Setup scritto sul reader' : 'Setup salvato, sarà scritto al connect')))}>Setup</button>
            <button className={button} disabled={busy || !(st === 'disconnected' || st === 'error')} onClick={() => run('Connect', (h) => h.connect(dev).then((d) => `Connesso: ${d.reader?.model}`))}>Connect</button>
            <button className={button} disabled={busy || st !== 'connected'} onClick={() => run('Read start', async (h) => { setTags(new Map()); setSummary(null); await h.readStart(dev); })}>Read start</button>
            <button className={button} disabled={busy || st !== 'reading'} onClick={() => run('Read stop', async (h) => { const s = await h.readStop(dev); showTags(s); setSummary(s); })}>Read stop</button>
            <button className={button} disabled={busy || !(st === 'connected' || st === 'reading')} onClick={() => run('Disconnect', (h) => h.disconnect(dev).then(() => undefined))}>Disconnect</button>
          </div>
        </section>
      )}

      {message && (
        <p role="status" className={cn('rounded-lg px-4 py-2 text-sm', message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700')}>
          {message.text}
        </p>
      )}

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <p data-testid="counts" className="border-b border-border px-4 py-2 text-sm font-semibold">
          {rows.length} EPC unici · {reads} letture
          {summary && <span className="font-normal text-muted-foreground"> · riepilogo del manager: {summary.unique} EPC, {summary.reads} letture</span>}
        </p>
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>{['EPC', 'TID', 'Antenna', 'RSSI', 'Letture', 'Ultima'].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.epc} className="border-t border-border">
                  <td className="px-4 py-1.5 font-mono">{t.epc}</td>
                  <td className="px-4 py-1.5 font-mono">{t.tid ?? '—'}</td>
                  <td className="px-4 py-1.5">{t.ant ?? '—'}</td>
                  <td className="px-4 py-1.5">{t.rssi ?? '—'}</td>
                  <td className="px-4 py-1.5">{t.count}</td>
                  <td className="px-4 py-1.5">{time(t.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
