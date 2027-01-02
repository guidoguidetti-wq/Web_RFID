'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, X, Save, Cpu, Cable, Wifi } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsAdmin } from '@/lib/clientAuth';
import { hasChannel } from '@/lib/workstationReader';
import { HELP, InfoTip, NORDIC_MODELS, nordicModel, powerHint } from './fieldHelp';

type Row = Record<string, any>;

/** Reader riconosciuti e connessioni ammesse per ciascuno. */
const READERS = ['IMPINJ', 'CAEN', 'NORDICID'] as const;
type Reader = (typeof READERS)[number];
const CONNECTIONS: Record<Reader, { value: string; label: string }[]> = {
  IMPINJ: [{ value: 'TCPIP', label: 'TCP/IP' }],
  NORDICID: [{ value: 'TCPIP', label: 'TCP/IP' }, { value: 'SERIAL', label: 'Serial' }],
  CAEN: [{ value: 'SERIAL', label: 'Serial' }],
};

const isReader = (v: any): v is Reader => (READERS as readonly string[]).includes(v);
const connLabel = (v: string | null) =>
  v === 'TCPIP' ? 'TCP/IP' : v === 'SERIAL' ? 'Serial' : v || '—';

const DEFAULTS: Row = {
  w_description: '',
  w_reader: 'IMPINJ',
  w_connection: 'TCPIP',
  w_active: true,
  w_job_polling_interval: 1500,
  w_epcfilter_enabled: false,
  w_cae_readerpower: 300, w_cae_readerqvalue: 4, w_cae_readerreadcycle: 0, w_cae_readersession: 'S0',
  w_imp_ant1: true, w_imp_ant2: true, w_imp_ant3: true, w_imp_ant4: true,
  w_imp_ant1_power: 30, w_imp_ant2_power: 30, w_imp_ant3_power: 30, w_imp_ant4_power: 30,
  w_imp_ant1_rssi: -70, w_imp_ant2_rssi: -70, w_imp_ant3_rssi: -70, w_imp_ant4_rssi: -70,
  w_imp_suppression: false, w_imp_population: 200,
};

/** Stringa endpoint per la lista (IP:porta o COM). */
function endpoint(w: Row) {
  const serial = w.w_connection === 'SERIAL';
  switch (w.w_reader) {
    case 'IMPINJ': return serial ? w.w_imp_comport : w.w_imp_ip;
    case 'CAEN': return w.w_cae_comport;
    default:
      if (String(w.w_reader || '').toUpperCase().startsWith('NORDIC')) {
        return serial ? w.w_nor_comport || w.w_nor_usb_path : [w.w_nor_ip, w.w_nor_port].filter(Boolean).join(':');
      }
      return w.w_imp_ip || w.w_cae_comport || w.w_nor_ip;
  }
}

/* ---------- campi del form ---------- */

const inputCls =
  'h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/** Campo del form: etichetta, "i" con la spiegazione (HELP[info]) e valore calcolato opzionale (es. dBm ↔ mW). */
function Field({ label, children, className, info, hint }: { label: string; children: React.ReactNode; className?: string; info?: string; hint?: string | null }) {
  const help = info ? HELP[info] : undefined;
  return (
    <div className={cn('grid content-start gap-1', className)}>
      <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {label}
        {help && <InfoTip title={help.title}>{help.body}</InfoTip>}
      </span>
      {children}
      {hint && <span className="text-[11px] text-primary tabular-nums">{hint}</span>}
    </div>
  );
}

/** Casella con etichetta e "i". */
function Check({ label, info, input, className }: { label: string; info?: string; input: React.InputHTMLAttributes<HTMLInputElement>; className?: string }) {
  const help = info ? HELP[info] : undefined;
  return (
    <span className={cn('flex items-center gap-2 text-sm', className)}>
      <label className="flex items-center gap-2">
        <input {...input} /> {label}
      </label>
      {help && <InfoTip title={help.title}>{help.body}</InfoTip>}
    </span>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-border p-4">
      <legend className="flex items-center gap-1.5 px-1.5 text-sm font-semibold">
        {Icon && <Icon className="size-4 text-primary" />} {title}
      </legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{children}</div>
    </fieldset>
  );
}

