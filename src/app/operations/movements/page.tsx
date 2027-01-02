'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import Modal from '@/components/Modal';
import OperationReaderBar, { bigButton, Counter } from '@/components/OperationReaderBar';
import { addReadTags, describe, getJson, type ReadTag } from '@/lib/tagLookup';
import { useOperationReader } from '@/lib/useOperationReader';
import { cn } from '@/lib/utils';

type Mode = 'free' | 'wo' | 'chk';
const MODES: { value: Mode; label: string }[] = [
  { value: 'free', label: 'Libero' },
  { value: 'wo', label: 'Da Work Order' },
  { value: 'chk', label: 'Da Checklist' },
];

interface Doc {
  kind: Mode;
  code: string;
  title: string | null;
  epcs: string[];
  rows: { sku: string; description: string | null; qta: number }[];
}

const field =
  'mt-1.5 block h-12 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50';

/** Confronta gli item letti, in ordine di lettura, con il documento. Senza documento sono tutti previsti. */
function compare(items: ReadTag[], doc: Doc | null) {
  const expected: ReadTag[] = [];
  const unexpected: ReadTag[] = [];
  const found = new Map<string, number>(); // previsti letti per SKU
  const epcs = new Set(doc?.epcs);
  const qta = new Map(doc?.rows.map((r) => [r.sku, r.qta]));
  for (const t of items) {
    let ok = !doc;
    if (doc && epcs.size) ok = epcs.has(t.epc);
    else if (doc && t.info?.product) {
      const n = found.get(t.info.product) ?? 0;
      ok = n < (qta.get(t.info.product) ?? 0); // oltre la quantità è inatteso
      if (ok) found.set(t.info.product, n + 1);
    }
    (ok ? expected : unexpected).push(t);
  }
  const total = doc ? (epcs.size || doc.rows.reduce((s, r) => s + r.qta, 0)) : 0;
  return { expected, unexpected, found, missing: doc ? total - expected.length : 0 };
}

