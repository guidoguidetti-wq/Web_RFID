/** Tag letto: info = dati dell'item, null se non è censito in Items. */
export interface ReadTag {
  epc: string;
  info: {
    product: string | null;
    fld01: string | null;
    fld02: string | null;
    fld03: string | null;
    fldd01: string | null;
    place: string | null;
    zone: string | null;
  } | null;
}

export async function getJson<T = any>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined
    ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error(d?.error || `Errore del sito (${res.status})`);
  return d;
}

/** Aggiunge in coda all'elenco gli EPC nuovi, con i dati dell'item. */
export async function addReadTags(list: ReadTag[], epcs: string[]): Promise<ReadTag[]> {
  const have = new Set(list.map((t) => t.epc));
  const fresh = epcs.filter((e) => !have.has(e));
  if (!fresh.length) return list;
  const rows = await getJson<any[]>('/api/operations/lookup', { epcs: fresh });
  const found = new Map(rows.map(({ epc, ...info }) => [epc, info]));
  return [...list, ...fresh.map((epc) => ({ epc, info: found.get(epc) ?? null }))];
}

/** Dati del prodotto in una riga. */
export const describe = (t: ReadTag) =>
  [t.info?.fld01, t.info?.fld02, t.info?.fld03, t.info?.fldd01].filter(Boolean).join(' · ');
