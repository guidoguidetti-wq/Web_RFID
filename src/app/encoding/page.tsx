'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, ClipboardList, Eraser, Loader2, Package, Play, Radio, Save, Search, Square, Wrench, X, XCircle } from 'lucide-react';
import CameraScanner from '@/components/CameraScanner';
import HubNotice from '@/components/HubNotice';
import type { HubState, HubTag } from '@/lib/rfidHub';
import { useLocalReader } from '@/lib/useLocalReader';
import { cn } from '@/lib/utils';
import { changeActiveWorkstation, WS_CHANGED_EVENT, WS_REQUEST_EVENT, type ActiveWsState } from '@/lib/workstationEvents';
import { deviceId, hasChannel, readerSetup, setLocalTrial, usesLocalManager } from '@/lib/workstationReader';

const AUTOSTART_KEY = 'rfid_encoding_autostart';
const TAB_KEY = 'rfid_encoding_tab';
const POLL_EXTRA_MS = 150; // margine aggiunto a w_job_polling_interval
const JOB_TIMEOUT_MS = 30000;
const STABLE_ROUNDS = 2; // Autostart: giri consecutivi con un solo tag prima del CONFIRM automatico
const LOCAL_TICK_MS = 250; // manager locale: i tag arrivano da soli, il giro serve solo ai controlli
const LOCAL_STABLE_ROUNDS = 6;
const WRITE_TIMEOUT_MS = 60000; // WRITE: connessione, lettura, scrittura e verifica del tag

/** Encoding Type (configurations.Encoding_Type): 0 = Associazione, 1 = SGTIN-96 WRITE */
type EncodingType = 0 | 1;
const ENCODING_TYPES: { value: EncodingType; label: string }[] = [
  { value: 0, label: 'Associazione' },
  { value: 1, label: 'SGTIN-96 WRITE' },
];
/** Schede: encoding da prodotto (codice digitato), da righe di un Work Order o di una Checklist. */
type Mode = 'product' | 'wo' | 'chk';
const TABS: { value: Mode; label: string; icon: typeof Package }[] = [
  { value: 'product', label: 'Encoding da Prodotto', icon: Package },
  { value: 'wo', label: 'Encoding da Work Order', icon: Wrench },
  { value: 'chk', label: 'Encoding da Checklist', icon: ClipboardList },
];
interface DocRow {
  row_id: number;
  sku: string;
  description: string | null;
  qta: number;
  encoded: number;
  attr1: string | null;
  attr2: string | null;
  attr3: string | null;
  known: boolean;
}
interface Doc {
  kind: 'wo' | 'chk';
  id: number;
  code: string;
  title: string | null;
  status: string | null;
  rows: DocRow[];
}
interface JobResult {
  response: number;
  text: string | null;
}
interface WriteResult {
  jobId: number | null; // null = manager locale, nessun job
  productId: string;
  response: number;
  text: string | null;
}

interface Workstation {
  w_id: number;
  w_description: string;
  w_reader: string | null;
  w_connection: string | null;
  w_active: boolean | null;
  w_job_polling_interval: number | null;
  w_channel?: 'db' | 'local'; // assente finché non si esegue la migrazione
  w_cae_readersession?: string | null;
}
interface Ctx {
  user: { usr_id: number; usr_name: string; usr_def_place: string | null; usr_def_zone: string | null; usr_def_work: number | null };
  workstation: Workstation | null;
  encodingType?: EncodingType;
}
interface Product {
  product_id: string;
  fields: { field: string; label: string; value: string }[];
  itemsCount: number;
}
interface Read {
  im_id: number;
  im_epc: string;
  im_tid: string | null;
  im_rssi: string | number | null;
  im_timestamp: string;
  current_product: string | null | undefined; // undefined = associazione non ancora verificata (manager locale)
  written?: boolean; // EPC scritto con WRITE SGTIN-96
  previous_epc?: string | null; // EPC del tag prima della scrittura
}
type Phase = 'idle' | 'starting' | 'reading' | 'stopping' | 'saving';
const HUB_LABEL: Record<HubState, string> = {
  connecting: 'collegamento…',
  offline: 'non raggiungibile',
  unpaired: 'da abbinare',
  ready: 'collegato',
};
type Msg = { kind: 'ok' | 'error' | 'info'; text: string } | null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const readsUrl = (c: Ctx) => `/api/encoding/reads?wsId=${c.workstation!.w_id}&userId=${c.user.usr_id}`;

/** Segnale sonoro: due toni brevi crescenti (ok) o due toni gravi (errore). */
function beep(tones: number[] = [880, 1320]) {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    const ac = new AC();
    tones.forEach((freq, i) => {
      const t = ac.currentTime + i * 0.16;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.15);
    });
    setTimeout(() => ac.close(), 600);
  } catch {
    /* audio non disponibile */
  }
}
const beepOk = () => beep([880, 1320]);
const beepKo = () => beep([330, 220]);

/** EPC scritto da RFID_Manager, dal testo di risposta del WRITE ("… SGTIN-96 <EPC> (GTIN …"). */
const writtenEpc = (text: string | null) => text?.match(/SGTIN-96\s+([0-9A-F]{24})\b/i)?.[1]?.toUpperCase() ?? null;
/** EPC del tag prima della scrittura ("… previous EPC <EPC>"). */
const previousEpc = (text: string | null) => text?.match(/previous EPC\s+([0-9A-F]+)/i)?.[1]?.toUpperCase() ?? null;

