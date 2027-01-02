'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocalReader } from '@/lib/useLocalReader';
import { WS_CHANGED_EVENT, WS_REQUEST_EVENT, type ActiveWsState } from '@/lib/workstationEvents';
import { deviceId, readerSetup } from '@/lib/workstationReader';

export type ReaderPhase = 'idle' | 'starting' | 'reading' | 'stopping';

const TICK_MS = 1000;

/**
 * Lettura nelle pagine delle operazioni, con il reader della workstation attiva.
 * process riceve ogni secondo, e alla fine, tutti gli EPC della lettura in corso: una chiamata alla volta,
 * ripetuta se fallisce. Lo Start comincia una lettura nuova: ciò che va conservato lo tiene la pagina.
 */
export function useOperationReader(process: (epcs: string[]) => Promise<void>) {
  const [phase, setPhaseState] = useState<ReaderPhase>('idle');
  const phaseRef = useRef<ReaderPhase>('idle');
  const setPhase = (p: ReaderPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [active, setActive] = useState<ActiveWsState | null>(null);
  const wsId = active?.workstationId ?? null;

  const epcs = useRef<string[]>([]);
  const processRef = useRef(process);
  processRef.current = process;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = () => (queue.current = queue.current.catch(() => {}).then(() => (epcs.current.length ? processRef.current(epcs.current) : undefined)));
  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const reader = useLocalReader(wsId != null, wsId != null ? deviceId(wsId) : null, {
    onTags: (tags) => {
      epcs.current = tags.map((t) => t.epc);
    },
    onLost: (reason) => {
      stopTimer();
      setPhase('idle');
      setError(`Lettura interrotta: ${reason}. I tag già letti restano in elenco.`);
      flush().catch(() => {});
    },
  });

  // Workstation attiva: la stessa della barra laterale; non si cambia con il reader in funzione
  useEffect(() => {
    fetch('/api/workstations/active')
      .then((r) => r.json())
      .then((d) => !d.error && setActive(d))
      .catch(() => {});
    const onRequest = (e: Event) => {
      if (phaseRef.current !== 'idle') e.preventDefault();
    };
    const onChanged = (e: Event) => setActive((e as CustomEvent<ActiveWsState>).detail);
    window.addEventListener(WS_REQUEST_EVENT, onRequest);
    window.addEventListener(WS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(WS_REQUEST_EVENT, onRequest);
      window.removeEventListener(WS_CHANGED_EVENT, onChanged);
      phaseRef.current = 'idle';
      stopTimer();
    };
  }, []);

  const tick = async () => {
    try {
      await flush();
      if (phaseRef.current === 'reading') setError('');
    } catch (e: any) {
      setError(`${e.message}. Riprovo.`);
    }
    if (phaseRef.current === 'reading') timer.current = setTimeout(tick, TICK_MS);
  };

  /** before: preparazione della pagina, prima di toccare il reader. */
  const start = async (before?: () => Promise<void>) => {
    if (phaseRef.current !== 'idle') return;
    setError('');
    if (wsId == null) return setError('Nessuna workstation attiva: selezionala in basso a sinistra.');
    setPhase('starting');
    try {
      setStep('Parametri…');
      const list = await fetch('/api/workstations', { cache: 'no-store' }).then((r) => r.json());
      const row = Array.isArray(list) ? list.find((w: any) => w.w_id === wsId) : null;
      if (!row) throw new Error(list?.error || `Workstation ${wsId} non trovata`);
      const setup = readerSetup(row);
      await queue.current.catch(() => {});
      epcs.current = [];
      await before?.();
      await reader.start(setup, setStep);
      setPhase('reading');
      tick();
    } catch (e: any) {
      setPhase('idle');
      setError(e.message);
    } finally {
      setStep('');
    }
  };

  /** Ferma il reader ed elabora gli ultimi tag. false = qualcosa è andato storto. */
  const stop = async (): Promise<boolean> => {
    if (phaseRef.current !== 'reading') return phaseRef.current === 'idle';
    stopTimer();
    setPhase('stopping');
    try {
      await reader.stop();
      await flush();
      setError('');
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setPhase('idle');
    }
  };

  /** Azzera le letture; se il reader sta leggendo, ricomincia da capo. empty svuota l'elenco della pagina. */
  const clear = async (empty: () => void) => {
    setError('');
    stopTimer();
    const reading = phaseRef.current === 'reading';
    if (reading) setPhase('starting');
    try {
      await queue.current.catch(() => {});
      if (reading) await reader.restart();
      else epcs.current = [];
      empty();
      if (reading) {
        setPhase('reading');
        tick();
      }
    } catch (e: any) {
      setPhase('idle');
      setError(e.message);
    }
  };

  return { phase, step, error, setError, active, hubState: reader.state, pair: reader.pair, start, stop, clear };
}
export type OperationReader = ReturnType<typeof useOperationReader>;