export default function WorkstationsPage() {
  const isAdmin = useIsAdmin();
  const [rows, setRows] = useState<Row[]>([]);
  const [places, setPlaces] = useState<Row[]>([]);
  const [zones, setZones] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [w, p, z] = await Promise.all([fetch('/api/workstations'), fetch('/api/places'), fetch('/api/zones')]);
      if (w.ok) setRows(await w.json());
      if (p.ok) setPlaces(await p.json());
      if (z.ok) setZones(await z.json());
    } catch (e) {
      console.error('Load workstations error', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const isNew = editing != null && editing.w_id == null;
  const reader: Reader | null = editing && isReader(editing.w_reader) ? editing.w_reader : null;
  const serial = editing?.w_connection === 'SERIAL';
  const channelReady = rows.some(hasChannel); // colonna w_channel presente nel DB
  const tcp = editing?.w_connection === 'TCPIP';

  const set = (key: string, value: any) => setEditing((prev) => (prev ? { ...prev, [key]: value } : prev));
  const num = (key: string) => ({
    type: 'number',
    className: inputCls,
    value: editing?.[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value === '' ? null : e.target.value),
  });
  const txt = (key: string, placeholder?: string) => ({
    type: 'text',
    className: inputCls,
    placeholder,
    value: editing?.[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
  });
  const chk = (key: string) => ({
    type: 'checkbox',
    className: 'size-4 accent-[var(--primary)]',
    checked: !!editing?.[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.checked),
  });

  const changeReader = (value: string) => {
    setEditing((prev) => {
      if (!prev) return prev;
      const next: Row = { ...prev, w_reader: value };
      if (isReader(value) && !CONNECTIONS[value].some((c) => c.value === prev.w_connection)) {
        next.w_connection = CONNECTIONS[value][0].value;
      }
      return next;
    });
  };

  const zoneOptions = useMemo(() => {
    const loc = editing?.w_location;
    const filtered = zones.filter((z) => !loc || !z.zone_def_place || z.zone_def_place === loc);
    return filtered;
  }, [zones, editing?.w_location]);

  const save = async () => {
    if (!editing) return;
    if (!editing.w_description?.trim()) { alert('Inserire una descrizione'); return; }
    const poll = Number(editing.w_job_polling_interval);
    if (!Number.isInteger(poll) || poll < 100 || poll > 60000) { alert('Job polling interval: inserire un valore intero tra 100 e 60000 ms'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/workstations', {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || 'Errore nel salvataggio'); return; }
      setEditing(null);
      load();
    } catch {
      alert('Errore di connessione');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (w: Row) => {
    if (!confirm(`Eliminare la workstation "${w.w_description}"?\nGli utenti che la usano come default resteranno senza workstation.`)) return;
    const res = await fetch(`/api/workstations?id=${w.w_id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) { alert(data.error || 'Errore'); return; }
    load();
  };

  const toggleActive = async (w: Row) => {
    await fetch('/api/workstations', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ w_id: w.w_id, w_active: !w.w_active }),
    });
    load();
  };

  // Valori presenti nel DB ma non standard: restano visibili nella combo
  const legacyReader = editing && editing.w_reader && !isReader(editing.w_reader) ? editing.w_reader : null;
  const allowedConn = reader ? CONNECTIONS[reader] : [{ value: 'TCPIP', label: 'TCP/IP' }, { value: 'SERIAL', label: 'Serial' }];
  const legacyConn = editing && editing.w_connection && !allowedConn.some((c) => c.value === editing.w_connection) ? editing.w_connection : null;
  const legacyPlace = editing?.w_location && !places.some((p) => p.place_id === editing.w_location) ? editing.w_location : null;
  const legacyZone = editing?.w_zone && !zoneOptions.some((z) => z.zone_id === editing.w_zone) ? editing.w_zone : null;

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Settings</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Workstations</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Postazioni di lettura e configurazione dei reader RFID (IMPINJ, CAEN, NORDICID).</p>
        </div>
        <button
          onClick={() => setEditing({ ...DEFAULTS })}
          className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/85"
        >
          <Plus className="size-4" /> Nuova workstation
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Descrizione</th>
                <th className="px-4 py-3 font-medium">Reader</th>
                <th className="px-4 py-3 font-medium">Connessione</th>
                <th className="px-4 py-3 font-medium">Indirizzo / Porta</th>
                <th className="px-4 py-3 font-medium">Place / Zone</th>
                <th className="px-4 py-3 text-right font-medium">Polling</th>
                <th className="px-4 py-3 font-medium">Attiva</th>
                <th className="px-4 py-3 text-right font-medium">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((w) => (
                <tr key={w.w_id} className="hover:bg-muted/50">
                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{w.w_id}</td>
                  <td className="px-4 py-2.5 font-medium">{w.w_description}</td>
                  <td className="px-4 py-2.5">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', isReader(w.w_reader) ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground')}>
                      {w.w_reader || '—'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{connLabel(w.w_connection)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{endpoint(w) || '—'}</td>
                  <td className="px-4 py-2.5">{[w.w_location, w.w_zone].filter(Boolean).join(' / ') || '—'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{w.w_job_polling_interval != null ? `${w.w_job_polling_interval} ms` : '—'}</td>
                  <td className="px-4 py-2.5">
                    <button
                      onClick={() => toggleActive(w)}
                      role="switch"
                      aria-checked={!!w.w_active}
                      title={w.w_active ? 'Disattiva' : 'Attiva'}
                      className={cn('relative h-5 w-9 rounded-full transition-colors', w.w_active ? 'bg-primary' : 'bg-muted')}
                    >
                      <span className={cn('absolute top-0.5 size-4 rounded-full bg-card shadow transition-all', w.w_active ? 'left-[18px]' : 'left-0.5')} />
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      <button onClick={() => setEditing({ ...w })} title="Modifica" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                        <Pencil className="size-4" />
                      </button>
                      {isAdmin && (
                        <button onClick={() => remove(w)} title="Elimina" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive">
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && <p className="p-8 text-center text-sm text-muted-foreground">Caricamento…</p>}
        {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Nessuna workstation configurata.</p>}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2 className="text-lg font-semibold">{isNew ? 'Nuova workstation' : `Workstation #${editing.w_id}`}</h2>
              <button onClick={() => setEditing(null)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted">
                <X className="size-5" />
              </button>
            </div>

            <div className="grid flex-1 gap-4 overflow-y-auto p-5">
              <Section title="Generale" icon={Cpu}>
                <Field info="w_description" label="Descrizione" className="col-span-2">
                  <input {...txt('w_description')} />
                </Field>
                <Field info="w_reader" label="Reader">
                  <select className={inputCls} value={editing.w_reader ?? ''} onChange={(e) => changeReader(e.target.value)}>
                    {legacyReader && <option value={legacyReader}>{legacyReader} (non standard)</option>}
                    {READERS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </Field>
                <Field info="w_connection" label="Connessione">
                  <select className={inputCls} value={editing.w_connection ?? ''} onChange={(e) => set('w_connection', e.target.value)}>
                    {legacyConn && <option value={legacyConn}>{legacyConn} (non standard)</option>}
                    {allowedConn.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </Field>
                {channelReady && (
                  <Field info="w_channel" label="Manager">
                    <select className={inputCls} value={editing.w_channel ?? 'db'} onChange={(e) => set('w_channel', e.target.value)}>
                      <option value="db">RFID_Manager (DB)</option>
                      <option value="local">RFID_HUB (locale)</option>
                    </select>
                  </Field>
                )}
                <Field info="w_location" label="Place">
                  <select
                    className={inputCls}
                    value={editing.w_location ?? ''}
                    onChange={(e) => setEditing((p) => (p ? { ...p, w_location: e.target.value || null, w_zone: null } : p))}
                  >
                    <option value="">— Nessuno —</option>
                    {legacyPlace && <option value={legacyPlace}>{legacyPlace} (non in anagrafica)</option>}
                    {places.map((p) => <option key={p.place_id} value={p.place_id}>{p.place_name || p.place_id}</option>)}
                  </select>
                </Field>
                <Field info="w_zone" label="Zone">
                  <select className={inputCls} value={editing.w_zone ?? ''} onChange={(e) => set('w_zone', e.target.value || null)}>
                    <option value="">— Nessuna —</option>
                    {legacyZone && <option value={legacyZone}>{legacyZone} (non in anagrafica)</option>}
                    {zoneOptions.map((z) => <option key={z.zone_id} value={z.zone_id}>{z.zone_name || z.zone_id}</option>)}
                  </select>
                </Field>
                <Field info="w_job_polling_interval" label="Job polling interval (ms)">
                  <input {...num('w_job_polling_interval')} min={100} max={60000} step={100} />
                </Field>
                <Check label="Attiva" info="w_active" input={chk('w_active')} className="self-end pb-2" />
              </Section>

              {reader === 'IMPINJ' && (
                <>
                  <Section title={tcp ? 'Connessione TCP/IP' : 'Connessione Serial'} icon={tcp ? Wifi : Cable}>
                    {tcp && <Field info="w_imp_ip" label="Indirizzo IP" className="col-span-2"><input {...txt('w_imp_ip', '192.168.0.100')} /></Field>}
                    {serial && <Field info="w_imp_comport" label="Porta COM" className="col-span-2"><input {...txt('w_imp_comport', 'COM3')} /></Field>}
                  </Section>
                  <Section title="Antenne IMPINJ">
                    {[1, 2, 3, 4].map((n) => (
                      <div key={n} className="grid gap-2 rounded-lg bg-muted/50 p-3">
                        <Check label={`Antenna ${n}`} info="imp_ant" input={chk(`w_imp_ant${n}`)} className="font-medium" />
                        <Field info="imp_power" label="Potenza (dBm)" hint={powerHint('impinj-dbm', editing[`w_imp_ant${n}_power`])}>
                          <input {...num(`w_imp_ant${n}_power`)} min={10} max={33} />
                        </Field>
                        <Field info="imp_rssi" label="RSSI min (dBm)"><input {...num(`w_imp_ant${n}_rssi`)} max={0} /></Field>
                      </div>
                    ))}
                  </Section>
                  <Section title="Parametri IMPINJ">
                    <Field info="w_imp_rfmode" label="RF Mode"><input {...txt('w_imp_rfmode')} /></Field>
                    <Field info="w_imp_searchmode" label="Search Mode"><input {...txt('w_imp_searchmode')} /></Field>
                    <Field info="w_imp_session" label="Session"><input {...txt('w_imp_session')} /></Field>
                    <Field info="w_imp_population" label="Population"><input {...num('w_imp_population')} /></Field>
                    <Check label="Suppression" info="w_imp_suppression" input={chk('w_imp_suppression')} />
                  </Section>
                </>
              )}

              {reader === 'CAEN' && (
                <Section title="Connessione Serial e parametri CAEN" icon={Cable}>
                  <Field info="w_cae_comport" label="Porta COM"><input {...txt('w_cae_comport', 'COM3')} /></Field>
                  <Field info="w_cae_readerpower" label="Potenza (mW)" hint={powerHint('caen-mw', editing.w_cae_readerpower)}><input {...num('w_cae_readerpower')} min={1} /></Field>
                  <Field info="w_cae_readerqvalue" label="Q Value"><input {...num('w_cae_readerqvalue')} /></Field>
                  <Field info="w_cae_readerreadcycle" label="Read Cycle"><input {...num('w_cae_readerreadcycle')} /></Field>
                  <Field info="w_cae_readersession" label="Session">
                    <select className={inputCls} value={editing.w_cae_readersession ?? ''} onChange={(e) => set('w_cae_readersession', e.target.value)}>
                      {editing.w_cae_readersession && !['S0', 'S1', 'S2', 'S3'].includes(editing.w_cae_readersession) && (
                        <option value={editing.w_cae_readersession}>{editing.w_cae_readersession}</option>
                      )}
                      {['S0', 'S1', 'S2', 'S3'].map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </Field>
                </Section>
              )}

              {reader === 'NORDICID' && (
                <>
                  <Section title={tcp ? 'Connessione TCP/IP' : 'Connessione Serial'} icon={tcp ? Wifi : Cable}>
                    {tcp && (
                      <>
                        <Field info="w_nor_ip" label="Indirizzo IP" className="col-span-2"><input {...txt('w_nor_ip', '192.168.1.100')} /></Field>
                        <Field info="w_nor_port" label="Porta"><input {...num('w_nor_port')} /></Field>
                      </>
                    )}
                    {serial && (
                      <>
                        <Field info="w_nor_comport" label="Porta COM"><input {...txt('w_nor_comport', 'COM3')} /></Field>
                        <Field info="w_nor_usb_path" label="USB path" className="col-span-2"><input {...txt('w_nor_usb_path')} /></Field>
                      </>
                    )}
                    <Field info="w_nor_connection_type" label="Tipo connessione driver"><input {...txt('w_nor_connection_type')} /></Field>
                  </Section>
                  <Section title="Parametri NORDICID">
                    <Field info="w_nor_model" label="Modello">
                      <select className={inputCls} value={nordicModel(editing.w_nor_model).value} onChange={(e) => set('w_nor_model', e.target.value)}>
                        {NORDIC_MODELS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </Field>
                    <Field info="w_nor_txlevel" label="TX Level (0 = max)" hint={powerHint('nordic-level', editing.w_nor_txlevel, editing.w_nor_model)}>
                      <input {...num('w_nor_txlevel')} min={0} max={19} />
                    </Field>
                    <Field info="w_nor_q" label="Q"><input {...num('w_nor_q')} /></Field>
                    <Field info="w_nor_session" label="Session"><input {...num('w_nor_session')} /></Field>
                    <Field info="w_nor_rounds" label="Rounds"><input {...num('w_nor_rounds')} /></Field>
                    <Field info="w_nor_target" label="Target"><input {...num('w_nor_target')} /></Field>
                    <Field info="w_nor_selected_antenna" label="Antenna selezionata"><input {...num('w_nor_selected_antenna')} /></Field>
                    <Field info="w_nor_antenna_mask" label="Antenna mask"><input {...num('w_nor_antenna_mask')} /></Field>
                    <Field info="w_nor_link_freq" label="Link freq"><input {...num('w_nor_link_freq')} /></Field>
                    <Field info="w_nor_rx_decoding" label="RX decoding"><input {...num('w_nor_rx_decoding')} /></Field>
                    <Field info="w_nor_tx_modulation" label="TX modulation"><input {...num('w_nor_tx_modulation')} /></Field>
                    <Field info="w_nor_rssimin" label="RSSI min"><input {...num('w_nor_rssimin')} /></Field>
                    <Field info="w_nor_rssimax" label="RSSI max"><input {...num('w_nor_rssimax')} /></Field>
                  </Section>
                </>
              )}

              {!reader && (
                <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                  Il reader &quot;{editing.w_reader}&quot; non è tra quelli riconosciuti: selezionare IMPINJ, CAEN o NORDICID per configurarne i parametri.
                </p>
              )}

              <Section title="Filtro EPC">
                <Check label="Abilitato" info="w_epcfilter_enabled" input={chk('w_epcfilter_enabled')} className="self-end pb-2" />
                <Field info="w_epcfilter_prefix" label="Prefisso EPC" className="col-span-2"><input {...txt('w_epcfilter_prefix')} disabled={!editing.w_epcfilter_enabled} /></Field>
              </Section>
            </div>

            <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
              <button onClick={() => setEditing(null)} className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
                Annulla
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
              >
                <Save className="size-4" /> Salva
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