export default function EncodingPage() {
  const [userId, setUserId] = useState<number | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [ctxError, setCtxError] = useState<string | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [code, setCode] = useState('');
  const [product, setProduct] = useState<Product | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [reads, setReads] = useState<Read[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [step, setStep] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [scanning, setScanning] = useState(false);
  const [workstations, setWorkstations] = useState<Workstation[]>([]);
  const [picker, setPicker] = useState<string | null>(null); // testo per la selezione da codice parziale
  const [encodingType, setEncodingType] = useState<EncodingType>(0);
  const [writeResult, setWriteResult] = useState<WriteResult | null>(null);
  const [mode, setMode] = useState<Mode>('product');
  const [docCode, setDocCode] = useState('');
  const [doc, setDoc] = useState<Doc | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docList, setDocList] = useState<{ code: string; title: string | null }[]>([]);
  const [selRow, setSelRow] = useState<number | null>(null);

  const codeRef = useRef<HTMLInputElement>(null);
  const phaseRef = useRef<Phase>('idle');
  const connectedRef = useRef(false);
  const readsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctxRef = useRef<Ctx | null>(null);
  const productRef = useRef<Product | null>(null);
  const readsRef = useRef<Read[]>([]);
  const autostartRef = useRef(false);
  const singleStableRef = useRef(0); // giri di polling consecutivi con un solo tag letto
  const autoConfirmRef = useRef<() => void>(() => {});
  const lookingUpRef = useRef(false);
  const encodingTypeRef = useRef<EncodingType>(0);
  const modeRef = useRef<Mode>('product');
  const selRowRef = useRef<number | null>(null);
  const docCodeRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<Doc | null>(null);

  useEffect(() => { productRef.current = product; }, [product]);
  useEffect(() => { readsRef.current = reads; }, [reads]);
  useEffect(() => { autostartRef.current = autostart; }, [autostart]);
  useEffect(() => { encodingTypeRef.current = encodingType; }, [encodingType]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { docRef.current = doc; }, [doc]);
  useEffect(() => { selRowRef.current = selRow; }, [selRow]);

  const ws = ctx?.workstation ?? null;
  // Canale: RFID_HUB sul PC (local) oppure RFID_Manager tramite jobs e items_manager
  const [, refreshChannel] = useState(0);
  const local = usesLocalManager(ws);
  const interval = local ? LOCAL_TICK_MS : (ws?.w_job_polling_interval || 1500) + POLL_EXTRA_MS;
  const isLocal = () => usesLocalManager(ctxRef.current?.workstation);

  const setPhaseBoth = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  // ─── Manager locale (RFID_HUB) ────────────────────────────────────────────
  const localTagsRef = useRef<HubTag[]>([]);
  const knownRef = useRef(new Map<string, string | null>()); // EPC → prodotto già associato

  const showLocalReads = useCallback(() => {
    const rows: Read[] = localTagsRef.current.map((t, i) => ({
      im_id: i + 1,
      im_epc: t.epc,
      im_tid: t.tid ?? null,
      im_rssi: t.rssi ?? null,
      im_timestamp: t.first,
      current_product: knownRef.current.get(t.epc),
    }));
    readsRef.current = rows;
    setReads(rows);
  }, []);

  const reader = useLocalReader(local, ws ? deviceId(ws.w_id) : null, {
    onTags: (tags) => {
      localTagsRef.current = tags;
      showLocalReads();
    },
    onLost: (reason) => {
      stopReadsPolling();
      connectedRef.current = false;
      setPhaseBoth('idle');
      setMsg({ kind: 'error', text: `Lettura interrotta: ${reason}. I tag già letti restano in elenco.` });
    },
  });

  /** Cerca in Items il prodotto degli EPC appena letti. */
  const checkKnown = async () => {
    const epcs = localTagsRef.current.map((t) => t.epc).filter((e) => !knownRef.current.has(e));
    if (!epcs.length) return;
    const res = await fetch('/api/encoding/known', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epcs }),
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Errore verifica EPC');
    epcs.forEach((e) => knownRef.current.set(e, d[e] ?? null));
    showLocalReads();
  };

  /** Parametri aggiornati della workstation attiva. */
  const localSetup = async () => {
    const id = ctxRef.current!.workstation!.w_id;
    setStep('Parametri…');
    const res = await fetch('/api/workstations', { cache: 'no-store' });
    const list = await res.json();
    const row = Array.isArray(list) ? list.find((w) => w.w_id === id) : null;
    if (!row) throw new Error(list?.error || `Workstation ${id} non trovata`);
    return readerSetup(row);
  };

  const startLocal = async () => reader.start(await localSetup(), setStep);

  /** WRITE con il manager locale: il sito assegna seriale ed EPC, il manager scrive e verifica. Non genera eccezioni. */
  const writeLocal = async (productId: string) => {
    const sgtin = async (reserve: boolean) => {
      const res = await fetch('/api/encoding/sgtin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, userId: ctxRef.current!.user.usr_id, reserve }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Errore calcolo EPC');
      return d as { epc: string; gtin: string; serial: number };
    };
    try {
      await sgtin(false); // prodotto codificabile? Prima di toccare il reader
      let code = { epc: '', gtin: '', serial: 0 };
      const w = await reader.write(await localSetup(), async () => (code = await sgtin(true)).epc, setStep);
      return {
        jobId: null, response: 1, epc: w.epc, previous: w.previous, tid: w.tid ?? null,
        text: `SGTIN-96 ${w.epc} (GTIN ${code.gtin}, serial ${code.serial}) - previous EPC ${w.previous}`,
      };
    } catch (e: any) {
      return { jobId: null, response: 2, epc: null, previous: null, tid: null, text: e.message as string };
    }
  };

  const writeJob = async (productId: string) => {
    const r = await runJobFull('WRITE', productId, WRITE_TIMEOUT_MS);
    return { ...r, epc: writtenEpc(r.text), previous: previousEpc(r.text), tid: null };
  };

  const toggleLocalTrial = () => {
    if (!ws || phaseRef.current !== 'idle' || connectedRef.current) return;
    setLocalTrial(ws.w_id, !local);
    localTagsRef.current = [];
    readsRef.current = [];
    setReads([]);
    setMsg(null);
    refreshChannel((n) => n + 1);
  };

  // ─── Avvio: utente, workstation, autostart ────────────────────────────────
  useEffect(() => {
    setAutostart(localStorage.getItem(AUTOSTART_KEY) === '1');
    const t = localStorage.getItem(TAB_KEY);
    if (t === 'wo' || t === 'chk') {
      setMode(t);
      modeRef.current = t;
    }
    try {
      const u = JSON.parse(localStorage.getItem('user') || 'null');
      if (u?.id != null) setUserId(Number(u.id));
      else setCtxError('Utente non identificato: effettua di nuovo il login.');
    } catch {
      setCtxError('Utente non identificato: effettua di nuovo il login.');
    }
  }, []);

  useEffect(() => {
    if (userId == null) return;
    Promise.all([
      fetch(`/api/encoding/context?userId=${userId}`).then((r) => r.json()),
      fetch('/api/workstations').then((r) => r.json()).catch(() => []),
    ])
      .then(([d, list]) => {
        if (d.error) throw new Error(d.error);
        const all: Workstation[] = Array.isArray(list) ? list : [];
        setWorkstations(all);
        // Workstation attiva dell'utente (configurations.DefaultWorkstationId), la stessa della barra laterale
        const next: Ctx = d;
        setCtx(next);
        ctxRef.current = next;
        const et: EncodingType = d.encodingType === 1 ? 1 : 0;
        setEncodingType(et);
        encodingTypeRef.current = et;
        if (!next.workstation) setCtxError('Nessuna workstation attiva per l\'utente: selezionala in alto a destra o in basso a sinistra.');
      })
      .catch((e) => setCtxError(e.message));
  }, [userId]);

  /** Applica la workstation attiva (scelta qui o nella barra laterale). */
  const applyWorkstation = useCallback((id: number | null, list?: Workstation[]) => {
    const c = ctxRef.current;
    if (!c) return;
    const w = (list ?? workstations).find((x) => x.w_id === id) ?? null;
    const next = { ...c, user: { ...c.user, usr_def_work: id }, workstation: w };
    setCtx(next);
    ctxRef.current = next;
    readsRef.current = [];
    setReads([]);
    setCtxError(w ? null : 'Nessuna workstation attiva per l\'utente.');
  }, [workstations]);

  const changeWorkstation = async (id: number) => {
    if (!ctx || phaseRef.current !== 'idle' || connectedRef.current) return;
    try {
      await changeActiveWorkstation(id); // configurations.DefaultWorkstationId → evento WS_CHANGED_EVENT
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    }
  };

  // Cambio dalla barra laterale: bloccato con il reader attivo; applicato quando avviene
  useEffect(() => {
    const onRequest = (e: Event) => {
      if (phaseRef.current !== 'idle' || connectedRef.current) e.preventDefault();
    };
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<ActiveWsState>).detail;
      if (d.list) setWorkstations(d.list as Workstation[]);
      applyWorkstation(d.workstationId, d.list as Workstation[]);
    };
    window.addEventListener(WS_REQUEST_EVENT, onRequest);
    window.addEventListener(WS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(WS_REQUEST_EVENT, onRequest);
      window.removeEventListener(WS_CHANGED_EVENT, onChanged);
    };
  }, [applyWorkstation]);

  const toggleAutostart = () => {
    setAutostart((v) => {
      localStorage.setItem(AUTOSTART_KEY, v ? '0' : '1');
      return !v;
    });
  };

  // ─── Jobs RFID_Manager ────────────────────────────────────────────────────
  /**
   * Accoda un comando (con j_param opzionale) e attende che RFID_Manager lo esegua.
   * Ritorna j_response (1 ok, 2 errore) e j_responsetext.
   */
  const runJobFull = useCallback(
    async (command: string, param?: string, timeoutMs = JOB_TIMEOUT_MS): Promise<JobResult & { jobId: number }> => {
      const c = ctxRef.current;
      if (!c?.workstation) throw new Error('Workstation non configurata');
      setStep(`${command}${param ? ` ${param}` : ''}…`);
      const res = await fetch('/api/encoding/job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wsId: c.workstation.w_id, userId: c.user.usr_id, command, param }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `Errore invio ${command}`);
      const started = Date.now();
      const wait = (c.workstation.w_job_polling_interval || 1500) + POLL_EXTRA_MS;
      while (Date.now() - started < timeoutMs) {
        await sleep(wait);
        const s = await fetch(`/api/encoding/job?id=${d.j_id}`).then((r) => r.json());
        // j_done passa a true quando RFID_Manager prende il job; j_response quando l'ha eseguito
        if (s.j_done && (s.j_response === 1 || s.j_response === 2)) {
          return { jobId: d.j_id, response: s.j_response, text: s.j_responsetext ?? null };
        }
      }
      throw new Error(`${command}: nessuna risposta da RFID_Manager entro ${timeoutMs / 1000}s. Verifica che sia in esecuzione e in polling.`);
    },
    []
  );

  const runJob = useCallback(async (command: string): Promise<number> => (await runJobFull(command)).response, [runJobFull]);

  // ─── Letture (items_manager) ──────────────────────────────────────────────
  const fetchReads = useCallback(async () => {
    const c = ctxRef.current;
    if (!c?.workstation) return;
    if (isLocal()) return checkKnown();
    const r = await fetch(readsUrl(c));
    const d = await r.json();
    if (Array.isArray(d)) {
      readsRef.current = d;
      setReads(d);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopReadsPolling = () => {
    if (readsTimer.current) clearTimeout(readsTimer.current);
    readsTimer.current = null;
  };

  const startReadsPolling = useCallback(() => {
    stopReadsPolling();
    const tick = async () => {
      if (phaseRef.current !== 'reading') return;
      try {
        await fetchReads();
      } catch {
        /* riprova al prossimo giro */
      }
      // Autostart: un solo item letto, stabile per alcuni giri → CONFIRM automatico
      const list = readsRef.current;
      const prod = productRef.current;
      const single =
        autostartRef.current && list.length === 1 && !!prod && list[0].current_product !== undefined &&
        (!list[0].current_product || list[0].current_product === prod.product_id);
      singleStableRef.current = single ? singleStableRef.current + 1 : 0;
      if (single && singleStableRef.current >= (isLocal() ? LOCAL_STABLE_ROUNDS : STABLE_ROUNDS) && phaseRef.current === 'reading') {
        singleStableRef.current = 0;
        autoConfirmRef.current();
        return;
      }
      if (phaseRef.current === 'reading') readsTimer.current = setTimeout(tick, interval);
    };
    tick();
  }, [fetchReads, interval]);

  const clearReadsTable = async () => {
    const c = ctxRef.current;
    if (!c?.workstation) return;
    if (isLocal()) {
      knownRef.current.clear(); // le associazioni possono essere cambiate
      reader.clear();
    } else await fetch(readsUrl(c), { method: 'DELETE' });
    readsRef.current = [];
    singleStableRef.current = 0;
    setReads([]);
  };

  // ─── START / STOP ─────────────────────────────────────────────────────────
  const start = useCallback(async () => {
    if (phaseRef.current !== 'idle') return;
    setMsg(null);
    setWriteResult(null);
    setPhaseBoth('starting');
    try {
      await clearReadsTable();
      if (isLocal()) await startLocal();
      else if (!connectedRef.current) {
        const rc = await runJob('CONNECT');
        // 2 = errore, che include "reader già connesso": si prova comunque READ START
        if (rc === 1) connectedRef.current = true;
      }
      if (!isLocal() && (await runJob('READ START')) !== 1) {
        throw new Error('READ START non riuscito: reader non connesso o errore del reader (vedi RFID_Manager).');
      }
      connectedRef.current = true;
      setStep('');
      setPhaseBoth('reading');
      startReadsPolling();
    } catch (e: any) {
      setStep('');
      setPhaseBoth('idle');
      setMsg({ kind: 'error', text: e.message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runJob, startReadsPolling]);

  /** READ STOP + DISCONNECT. Ritorna false se qualcosa è andato storto. */
  const stopReader = useCallback(async (): Promise<boolean> => {
    stopReadsPolling();
    const wasReading = phaseRef.current === 'reading';
    setPhaseBoth('stopping');
    let ok = true;
    try {
      if (isLocal()) {
        setStep('READ STOP…');
        connectedRef.current = false;
        await reader.stop();
        await fetchReads().catch(() => {}); // solo lo stato dei tag in elenco
      } else if (wasReading) {
        const r = await runJob('READ STOP');
        if (r !== 1) ok = false;
        await fetchReads(); // letture arrivate fino allo stop
      }
      if (!isLocal() && (connectedRef.current || wasReading)) {
        const d = await runJob('DISCONNECT');
        if (d !== 1) ok = false;
        connectedRef.current = false;
      }
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
      ok = false;
    } finally {
      setStep('');
      setPhaseBoth('idle');
    }
    return ok;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runJob, fetchReads]);

  const stop = async () => {
    const ok = await stopReader();
    if (ok) setMsg({ kind: 'info', text: 'Lettura arrestata, reader disconnesso.' });
  };

  const clear = async () => {
    setMsg(null);
    if (phaseRef.current === 'reading') {
      // Riavvia la sessione di lettura: RFID_Manager azzera i tag già visti a ogni READ START
      stopReadsPolling();
      setPhaseBoth('starting');
      try {
        if (isLocal()) {
          setStep('Nuova lettura…');
          knownRef.current.clear();
          singleStableRef.current = 0;
          await reader.restart();
        } else {
          await runJob('READ STOP');
          await clearReadsTable();
          const rs = await runJob('READ START');
          if (rs !== 1) throw new Error('READ START non riuscito dopo Clear.');
        }
        setStep('');
        setPhaseBoth('reading');
        startReadsPolling();
      } catch (e: any) {
        if (isLocal()) connectedRef.current = false; // reader già rilasciato
        setStep('');
        setPhaseBoth('idle');
        setMsg({ kind: 'error', text: e.message });
      }
    } else {
      await clearReadsTable();
    }
  };

  // ─── Prodotto ─────────────────────────────────────────────────────────────
  const lookup = async (value?: string) => {
    const id = (value ?? code).trim();
    if (!id || lookingUpRef.current || phaseRef.current !== 'idle') return;
    if (value !== undefined) setCode(id);
    lookingUpRef.current = true;
    setLookingUp(true);
    setMsg(null);
    try {
      const d = await fetch(`/api/encoding/product?id=${encodeURIComponent(id)}`).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      if (!d.found) {
        // Non è un codice completo: selezione tra i prodotti che lo contengono
        setProduct(null);
        setPicker(id);
        return;
      }
      applyProduct(d);
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      lookingUpRef.current = false;
      setLookingUp(false);
    }
  };

  /** Prodotto selezionato (da codice o da riga del documento); con Autostart avvia lettura o scrittura. */
  const applyProduct = (d: Product) => {
    setProduct(d);
    productRef.current = d;
    if (autostartRef.current && phaseRef.current === 'idle' && ctxRef.current?.workstation) {
      // SGTIN-96 WRITE: niente lettura, la scrittura parte subito
      if (encodingTypeRef.current === 1) writeSave(true);
      else start();
    }
  };

  // ─── Work Order / Checklist ───────────────────────────────────────────────
  const changeMode = (m: Mode) => {
    if (m === modeRef.current || phaseRef.current !== 'idle' || connectedRef.current) return;
    setMode(m);
    modeRef.current = m;
    localStorage.setItem(TAB_KEY, m);
    setProduct(null);
    productRef.current = null;
    setCode('');
    setDoc(null);
    setDocCode('');
    setSelRow(null);
    selRowRef.current = null;
    setMsg(null);
    setWriteResult(null);
  };

  useEffect(() => {
    if (mode === 'product') return;
    setDocList([]);
    fetch(`/api/encoding/document?kind=${mode}&list=1`)
      .then((r) => r.json())
      .then((d) => Array.isArray(d) && setDocList(d))
      .catch(() => {});
  }, [mode]);

  const loadDoc = async (value?: string) => {
    const c = (value ?? docCode).trim();
    const kind = modeRef.current;
    if (!c || kind === 'product' || docLoading || phaseRef.current !== 'idle') return;
    if (value !== undefined) setDocCode(c);
    setDocLoading(true);
    setMsg(null);
    try {
      const d = await fetch(`/api/encoding/document?kind=${kind}&code=${encodeURIComponent(c)}`).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      setProduct(null);
      productRef.current = null;
      setSelRow(null);
      selRowRef.current = null;
      if (!d.found) {
        setDoc(null);
        setMsg({ kind: 'error', text: `${kind === 'wo' ? 'Work order' : 'Checklist'} "${c}" non trovat${kind === 'wo' ? 'o' : 'a'}.` });
        return;
      }
      setDoc(d);
      setDocCode(d.code);
      if (!d.rows.length) setMsg({ kind: 'info', text: 'Nessuna riga di dettaglio.' });
      else if (d.rows.length === 1) selectRow(d.rows[0]);
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setDocLoading(false);
    }
  };

  const selectRow = async (row: DocRow) => {
    if (phaseRef.current !== 'idle' || connectedRef.current || lookingUpRef.current) return;
    setSelRow(row.row_id);
    selRowRef.current = row.row_id;
    setMsg(null);
    setWriteResult(null);
    lookingUpRef.current = true;
    setLookingUp(true);
    try {
      const d = await fetch(`/api/encoding/product?id=${encodeURIComponent(row.sku)}`).then((r) => r.json());
      if (d.error) throw new Error(d.error);
      if (!d.found) {
        setProduct(null);
        productRef.current = null;
        setMsg({ kind: 'error', text: `SKU ${row.sku} non presente in Prodotti: la riga non può essere codificata.` });
        return;
      }
      applyProduct(d);
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      lookingUpRef.current = false;
      setLookingUp(false);
    }
  };

  /** Destinazione del contatore Encoded per /api/encoding/confirm (solo schede Work Order / Checklist). */
  const confirmTarget = () => {
    const m = modeRef.current;
    return m !== 'product' && selRowRef.current != null ? { kind: m, rowId: selRowRef.current } : undefined;
  };

  /** Aggiorna il contatore della riga dopo CONFIRM; avvisa se si supera la quantità. */
  const applyEncoded = (rowId: number | undefined, encoded: number | null | undefined): string => {
    if (rowId == null || encoded == null) return '';
    let note = '';
    setDoc((d) => {
      if (!d) return d;
      return { ...d, rows: d.rows.map((r) => (r.row_id === rowId ? { ...r, encoded } : r)) };
    });
    const row = docRef.current?.rows.find((r) => r.row_id === rowId);
    if (row) {
      note = ` · Encoded ${encoded}/${row.qta}`;
      if (encoded > row.qta) note += ' (quantità superata)';
      else if (encoded === row.qta) note += ' (riga completata)';
    }
    return note;
  };

  const refreshCount = async (id: string) => {
    const d = await fetch(`/api/encoding/product?id=${encodeURIComponent(id)}`).then((r) => r.json());
    if (d.found) setProduct(d);
  };

  // ─── CONFIRM / SAVE ───────────────────────────────────────────────────────
  const confirmSave = async (auto = false) => {
    const product = productRef.current;
    const ctx = ctxRef.current;
    const reads = readsRef.current;
    if (!product || !ctx?.workstation) return;
    if (encodingTypeRef.current === 1) return writeSave(auto);
    if (!reads.length) {
      setMsg({ kind: 'error', text: 'Nessun EPC letto da registrare.' });
      return;
    }

    const stopped = await stopReader();
    if (auto && !stopped && isLocal()) return; // elenco forse incompleto: decide l'operatore
    setPhaseBoth('saving');
    setStep('Registrazione items…');
    try {
      // dopo lo stop la griglia contiene anche le ultime letture
      const latest = isLocal() ? readsRef.current : await fetch(readsUrl(ctx)).then((r) => r.json());
      const rows: Read[] = Array.isArray(latest) && latest.length ? latest : reads;
      if (auto && rows.length !== 1) {
        // altri tag letti fino allo stop: niente associazione automatica
        readsRef.current = rows;
        setReads(rows);
        setMsg({ kind: 'error', text: `Associazione automatica annullata: letti ${rows.length} tag. Verifica e premi CONFIRM.` });
        return;
      }
      const res = await fetch('/api/encoding/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.product_id,
          userId: ctx.user.usr_id,
          wsId: isLocal() ? undefined : ctx.workstation!.w_id, // solo per ripulire items_manager
          epcs: rows.map((r) => ({ epc: r.im_epc, tid: r.im_tid })),
          target: confirmTarget(),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Errore registrazione');
      readsRef.current = [];
      setReads([]);
      beepOk();
      await refreshCount(product.product_id);
      const note = applyEncoded(confirmTarget()?.rowId, d.encoded);
      setMsg({
        kind: 'ok',
        text: `${auto ? 'Associazione automatica: r' : 'R'}egistrati ${d.inserted + d.updated} items per ${product.product_id} (${d.inserted} nuovi, ${d.updated} aggiornati) · ${[d.place, d.zone].filter(Boolean).join(' / ') || 'senza place/zone'}${note}.`,
      });
      if (modeRef.current === 'product') {
        setCode('');
        codeRef.current?.focus();
      }
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setStep('');
      setPhaseBoth('idle');
    }
  };

  /**
   * Encoding Type 1 (SGTIN-96 WRITE): nessuna lettura con START, CONFIRM invia direttamente il job WRITE
   * con j_param = codice prodotto (READ STOP + DISCONNECT prima, solo se il reader è ancora attivo).
   * RFID_Manager connette il reader, verifica che nel campo ci sia un solo tag, scrive e verifica l'EPC
   * SGTIN-96 e disconnette. Esito da j_response (1 ok, 2 ko) e j_responsetext.
   * Con il manager locale gli stessi passi li fa writeLocal, senza job.
   */
  const writeSave = async (auto: boolean) => {
    const product = productRef.current;
    const ctx = ctxRef.current;
    if (!product || !ctx?.workstation || (phaseRef.current !== 'idle' && phaseRef.current !== 'reading')) return;

    if (phaseRef.current === 'reading' || connectedRef.current) await stopReader();
    setPhaseBoth('saving');
    try {
      setMsg(null);
      setWriteResult(null);
      readsRef.current = [];
      setReads([]);
      const r = isLocal() ? await writeLocal(product.product_id) : await writeJob(product.product_id);
      setWriteResult({ jobId: r.jobId, productId: product.product_id, response: r.response, text: r.text });
      if (r.response !== 1) {
        beepKo();
        return;
      }
      // Tag scritto: registra il nuovo EPC in Items per il prodotto (place/zone dell'utente)
      const epc = r.epc;
      if (epc) {
        setStep('Registrazione item…');
        const res = await fetch('/api/encoding/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: product.product_id,
            userId: ctx.user.usr_id,
            wsId: isLocal() ? undefined : ctx.workstation!.w_id,
            epcs: [{ epc, tid: r.tid }],
            target: confirmTarget(),
          }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(`Tag scritto, ma registrazione in Items non riuscita: ${d.error || res.status}`);
        const note = applyEncoded(confirmTarget()?.rowId, d.encoded);
        if (note) setMsg({ kind: 'ok', text: `Tag scritto per ${product.product_id}${note}.` });
      } else {
        setMsg({ kind: 'info', text: 'Tag scritto, ma EPC non riconosciuto nella risposta: item non registrato in Items.' });
      }
      await clearReadsTable(); // eventuali letture precedenti non servono più
      if (epc) {
        // Griglia: EPC scritto e verificato da RFID_Manager
        const row: Read = {
          im_id: r.jobId ?? 1,
          im_epc: epc,
          im_tid: r.tid,
          im_rssi: null,
          im_timestamp: new Date().toISOString(),
          current_product: product.product_id,
          written: true,
          previous_epc: r.previous,
        };
        readsRef.current = [row];
        setReads([row]);
      }
      beepOk();
      await refreshCount(product.product_id);
      if (modeRef.current === 'product') {
        setCode('');
        codeRef.current?.focus();
      }
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setStep('');
      setPhaseBoth('idle');
    }
  };

  autoConfirmRef.current = () => {
    confirmSave(true);
  };

  // Uscendo dalla pagina con il reader attivo: arresta e disconnetti
  useEffect(() => {
    return () => {
      stopReadsPolling();
      const c = ctxRef.current;
      if (!c?.workstation || !connectedRef.current || isLocal()) return; // il manager locale lo libera useLocalReader
      const send = (command: string) =>
        fetch('/api/encoding/job', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wsId: c.workstation!.w_id, userId: c.user.usr_id, command }),
        });
      send('READ STOP').finally(() => send('DISCONNECT'));
    };
  }, []);

  const busy = phase === 'starting' || phase === 'stopping' || phase === 'saving';
  const isWrite = encodingType === 1;
  const canStart = !isWrite && !!product && !!ws && phase === 'idle' && (!local || reader.state === 'ready');
  // Con S2/S3 un tag già letto tace per un po': utile saperlo se l'elenco resta vuoto
  const quietSession = local && /^"?S?[23]"?$/.test(ws?.w_cae_readersession ?? '') && ws?.w_reader === 'CAEN';
  const others = product ? reads.filter((r) => r.current_product && r.current_product !== product.product_id).length : 0;

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-xl font-bold tracking-tight">Encoding</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          {ctx && (
            <label className="flex items-center gap-2 rounded-lg border border-border bg-card py-0.5 pr-1 pl-3" title="Workstation attiva (configurations.DefaultWorkstationId): id dei jobs e di items_manager per RFID_Manager">
              <Radio className={cn('size-4 shrink-0', phase === 'reading' ? 'animate-pulse text-primary' : 'text-muted-foreground')} />
              <select
                value={ws?.w_id ?? ''}
                onChange={(e) => changeWorkstation(Number(e.target.value))}
                disabled={phase !== 'idle' || connectedRef.current}
                className="max-w-64 rounded-md border-0 bg-transparent py-1 pr-7 pl-1 font-medium disabled:opacity-60"
              >
                {!ws && <option value="">Seleziona workstation…</option>}
                {workstations.map((w) => (
                  <option key={w.w_id} value={w.w_id} disabled={w.w_active === false}>
                    {w.w_id} · {w.w_description || 'Workstation'}
                    {w.w_active === false ? ' — non attiva' : ''}
                  </option>
                ))}
              </select>
              {ws && (
                <span className="pr-2 text-xs whitespace-nowrap text-muted-foreground">
                  {ws.w_reader} · {local ? `manager locale ${HUB_LABEL[reader.state]}` : `${ws.w_job_polling_interval ?? 1500} ms`}
                </span>
              )}
            </label>
          )}
          {ctx && (
            <label className="flex items-center gap-2 rounded-lg border border-border bg-card py-0.5 pr-1 pl-3" title="Encoding Type (configurations.Encoding_Type)">
              <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">Encoding Type</span>
              <select
                value={encodingType}
                onChange={(e) => {
                  setEncodingType(Number(e.target.value) === 1 ? 1 : 0);
                  setWriteResult(null);
                }}
                disabled={phase !== 'idle'}
                className="rounded-md border-0 bg-transparent py-1 pr-7 pl-1 font-medium disabled:opacity-60"
              >
                {ENCODING_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.value} · {t.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {ws && !hasChannel(ws) && (
            <label
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 select-none"
              title="Prova su questo browser: il reader è comandato da RFID_HUB, installato su questo PC, invece che da RFID_Manager"
            >
              <input type="checkbox" checked={local} onChange={toggleLocalTrial} disabled={phase !== 'idle' || connectedRef.current} />
              <span className="font-medium">Manager locale (prova)</span>
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 select-none">
            <span className="font-medium">Autostart</span>
            <button
              type="button"
              role="switch"
              aria-checked={autostart}
              onClick={toggleAutostart}
              className={cn('relative h-5 w-9 rounded-full transition-colors', autostart ? 'bg-primary' : 'bg-muted')}
            >
              <span className={cn('absolute top-0.5 size-4 rounded-full bg-card shadow transition-all', autostart ? 'left-[18px]' : 'left-0.5')} />
            </button>
            <span className="w-4 text-xs text-muted-foreground">{autostart ? 'S' : 'N'}</span>
          </label>
        </div>
      </div>

      {ctxError && (
        <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertTriangle className="size-4 shrink-0" /> {ctxError}
        </p>
      )}

      {local && <HubNotice state={reader.state} onPair={reader.pair} />}

      {/* Schede: tipologia di encoding */}
      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = mode === t.value;
          return (
            <button
              key={t.value}
              role="tab"
              aria-selected={active}
              onClick={() => changeMode(t.value)}
              disabled={!active && (phase !== 'idle' || connectedRef.current)}
              className={cn(
                '-mb-px flex items-center gap-2 rounded-t-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50',
                active
                  ? 'border-border border-b-card bg-card text-primary'
                  : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="size-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Codice prodotto / documento */}
      <div className="grid gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm">
        {mode !== 'product' ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadDoc();
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <label className="flex min-w-60 flex-1 items-center gap-2">
                <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">
                  {mode === 'wo' ? 'Codice Work Order' : 'Codice Checklist'}
                </span>
                <input
                  ref={docCodeRef}
                  autoFocus
                  list={`enc-doc-${mode}`}
                  value={docCode}
                  onChange={(e) => setDocCode(e.target.value)}
                  placeholder="Digita o leggi il codice…"
                  disabled={phase !== 'idle'}
                  className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-base"
                />
                <datalist id={`enc-doc-${mode}`}>
                  {docList.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.title || ''}
                    </option>
                  ))}
                </datalist>
              </label>
              <button
                type="submit"
                disabled={!docCode.trim() || docLoading || phase !== 'idle'}
                className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                {docLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Carica
              </button>
              <button
                type="button"
                onClick={() => setScanning(true)}
                disabled={phase !== 'idle'}
                className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                <Camera className="size-4" /> Fotocamera
              </button>
            </form>
            {doc && <DocGrid doc={doc} selRow={selRow} locked={phase !== 'idle' || connectedRef.current || lookingUp} onSelect={selectRow} />}
          </>
        ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            lookup();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <label className="flex min-w-60 flex-1 items-center gap-2">
            <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">Codice prodotto (ID)</span>
            <input
              ref={codeRef}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && !e.shiftKey && code.trim() && code.trim() !== product?.product_id) lookup();
              }}
              placeholder="Digita o leggi il codice…"
              disabled={phase !== 'idle'}
              className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-base"
            />
          </label>
          <button
            type="submit"
            disabled={!code.trim() || lookingUp || phase !== 'idle'}
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            {lookingUp ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Cerca
          </button>
          <button
            type="button"
            onClick={() => setScanning(true)}
            disabled={phase !== 'idle'}
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Camera className="size-4" /> Fotocamera
          </button>
        </form>
        )}

        {product && (
          <div className="grid gap-1 rounded-xl bg-muted/50 px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="text-xs">
                <span className="text-muted-foreground">Prodotto</span>{' '}
                <span className="font-mono text-sm font-semibold">{product.product_id}</span>
              </p>
              <p className="text-xs">
                <span className="text-muted-foreground">Items associati</span>{' '}
                <span className="text-sm font-semibold tabular-nums">{product.itemsCount.toLocaleString('it-IT')}</span>
              </p>
            </div>
            {product.fields.length > 0 && (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                {product.fields.map((f) => (
                  <div key={f.field} className="flex min-w-0 items-baseline gap-1.5">
                    <dt className="shrink-0 text-muted-foreground">{f.label}:</dt>
                    <dd className="truncate font-medium" title={String(f.value ?? '')}>
                      {f.value || '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
      </div>

      {/* Comandi */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={start}
          disabled={!canStart}
          className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
        >
          <Play className="size-4" /> START
        </button>
        <button
          onClick={stop}
          disabled={isWrite ? !(phase === 'idle' && connectedRef.current) : !(phase === 'reading' || (phase === 'idle' && connectedRef.current))}
          className="flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
        >
          <Square className="size-4" /> STOP
        </button>
        <button
          onClick={clear}
          disabled={busy || !ws}
          className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"
        >
          <Eraser className="size-4" /> Clear
        </button>
        <button
          onClick={() => confirmSave()}
          disabled={isWrite ? !product || !ws || phase !== 'idle' || (local && reader.state !== 'ready') : !product || !reads.length || busy}
          className="flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
        >
          <Save className="size-4" /> {encodingType === 1 ? 'CONFIRM / WRITE' : 'CONFIRM / SAVE'}
        </button>
        <span className="ml-2 flex items-center gap-2 text-sm text-muted-foreground">
          {busy && <Loader2 className="size-4 animate-spin" />}
          {phase === 'reading' ? 'Lettura in corso…' : step}
        </span>
      </div>

      {writeResult && (
        <div
          className={cn(
            'flex items-start gap-3 rounded-xl border px-3 py-2',
            writeResult.response === 1 ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50'
          )}
        >
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold text-white',
              writeResult.response === 1 ? 'bg-emerald-700' : 'bg-red-700'
            )}
          >
            {writeResult.response === 1 ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
            {writeResult.response === 1 ? 'OK' : 'KO'}
          </span>
          <div className="min-w-0 text-sm">
            <p className={cn('font-semibold', writeResult.response === 1 ? 'text-emerald-800' : 'text-red-700')}>
              WRITE {writeResult.productId}
              {writeResult.jobId != null && ` · job ${writeResult.jobId} · j_response ${writeResult.response}`}
            </p>
            <p className="mt-0.5 font-mono text-xs break-all text-gray-700">{writeResult.text || '(j_responsetext vuoto)'}</p>
          </div>
        </div>
      )}

      {msg && (
        <p
          className={cn(
            'flex items-center gap-2 rounded-xl border px-3 py-2 text-sm',
            msg.kind === 'ok' && 'border-emerald-200 bg-emerald-50 text-emerald-800',
            msg.kind === 'error' && 'border-red-200 bg-red-50 text-red-700',
            msg.kind === 'info' && 'border-border bg-card text-muted-foreground'
          )}
        >
          {msg.kind === 'ok' ? <CheckCircle2 className="size-4 shrink-0" /> : msg.kind === 'error' ? <AlertTriangle className="size-4 shrink-0" /> : null}
          {msg.text}
        </p>
      )}

      {reads.length > 1 && (
        <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          <AlertTriangle className="size-4 shrink-0" /> Attenzione: letti {reads.length} tag. Verifica che nel campo del reader ci sia solo il tag da codificare.
        </p>
      )}

      {/* Griglia letture */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <h2 className="text-sm font-semibold">EPC letti</h2>
          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums', reads.length > 1 ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground')}>
            {reads.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-4 py-1.5 font-medium">#</th>
                <th className="px-4 py-1.5 font-medium">EPC</th>
                <th className="px-4 py-1.5 font-medium">TID</th>
                <th className="px-4 py-1.5 text-right font-medium">RSSI</th>
                <th className="px-4 py-1.5 font-medium">Letto alle</th>
                <th className="px-4 py-1.5 font-medium">Stato</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reads.map((r, i) => {
                const same = product && r.current_product === product.product_id;
                return (
                  <tr key={r.im_epc} className="hover:bg-muted/50">
                    <td className="px-4 py-1 tabular-nums text-muted-foreground">{i + 1}</td>
                    <td className="px-4 py-1 font-mono text-xs">{r.im_epc}</td>
                    <td className="px-4 py-1 font-mono text-xs text-muted-foreground">{r.im_tid || '—'}</td>
                    <td className="px-4 py-1 text-right tabular-nums">{r.im_rssi != null ? Number(r.im_rssi).toFixed(1) : '—'}</td>
                    <td className="px-4 py-1 tabular-nums">{r.im_timestamp ? new Date(r.im_timestamp).toLocaleTimeString('it-IT') : '—'}</td>
                    <td className="px-4 py-2">
                      {r.written ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Scritto SGTIN-96</span>
                          {r.previous_epc && <span className="font-mono text-[11px] text-muted-foreground">prima: {r.previous_epc}</span>}
                        </span>
                      ) : r.current_product === undefined ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Verifica…</span>
                      ) : !r.current_product ? (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">Nuovo</span>
                      ) : same ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Già associato</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Associato a {r.current_product}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!reads.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {phase === 'reading'
              ? quietSession
                ? 'In attesa di tag… Con la sessione S2/S3 della workstation un tag letto da poco può non rispondere: allontanalo per qualche secondo.'
                : 'In attesa di tag…'
              : isWrite
                ? phase === 'saving'
                  ? 'Scrittura del tag in corso…'
                  : `Nessun tag scritto. Seleziona ${mode === 'product' ? 'un prodotto' : 'una riga'}, appoggia un solo tag sul reader e premi CONFIRM / WRITE.`
                : mode === 'product'
                  ? 'Nessuna lettura. Seleziona un prodotto e premi START.'
                  : 'Nessuna lettura. Seleziona una riga e premi START.'}
          </p>
        )}
        {others > 0 && (
          <p className="border-t border-border px-4 py-2.5 text-xs text-amber-700">
            {others} EPC già associati ad altri prodotti: con CONFIRM verranno riassegnati a {product?.product_id}.
          </p>
        )}
      </div>

      {picker !== null && (
        <ProductPicker
          initial={picker}
          onClose={() => {
            setPicker(null);
            codeRef.current?.focus();
          }}
          onSelect={(id) => {
            setPicker(null);
            lookup(id);
          }}
        />
      )}

      {scanning && (
        <CameraScanner
          onClose={() => setScanning(false)}
          onResult={(text) => {
            setScanning(false);
            if (modeRef.current === 'product') lookup(text);
            else loadDoc(text);
          }}
        />
      )}
    </div>
  );
}

// ─── Righe di Work Order / Checklist ────────────────────────────────────────
function DocGrid({ doc, selRow, locked, onSelect }: { doc: Doc; selRow: number | null; locked: boolean; onSelect: (r: DocRow) => void }) {
  const hasAttrs = doc.rows.some((r) => r.attr1 || r.attr2 || r.attr3);
  const totQta = doc.rows.reduce((a, r) => a + (r.qta || 0), 0);
  const totEnc = doc.rows.reduce((a, r) => a + (r.encoded || 0), 0);
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border bg-muted/50 px-3 py-1.5 text-xs">
        <p>
          <span className="text-muted-foreground">{doc.kind === 'wo' ? 'Work Order' : 'Checklist'}</span>{' '}
          <span className="font-mono text-sm font-semibold">{doc.code}</span>
          {doc.title && <span className="ml-2 text-muted-foreground">{doc.title}</span>}
          {doc.status && <span className="ml-2 rounded-full bg-card px-2 py-0.5 font-medium">{doc.status}</span>}
        </p>
        <p className="tabular-nums">
          <span className="text-muted-foreground">Encoded</span> <span className="font-semibold">{totEnc}</span>
          <span className="text-muted-foreground"> / {totQta}</span>
          <span className="ml-3 text-muted-foreground">{doc.rows.length} righe · seleziona la riga da codificare</span>
        </p>
      </div>
      <div className="max-h-72 overflow-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-card">
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th className="w-8 px-3 py-1.5 font-medium" />
              <th className="px-3 py-1.5 font-medium">UPC / ID</th>
              <th className="px-3 py-1.5 font-medium">Descrizione</th>
              {hasAttrs && <th className="px-3 py-1.5 font-medium">Attr1</th>}
              {hasAttrs && <th className="px-3 py-1.5 font-medium">Attr2</th>}
              {hasAttrs && <th className="px-3 py-1.5 font-medium">Attr3</th>}
              <th className="px-3 py-1.5 text-right font-medium">Qtà</th>
              <th className="px-3 py-1.5 text-right font-medium">Encoded</th>
              <th className="w-32 px-3 py-1.5 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {doc.rows.map((r) => {
              const sel = r.row_id === selRow;
              const done = r.qta > 0 && r.encoded >= r.qta;
              const pct = r.qta > 0 ? Math.min(100, (r.encoded / r.qta) * 100) : 0;
              return (
                <tr
                  key={r.row_id}
                  onClick={() => !locked && onSelect(r)}
                  className={cn(
                    locked ? 'cursor-default' : 'cursor-pointer',
                    sel ? 'bg-primary/10' : !locked && 'hover:bg-muted/50'
                  )}
                >
                  <td className="px-3 py-1">
                    <input type="radio" readOnly checked={sel} disabled={locked && !sel} className="size-3.5 accent-[var(--color-primary)]" aria-label={`Seleziona ${r.sku}`} />
                  </td>
                  <td className="px-3 py-1 font-mono text-xs font-medium">
                    {r.sku}
                    {!r.known && <span className="ml-2 font-sans text-[11px] text-amber-700">non in Prodotti</span>}
                  </td>
                  <td className="max-w-64 truncate px-3 py-1 text-xs" title={r.description ?? ''}>{r.description || '—'}</td>
                  {hasAttrs && <td className="px-3 py-1 text-xs">{r.attr1 || '—'}</td>}
                  {hasAttrs && <td className="px-3 py-1 text-xs">{r.attr2 || '—'}</td>}
                  {hasAttrs && <td className="px-3 py-1 text-xs">{r.attr3 || '—'}</td>}
                  <td className="px-3 py-1 text-right tabular-nums">{r.qta}</td>
                  <td className={cn('px-3 py-1 text-right font-semibold tabular-nums', r.encoded > r.qta ? 'text-amber-700' : done && 'text-emerald-700')}>
                    {r.encoded}
                  </td>
                  <td className="px-3 py-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" title={`${r.encoded} / ${r.qta}`}>
                      <div className={cn('h-full rounded-full', done ? 'bg-emerald-600' : 'bg-primary')} style={{ width: `${pct}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Selezione prodotto da codice parziale ──────────────────────────────────
interface PickerData {
  fields: { field: string; label: string }[];
  total: number;
  rows: Record<string, any>[];
}

function ProductPicker({ initial, onSelect, onClose }: { initial: string; onSelect: (id: string) => void; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [data, setData] = useState<PickerData | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = text.trim();
    if (!t) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      fetch(`/api/encoding/product?search=${encodeURIComponent(t)}`)
        .then((r) => r.json())
        .then((d) => {
          if (!cancelled && !d.error) {
            setData(d);
            setActive(0);
          }
        })
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text]);

  const rows = data?.rows ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[10vh]" onClick={onClose}>
      <div className="flex max-h-[75vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === 'Enter' && rows[active]) { e.preventDefault(); onSelect(String(rows[active].product_id)); }
              else if (e.key === 'Escape') onClose();
            }}
            placeholder="Codice parziale…"
            className="flex-1 border-0 bg-transparent font-mono text-base outline-none"
          />
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          <button onClick={onClose} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted" title="Chiudi">
            <X className="size-4" />
          </button>
        </div>
        <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
          {data
            ? data.total === 0
              ? `Nessun prodotto il cui codice contiene "${text.trim()}".`
              : `${data.total.toLocaleString('it-IT')} prodotti${data.total > rows.length ? `, mostrati i primi ${rows.length}` : ''}. Seleziona il prodotto.`
            : 'Digita parte del codice prodotto.'}
        </p>
        <div className="overflow-y-auto">
          <table className="w-full text-left text-sm">
            {rows.length > 0 && (
              <thead className="sticky top-0 bg-card">
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Codice</th>
                  {data!.fields.map((f) => <th key={f.field} className="px-4 py-2 font-medium">{f.label}</th>)}
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-border">
              {rows.map((r, i) => (
                <tr
                  key={r.product_id}
                  onClick={() => onSelect(String(r.product_id))}
                  onMouseEnter={() => setActive(i)}
                  className={cn('cursor-pointer', i === active ? 'bg-muted' : 'hover:bg-muted/50')}
                >
                  <td className="px-4 py-1 font-mono text-xs font-medium">{r.product_id}</td>
                  {data!.fields.map((f) => <td key={f.field} className="max-w-48 truncate px-4 py-2">{r[f.field] || '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
