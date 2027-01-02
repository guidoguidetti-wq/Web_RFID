'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Info } from 'lucide-react';
import Modal from '@/components/Modal';
import OperationReaderBar, { bigButton, Counter } from '@/components/OperationReaderBar';
import { addReadTags, describe, getJson, type ReadTag } from '@/lib/tagLookup';
import { useOperationReader } from '@/lib/useOperationReader';

const dateTime = (v: string | null | undefined) => (v ? new Date(v).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'medium' }) : '—');
const named = (id: string | null, name: string | null) => (!id ? '—' : name && name !== id ? `${id} · ${name}` : id);

const LINKS: Record<string, string> = {
  item: 'Collegato a questo tag',
  movement: 'Indicato in un movimento di questo tag',
  product: 'Contiene questo prodotto',
};

function Data({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium break-words">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function productRows(product: any, labels: Record<string, string>): [string, React.ReactNode][] {
  const rows: [string, React.ReactNode][] = [['Codice prodotto', product.product_id]];
  for (const key of Object.keys(product)) {
    if (!/^fldd?\d\d$/.test(key)) continue;
    if (labels[key] || product[key]) rows.push([labels[key] || key, product[key]]); // senza etichetta solo se compilato
  }
  rows.push(['Creato il', dateTime(product.creation_date)]);
  return rows;
}

function Movements({ epc }: { epc: string }) {
  const [list, setList] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getJson(`/api/operations/tag?movements=1&epc=${encodeURIComponent(epc)}`).then(setList).catch((e) => setError(e.message));
  }, [epc]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!list) return <p className="text-sm text-muted-foreground">Caricamento…</p>;
  if (!list.length) return <p className="text-sm text-muted-foreground">Nessun movimento registrato per questo tag.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-muted-foreground">
          <tr>{['Data', 'Place', 'Zone', 'Utente', 'Reader', 'Riferimento', 'Note'].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((m) => (
            <tr key={m.id} className="align-top">
              <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{dateTime(m.at)}</td>
              <td className="py-2 pr-4">{named(m.place, m.place_name)}</td>
              <td className="py-2 pr-4">{named(m.zone, m.zone_name)}</td>
              <td className="py-2 pr-4">{m.user || '—'}</td>
              <td className="py-2 pr-4">{m.reader || '—'}</td>
              <td className="py-2 pr-4">{m.ref || '—'}</td>
              <td className="py-2">{m.notes || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Details({ epc, onClose }: { epc: string; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [movements, setMovements] = useState(false);
  useEffect(() => {
    getJson(`/api/operations/tag?epc=${encodeURIComponent(epc)}`).then(setData).catch((e) => setError(e.message));
  }, [epc]);

  return (
    <Modal title={`Tag ${epc}`} onClose={onClose}>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="text-sm text-muted-foreground">Caricamento…</p>}
      {data && (
        <div className="grid gap-6">
          <section className="grid gap-3">
            <h3 className="font-semibold">Prodotto</h3>
            {data.product ? (
              <div className="flex flex-col gap-5 sm:flex-row">
                {data.product.product_imageurl && (
                  <img src={data.product.product_imageurl} alt="" className="size-36 shrink-0 rounded-xl border border-border object-contain" />
                )}
                <div className="min-w-0 flex-1"><Data rows={productRows(data.product, data.labels)} /></div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {data.item.item_product_id ? `Il prodotto ${data.item.item_product_id} non è in anagrafica.` : 'Tag senza prodotto associato.'}
              </p>
            )}
          </section>

          <section className="grid gap-3 border-t border-border pt-5">
            <h3 className="font-semibold">Tag</h3>
            <Data
              rows={[
                ['Ultimo place', named(data.item.place_last, data.item.place_name)],
                ['Ultima zone', named(data.item.zone_last, data.item.zone_name)],
                ['Ultima lettura', dateTime(data.item.date_lastseen)],
                ['Censito il', dateTime(data.item.date_creation)],
                ['TID', data.item.tid],
                ['Lotto', data.item.lotto],
              ]}
            />
          </section>

          <section className="grid gap-3 border-t border-border pt-5">
            <h3 className="font-semibold">Work Order</h3>
            {data.workOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nessun work order associato.</p>
            ) : (
              <ul className="grid gap-2">
                {data.workOrders.map((w: any) => (
                  <li key={w.id} className="rounded-xl border border-border p-3 text-sm">
                    <p>
                      <b>{w.number}</b> {w.title} <span className="text-muted-foreground">({w.status})</span>
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {LINKS[w.link]}
                      {w.qta != null && ` · quantità ${w.qta}, codificati ${w.encoded ?? 0}`}
                      {w.attrs && ` · ${w.attrs}`}
                      {w.due && ` · scadenza ${new Date(w.due).toLocaleDateString('it-IT')}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid gap-3 border-t border-border pt-5">
            <button type="button" aria-expanded={movements} onClick={() => setMovements((v) => !v)} className={`${bigButton} w-fit`}>
              <ArrowLeftRight className="size-5" /> {movements ? 'Nascondi movimenti' : 'Movimenti'}
            </button>
            {movements && <Movements epc={epc} />}
          </section>
        </div>
      )}
    </Modal>
  );
}

/** Lettura di più tag e consultazione dei loro dati. Non registra nulla. */
export default function TagInfoPage() {
  const tagsRef = useRef<ReadTag[]>([]);
  const [tags, setTagsState] = useState<ReadTag[]>([]);
  const setTags = (t: ReadTag[]) => {
    tagsRef.current = t;
    setTagsState(t);
  };
  const [epc, setEpc] = useState<string | null>(null);
  const reader = useOperationReader(async (epcs) => setTags(await addReadTags(tagsRef.current, epcs)));
  const known = tags.filter((t) => t.info).length;

  return (
    <div className="grid gap-4 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">TAG Info</h1>
      <OperationReaderBar reader={reader} canClear={tags.length > 0} onClear={() => setTags([])} />
      <div className="grid grid-cols-3 gap-3">
        <Counter label="Tag letti" value={tags.length} />
        <Counter label="Censiti" value={known} />
        <Counter label="Non censiti" value={tags.length - known} />
      </div>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {tags.length === 0 && (
          <li className="p-8 text-center text-sm text-muted-foreground">
            {reader.phase === 'reading' ? 'In attesa di tag…' : 'Premi Start e avvicina i tag al reader.'}
          </li>
        )}
        {[...tags].sort((a, b) => Number(!!b.info) - Number(!!a.info)).map((t) => (
          <li key={t.epc} className="flex items-center gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-sm break-all">{t.epc}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {!t.info ? 'Non censito' : t.info.product ? [t.info.product, describe(t)].filter(Boolean).join(' · ') : 'Senza prodotto'}
              </p>
            </div>
            {t.info && (
              <button type="button" onClick={() => setEpc(t.epc)} className={bigButton}>
                <Info className="size-5" /> Dettagli
              </button>
            )}
          </li>
        ))}
      </ul>
      {epc && <Details epc={epc} onClose={() => setEpc(null)} />}
    </div>
  );
}