/** Sposta gli item letti verso place/zone, con controllo facoltativo su work order o checklist. */
export default function MovementsPage() {
  const [places, setPlaces] = useState<any[]>([]);
  const [zones, setZones] = useState<any[]>([]);
  const [place, setPlace] = useState('');
  const [zone, setZone] = useState('');
  const [mode, setMode] = useState<Mode>('free');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<{ code: string; title: string | null }[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loading, setLoading] = useState(false);
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);

  const tagsRef = useRef<ReadTag[]>([]);
  const [tags, setTagsState] = useState<ReadTag[]>([]);
  const setTags = (t: ReadTag[]) => {
    tagsRef.current = t;
    setTagsState(t);
  };
  const reader = useOperationReader(async (epcs) => setTags(await addReadTags(tagsRef.current, epcs)));

  useEffect(() => {
    Promise.all([getJson('/api/places'), getJson('/api/zones')])
      .then(([p, z]) => {
        setPlaces(p);
        setZones(z);
      })
      .catch((e) => setMsg({ ok: false, text: `Place e zone non disponibili: ${e.message}` }));
  }, []);

  // Place e zone dell'utente, una volta sola: dopo vale la scelta dell'operatore
  const defaults = useRef(false);
  useEffect(() => {
    if (!reader.active || defaults.current) return;
    defaults.current = true;
    setPlace((v) => v || reader.active!.place || '');
    setZone((v) => v || reader.active!.zone || '');
  }, [reader.active]);

  useEffect(() => {
    setCodes([]);
    if (mode === 'free') return;
    let gone = false;
    getJson(`/api/encoding/document?list=1&kind=${mode}`).then((l) => !gone && setCodes(l)).catch(() => {});
    return () => {
      gone = true;
    };
  }, [mode]);

  /** Il riferimento segue il documento, se l'operatore non ne ha scritto uno suo. */
  const changeDoc = (next: Doc | null) => {
    setRef((v) => (!v || v === doc?.code ? next?.code ?? '' : v));
    setDoc(next);
  };

  const changeMode = (m: Mode) => {
    setMode(m);
    setCode('');
    changeDoc(null);
    setMsg(null);
  };

  const loadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setLoading(true);
    try {
      const d = await getJson<Doc>(`/api/operations/movements?kind=${mode}&code=${encodeURIComponent(code.trim())}`);
      setCode(d.code);
      changeDoc(d);
    } catch (err: any) {
      changeDoc(null);
      setMsg({ ok: false, text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const items = useMemo(() => tags.filter((t) => t.info), [tags]);
  const ignored = tags.length - items.length;
  const result = useMemo(() => compare(items, doc), [items, doc]);
  const { expected, unexpected, found, missing } = result;
  const unexpectedEpcs = useMemo(() => new Set(unexpected.map((t) => t.epc)), [unexpected]);

  const needsDoc = mode !== 'free' && !doc;
  const ready = !!place && !!zone && !needsDoc;

  /** Ferma la lettura, poi chiede quali item spostare. */
  const ask = async () => {
    setMsg(null);
    if (await reader.stop()) setAsking(true);
  };

  const confirm = async (list: ReadTag[]) => {
    setSending(true);
    setMsg(null);
    try {
      const w = reader.active?.workstation;
      const r = await getJson<{ moved: number }>('/api/operations/movements', {
        epcs: list.map((t) => t.epc), place, zone, ref, notes,
        reader: w ? w.w_description || `Workstation ${w.w_id}` : null,
      });
      await reader.clear(() => setTags([]));
      setCode('');
      setDoc(null);
      setRef('');
      setNotes('');
      setMsg({ ok: true, text: `Registrati ${r.moved} movimenti verso ${place} / ${zone}.` });
    } catch (e: any) {
      setMsg({ ok: false, text: `Movimento non confermato: ${e.message}. Le letture restano in elenco: prima di riprovare controlla in Movimenti che non sia già registrato.` });
    } finally {
      setSending(false);
      setAsking(false);
    }
  };

  const option = (id: string, name: string) => (name && name !== id ? `${id} · ${name}` : id);

  return (
    <div className="grid gap-4 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">MOVEMENTS</h1>

      <section className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo di movimento">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => mode !== m.value && changeMode(m.value)}
              className={cn(bigButton, mode === m.value && 'border-transparent bg-primary text-primary-foreground hover:bg-primary/85')}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode !== 'free' && (
          <form onSubmit={loadDoc} className="flex flex-wrap items-end gap-3">
            <label className="min-w-60 flex-1 text-sm font-medium">
              {mode === 'wo' ? 'Work Order' : 'Checklist'}
              <input
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (doc) changeDoc(null);
                }}
                list="movement-codes"
                autoComplete="off"
                placeholder="Scrivi o leggi il codice"
                className={field}
              />
              <datalist id="movement-codes">
                {codes.map((c) => <option key={c.code} value={c.code}>{c.title ?? ''}</option>)}
              </datalist>
            </label>
            <button className={bigButton} disabled={loading || !code.trim()}>
              <Search className="size-5" /> {loading ? 'Carico…' : 'Carica'}
            </button>
            {doc && (
              <p className="w-full text-sm">
                <b>{doc.code}</b> {doc.title} · controllo per {doc.epcs.length ? 'EPC' : 'SKU'}
              </p>
            )}
          </form>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Place di destinazione
            <select value={place} onChange={(e) => setPlace(e.target.value)} className={field}>
              <option value="">Seleziona…</option>
              {places.map((p) => <option key={p.place_id} value={p.place_id}>{option(p.place_id, p.place_name)}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            Zone di destinazione
            <select value={zone} onChange={(e) => setZone(e.target.value)} className={field}>
              <option value="">Seleziona…</option>
              {zones.map((z) => <option key={z.zone_id} value={z.zone_id}>{option(z.zone_id, z.zone_name)}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            Riferimento (documento o altro)
            <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={255} className={field} />
          </label>
          <label className="text-sm font-medium">
            Note
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />
          </label>
        </div>
      </section>

      <OperationReaderBar reader={reader} canStart={ready} canClear={tags.length > 0} onClear={() => setTags([])}>
        <button
          type="button"
          onClick={ask}
          disabled={!ready || !items.length || reader.phase === 'starting' || reader.phase === 'stopping'}
          className={cn(bigButton, 'border-transparent bg-primary text-primary-foreground hover:bg-primary/85')}
        >
          <Check className="size-5" /> Conferma
        </button>
      </OperationReaderBar>
      {needsDoc && <p className="text-sm text-muted-foreground">Carica {mode === 'wo' ? 'il work order' : 'la checklist'} per iniziare a leggere.</p>}
      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={cn('rounded-xl border p-3 text-sm', msg.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800')}
        >
          {msg.text}
        </p>
      )}

      <div className={cn('grid grid-cols-2 gap-3', doc && 'sm:grid-cols-4')}>
        {doc ? (
          <>
            <Counter label="Previsti" value={expected.length} className="bg-green-50 text-green-800" />
            <Counter label="Inattesi" value={unexpected.length} className="bg-yellow-50 text-yellow-800" />
            <Counter label="Mancanti" value={missing} className="bg-red-50 text-red-800" />
          </>
        ) : (
          <Counter label="Item letti" value={items.length} />
        )}
        <Counter label="Ignorati (non censiti)" value={ignored} />
      </div>

      {doc && doc.rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">SKU</th>
                <th className="px-4 py-2 font-medium">Descrizione</th>
                <th className="px-4 py-2 text-right font-medium">Letti / previsti</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {doc.rows.map((r) => {
                const n = found.get(r.sku) ?? 0;
                return (
                  <tr key={r.sku}>
                    <td className="px-4 py-2 font-mono">{r.sku}</td>
                    <td className="px-4 py-2">{r.description || '—'}</td>
                    <td className={cn('px-4 py-2 text-right font-semibold tabular-nums', n >= r.qta && 'text-green-700')}>{n} / {r.qta}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="text-muted-foreground">
            <tr>
              {['EPC', 'Prodotto', 'Descrizione', 'Ora si trova in', ...(doc ? ['Controllo'] : [])].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((t) => (
              <tr key={t.epc}>
                <td className="px-4 py-2 font-mono break-all">{t.epc}</td>
                <td className="px-4 py-2">{t.info!.product || '—'}</td>
                <td className="px-4 py-2">{describe(t) || '—'}</td>
                <td className="px-4 py-2 whitespace-nowrap">{t.info!.place || '—'} / {t.info!.zone || '—'}</td>
                {doc && (
                  <td className={cn('px-4 py-2 font-medium', unexpectedEpcs.has(t.epc) ? 'text-yellow-700' : 'text-green-700')}>
                    {unexpectedEpcs.has(t.epc) ? 'Inatteso' : 'Previsto'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <p className="p-8 text-center text-sm text-muted-foreground">{reader.phase === 'reading' ? 'In attesa di tag…' : 'Nessun item letto.'}</p>
        )}
      </div>

      {asking && (
        <Modal title="Confermi il movimento?" onClose={() => !sending && setAsking(false)}>
          <div className="grid gap-4">
            <p className="text-lg">
              Destinazione: <b>{place} / {zone}</b>
            </p>
            <ul className="text-sm">
              {doc && (
                <li>
                  {doc.kind === 'wo' ? 'Work Order' : 'Checklist'} {doc.code}: {expected.length} previsti, {unexpected.length} inattesi, {missing} mancanti
                </li>
              )}
              {!doc && <li>{items.length} item letti</li>}
              {ignored > 0 && <li>{ignored} tag non censiti, ignorati</li>}
              <li>Riferimento: {ref.trim() || '—'}</li>
              <li>Note: {notes.trim() || '—'}</li>
            </ul>
            <div className="flex flex-wrap gap-3">
              {expected.length > 0 && (
                <button type="button" disabled={sending} onClick={() => confirm(expected)} className={cn(bigButton, 'border-transparent bg-primary text-primary-foreground hover:bg-primary/85')}>
                  {unexpected.length ? `Solo previsti (${expected.length})` : `Sposta ${expected.length} item`}
                </button>
              )}
              {unexpected.length > 0 && (
                <button type="button" disabled={sending} onClick={() => confirm(items)} className={bigButton}>
                  {expected.length ? `Tutti (${items.length})` : `Sposta ${items.length} inattesi`}
                </button>
              )}
              <button type="button" disabled={sending} onClick={() => setAsking(false)} className={bigButton}>Annulla</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
