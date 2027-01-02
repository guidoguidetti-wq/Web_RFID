'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { HubError, hubClientId, RfidHub, type HubDevice, type HubState, type HubSummary, type HubTag } from '@/lib/rfidHub';
import type { ReaderSetup } from '@/lib/workstationReader';

interface Handlers {
  /** Tutti i tag della sessione, in ordine di lettura. */
  onTags: (tags: HubTag[]) => void;
  /** La lettura è finita senza che la pagina lo chiedesse (reader scollegato, manager riavviato). */
  onLost: (reason: string) => void;
}

/**
 * Un ciclo di lettura sul manager locale: setup, connect, read start … read stop, disconnect.
 * enabled = la workstation attiva usa il manager locale; dev = il suo reader.
 */
export function useLocalReader(enabled: boolean, dev: string | null, handlers: Handlers) {
  const [state, setState] = useState<HubState>('connecting');
  const hub = useRef<RfidHub | null>(null);
  const devices = useRef(new Map<string, HubDevice>());
  const tags = useRef(new Map<string, HubTag>());
  const session = useRef('');
  const seq = useRef(0);
  const inUse = useRef(''); // reader occupato da questa pagina
  const reading = useRef(false);
  const busy = useRef(false); // comando in corso: i cambi di stato sono attesi
  const resync = useRef(false);
  const devRef = useRef(dev);
  const on = useRef(handlers);
  devRef.current = dev;
  on.current = handlers;

  const publish = useCallback(() => on.current.onTags(Array.from(tags.current.values())), []);

  const load = useCallback((s: HubSummary) => {
    session.current = s.session;
    seq.current = s.seq;
    tags.current = new Map(s.tags.map((t) => [t.epc, t]));
    publish();
  }, [publish]);

  const clear = useCallback(() => {
    tags.current = new Map();
    publish();
  }, [publish]);

  useEffect(() => {
    if (!enabled) return;
    setState('connecting');
    const recover = (h: RfidHub, id: string) =>
      h.getTags(id).then((s) => { if (s.session === session.current) load(s); }).catch(() => {});

    const h: RfidHub = new RfidHub({
      onState: (s) => {
        setState(s);
        if (s === 'ready') return;
        devices.current.clear();
        resync.current = reading.current;
      },
      onDevice: (d) => {
        devices.current.set(d.dev, d);
        if (d.dev !== devRef.current || busy.current) return;
        const mine = d.owner?.client === hubClientId();
        if (reading.current) {
          if (d.state !== 'reading' || !mine || d.session !== session.current) {
            reading.current = false;
            inUse.current = '';
            on.current.onLost(d.error || 'il manager ha interrotto la lettura');
          } else if (resync.current) {
            resync.current = false;
            recover(h, d.dev);
          }
        } else if (mine && (d.state === 'connected' || d.state === 'reading')) {
          h.disconnect(d.dev).catch(() => {}); // rimasto occupato da questa scheda (pagina ricaricata)
        }
      },
      onTags: (from, id, n, list) => {
        if (from !== devRef.current || (!reading.current && !busy.current)) return;
        if (id !== session.current) {
          session.current = id;
          seq.current = 0;
          tags.current = new Map();
        }
        const lost = n > seq.current + 1;
        seq.current = n;
        list.forEach((t) => tags.current.set(t.epc, t));
        publish();
        if (lost) recover(h, from);
      },
    });
    hub.current = h;
    h.open();
    return () => {
      if (inUse.current) h.disconnect(inUse.current).catch(() => {}); // ferma anche la lettura
      inUse.current = '';
      reading.current = false;
      h.close();
      hub.current = null;
      devices.current.clear();
    };
  }, [enabled, load, publish]);

  const command = async <T,>(action: (h: RfidHub) => Promise<T>): Promise<T> => {
    const h = hub.current;
    if (!h || h.state !== 'ready') throw new HubError('offline', 'Manager locale non collegato');
    busy.current = true;
    try {
      return await action(h);
    } finally {
      busy.current = false;
    }
  };

  const release = async (h: RfidHub) => {
    const id = inUse.current;
    inUse.current = '';
    reading.current = false;
    if (id) await h.disconnect(id);
  };

  const beginReading = async (h: RfidHub, id: string) => {
    const r = await h.readStart(id);
    if (r.session !== session.current) { // nessun blocco arrivato prima della risposta
      session.current = r.session;
      seq.current = 0;
      clear();
    }
    reading.current = true;
  };

  /** Scrive i parametri della workstation, connette e avvia la lettura. */
  const start = (setup: ReaderSetup, onStep: (text: string) => void) =>
    command(async (h) => {
      const current = devices.current.get(setup.dev)?.state;
      if (current === 'connected' || current === 'reading') await h.disconnect(setup.dev); // rifiutato se è di un altro
      clear();
      try {
        onStep('SETUP…');
        await h.setup(setup.dev, setup.driver, setup.settings);
        onStep('CONNECT…');
        await h.connect(setup.dev);
        inUse.current = setup.dev;
        onStep('READ START…');
        await beginReading(h, setup.dev);
      } catch (e) {
        await release(h).catch(() => {});
        throw e;
      }
    });

  /** Nuova sessione senza disconnettere il reader (Clear). */
  const restart = () =>
    command(async (h) => {
      const id = inUse.current;
      reading.current = false;
      try {
        await h.readStop(id);
        clear();
        await beginReading(h, id);
      } catch (e) {
        await release(h).catch(() => {});
        throw e;
      }
    });

  /** READ STOP + DISCONNECT. I tag definitivi arrivano con onTags prima della fine. */
  const stop = async () => {
    if (!inUse.current) return; // già rilasciato
    try {
      await command(async (h) => {
        try {
          if (reading.current) {
            reading.current = false;
            load(await h.readStop(inUse.current));
          }
        } finally {
          await release(h);
        }
      });
    } finally {
      reading.current = false;
      inUse.current = '';
    }
  };

  /**
   * Scrive un tag: connette, controlla che sia uno solo, chiede l'EPC nuovo (reserve), scrive e disconnette.
   * L'EPC si chiede dopo il controllo, per non sprecare seriali quando il tag manca.
   */
  const write = (setup: ReaderSetup, reserve: () => Promise<string>, onStep: (text: string) => void) =>
    command(async (h) => {
      const current = devices.current.get(setup.dev)?.state;
      if (current === 'connected' || current === 'reading') await h.disconnect(setup.dev); // rifiutato se è di un altro
      try {
        onStep('SETUP…');
        await h.setup(setup.dev, setup.driver, setup.settings);
        onStep('CONNECT…');
        await h.connect(setup.dev);
        inUse.current = setup.dev;
        onStep('Controllo del tag…');
        const tag = await h.singleTag(setup.dev);
        const epc = await reserve();
        onStep('WRITE…');
        try {
          return await h.write(setup.dev, tag.epc, epc);
        } catch (e) {
          if (e instanceof HubError && (e.code === 'offline' || e.code === 'timeout')) {
            throw new HubError('write_unknown', `Esito sconosciuto: ${e.message}. Controlla il tag prima di usarlo (EPC previsto ${epc}, prima ${tag.epc}); non è stato registrato in Items`);
          }
          throw e;
        }
      } catch (e) {
        if (e instanceof HubError && e.code === 'unknown_command') throw new HubError('old_manager', 'Questa versione di RFID_HUB non scrive i tag: avvia la 0.2.0 o successiva');
        throw e;
      } finally {
        await release(h).catch(() => {});
      }
    });

  const pair = (code: string, name: string) => hub.current?.pair(code, name) ?? Promise.reject(new HubError('offline', 'Manager locale non collegato'));

  return { state, start, restart, stop, write, clear, pair };
}
