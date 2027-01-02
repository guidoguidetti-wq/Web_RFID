'use client';

import { useEffect, useRef, useState } from 'react';
import { Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Note di spiegazione dei parametri delle workstations (pulsante "i" accanto a ogni campo).
 * Il contenuto riflette come RFID_Manager applica i valori (C:\_RFID\RFID_MANAGER\Readers, Utilities\PowerConverter.vb):
 * CAEN potenza in mW, IMPINJ in dBm per antenna, NORDICID TxLevel 0-19 a scala invertita.
 */

// ─── Conversioni di potenza ────────────────────────────────────────────────
export const dbmToMw = (dBm: number) => Math.pow(10, dBm / 10);
export const mwToDbm = (mW: number) => 10 * Math.log10(mW);
const fmt = (n: number, d = 1) => n.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtMw = (mW: number) => (mW >= 1000 ? `${fmt(mW / 1000, 2)} W` : `${fmt(mW, mW < 10 ? 1 : 0)} mW`);

/** Nordic ID: TxLevel 0-19 → dBm (indice = TxLevel), come PowerConverter.vb. */
export const NORDIC_MODELS = [
  { value: 'S1', label: 'Sampo S1 (max 27 dBm)', maxDbm: 27 },
  { value: 'S1ONE', label: 'Sampo S1 One (max 30 dBm)', maxDbm: 30 },
] as const;
export function nordicModel(v: unknown) {
  const m = String(v ?? '').trim().toUpperCase().replace(/[\s_]/g, '');
  return m === 'S1ONE' ? NORDIC_MODELS[1] : NORDIC_MODELS[0];
}
export function nordicDbm(model: unknown, txLevel: number) {
  const lvl = Math.max(0, Math.min(19, Math.round(txLevel)));
  return nordicModel(model).maxDbm - lvl;
}

/** Testo calcolato sotto il campo (es. "= 25,0 dBm"), null se il valore non è numerico. */
export function powerHint(kind: 'caen-mw' | 'impinj-dbm' | 'nordic-level', value: unknown, model?: unknown): string | null {
  const n = Number(value);
  if (value === '' || value == null || !Number.isFinite(n)) return null;
  if (kind === 'caen-mw') return n > 0 ? `= ${fmt(mwToDbm(n))} dBm` : null;
  if (kind === 'impinj-dbm') return `= ${fmtMw(dbmToMw(n))}`;
  if (n < 0 || n > 19) return 'fuori scala (0-19)';
  const dBm = nordicDbm(model, n);
  return `= ${dBm} dBm = ${fmtMw(dbmToMw(dBm))}`;
}

// ─── Componenti ─────────────────────────────────────────────────────────────
/** Pulsante "i" che apre una nota; si chiude con un clic fuori, con Esc o con la X. */
export function InfoTip({ title, children }: { title: string; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; maxH: number } | null>(null);
  const open = pos !== null;
  const ref = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => {
    const next = typeof v === 'function' ? v(open) : v;
    if (!next || !btn.current) return setPos(null);
    // posizione fissa rispetto allo schermo: la nota non viene tagliata dai contenitori con scorrimento
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(336, window.innerWidth - 16);
    const below = window.innerHeight - r.bottom - 12;
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8));
    // sotto il pulsante se c'è spazio, altrimenti sopra (ancorata al bordo inferiore)
    if (below > 260 || below > r.top) setPos({ top: r.bottom + 6, left, maxH: below });
    else setPos({ bottom: window.innerHeight - r.top + 6, left, maxH: r.top - 14 });
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setPos(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPos(null); } };
    const onScroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setPos(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        ref={btn}
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v); }}
        aria-label={`Spiegazione: ${title}`}
        aria-expanded={open}
        className={cn(
          'grid size-4 place-items-center rounded-full text-muted-foreground transition-colors hover:text-primary',
          open && 'text-primary'
        )}
      >
        <Info className="size-3.5" />
      </button>
      {pos && (
        <span
          role="dialog"
          aria-label={title}
          style={{ top: pos.top, bottom: pos.bottom, left: pos.left, maxHeight: pos.maxH }}
          className="fixed z-[60] block w-[21rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-border bg-card p-3 text-left text-xs font-normal text-foreground shadow-xl"
        >
          <span className="mb-1.5 flex items-start justify-between gap-2">
            <span className="text-sm font-semibold">{title}</span>
            <button type="button" onClick={() => setPos(null)} className="text-muted-foreground hover:text-foreground" aria-label="Chiudi">
              <X className="size-3.5" />
            </button>
          </span>
          <span className="grid gap-1.5 leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">{children}</span>
        </span>
      )}
    </span>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="mt-0.5 w-full border-collapse text-[11px] tabular-nums">
      <thead>
        <tr className="text-foreground">
          {head.map((h) => <th key={h} className="border-b border-border px-1.5 py-0.5 text-left font-semibold">{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="odd:bg-muted/50">
            {r.map((c, j) => <td key={j} className="px-1.5 py-0.5 whitespace-nowrap">{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const sessionText = (
  <>
    <span>Sessione EPC Gen2: quanto a lungo il tag, dopo essere stato letto, &quot;resta zitto&quot; (flag inventoried).</span>
    <span><b>S0</b>: il tag risponde di nuovo subito: letture continue dello stesso tag, adatto all&apos;encoding di un tag alla volta.</span>
    <span><b>S1</b>: pausa breve (0,5–5 s). <b>S2 / S3</b>: pausa lunga (anche minuti senza alimentazione): ogni tag viene contato una volta, adatto agli inventari con molti tag.</span>
  </>
);

const qText = (
  <>
    <span>Parametro Q dell&apos;anti-collisione: il reader apre 2<sup>Q</sup> slot per ciclo. Valori <b>0–15</b>.</span>
    <span>Q basso (0–3): pochi tag, risposta più rapida. <b>4</b>: bilanciato (default). Q alto (8–15): molti tag contemporaneamente, cicli più lunghi.</span>
    <span>Indicativo: 2<sup>Q</sup> ≈ numero di tag nel campo.</span>
  </>
);

/** Spiegazioni per campo (chiave = colonna di workstations). */
export const HELP: Record<string, { title: string; body: React.ReactNode }> = {
  w_description: { title: 'Descrizione', body: <span>Nome della postazione, mostrato nelle pagine (Encoding, barra laterale) insieme all&apos;id.</span> },
  w_reader: {
    title: 'Reader',
    body: (
      <>
        <span>Tipo di reader che RFID_Manager usa per questa postazione. Ogni tipo ha parametri e unità di potenza diversi:</span>
        <span><b>IMPINJ</b>: potenza in dBm per antenna (4 antenne). <b>CAEN</b>: potenza unica in mW. <b>NORDICID</b>: TX Level 0–19 a scala invertita.</span>
      </>
    ),
  },
  w_connection: {
    title: 'Connessione',
    body: <span>Come RFID_Manager raggiunge il reader: <b>TCP/IP</b> (indirizzo IP e porta) o <b>Serial</b> (porta COM / USB). Le opzioni dipendono dal reader.</span>,
  },
  w_channel: {
    title: 'Manager',
    body: <span>Programma che comanda il reader dalla pagina Encoding: <b>RFID_Manager</b> (comandi tramite DB) o <b>RFID_HUB</b>, installato sul PC a cui è collegato il reader. Con RFID_HUB si lavora solo dal browser di quel PC.</span>,
  },
  w_location: { title: 'Place', body: <span>Luogo fisico della postazione (anagrafica Places). Limita le Zone selezionabili.</span> },
  w_zone: { title: 'Zone', body: <span>Zona logica della postazione (anagrafica Zones), filtrata per il Place scelto.</span> },
  w_job_polling_interval: {
    title: 'Job polling interval (ms)',
    body: (
      <>
        <span>Ogni quanti millisecondi RFID_Manager controlla la tabella <b>jobs</b> per nuovi comandi (CONNECT, READ START, WRITE…). Valori <b>100–60000</b>.</span>
        <span>Più basso = risposta più rapida ai comandi della pagina Encoding, più interrogazioni al DB. Tipico: <b>500–1500</b>.</span>
      </>
    ),
  },
  w_active: { title: 'Attiva', body: <span>Solo le workstation attive possono essere scelte come workstation dell&apos;utente.</span> },

  // IMPINJ
  w_imp_ip: { title: 'Indirizzo IP', body: <span>Indirizzo del reader Impinj in rete (es. 192.168.0.100). RFID_Manager si collega via LLRP.</span> },
  w_imp_comport: { title: 'Porta COM', body: <span>Porta seriale del reader (es. COM3).</span> },
  imp_ant: { title: 'Antenna abilitata', body: <span>Le antenne non abilitate non vengono usate in lettura. Abilitare solo quelle collegate.</span> },
  imp_power: {
    title: 'Potenza antenna (dBm) — IMPINJ',
    body: (
      <>
        <span>Potenza di trasmissione dell&apos;antenna in <b>dBm</b>. Valori ammessi dal reader: circa <b>10 – 30 dBm</b> (fino a 31,5–32,5 dBm secondo il modello), a passi di 0,25 dB; RFID_Manager usa valori interi.</span>
        <Table
          head={['dBm', 'mW', 'Uso tipico']}
          rows={[
            [10, fmtMw(dbmToMw(10)), 'tag a contatto'],
            [15, fmtMw(dbmToMw(15)), 'encoding su banco'],
            [20, fmtMw(dbmToMw(20)), 'pochi cm – 1 m'],
            [23, fmtMw(dbmToMw(23)), ''],
            [25, fmtMw(dbmToMw(25)), ''],
            [27, fmtMw(dbmToMw(27)), ''],
            [30, fmtMw(dbmToMw(30)), 'massima distanza'],
            ['31,5', fmtMw(dbmToMw(31.5)), 'max di alcuni modelli'],
          ]}
        />
        <span>+3 dB ≈ potenza doppia. In Europa (ETSI) il limite è 2 W ERP: con antenne ad alto guadagno non superare ~30 dBm.</span>
      </>
    ),
  },
  imp_rssi: {
    title: 'RSSI min (dBm) — IMPINJ',
    body: (
      <>
        <span>Soglia di sensibilità in ricezione per l&apos;antenna, in <b>dBm</b> (valori negativi, es. <b>-70</b>).</span>
        <span>I tag con segnale più debole della soglia vengono ignorati. Più vicino a 0 (es. -50) = legge solo i tag vicini; più negativo (es. -80) = legge anche i tag lontani.</span>
        <span>Per l&apos;encoding di un tag alla volta conviene una soglia alta (-55 / -60) per escludere i tag vicini.</span>
      </>
    ),
  },
  w_imp_rfmode: {
    title: 'RF Mode — IMPINJ',
    body: (
      <>
        <span>Modalità RF (Mode Index): velocità del collegamento reader–tag contro robustezza alle interferenze.</span>
        <Table
          head={['Valore', 'Modalità']}
          rows={[
            [0, 'Max Throughput (veloce, poche interferenze)'],
            [1, 'Hybrid M2'],
            [2, 'Dense Reader M4'],
            [3, 'Dense Reader M8 (più robusto)'],
            [1000, 'Auto Set Dense Reader (default)'],
            [1002, 'Auto Set Dense Reader Deep Scan'],
            [1003, 'Auto Set Static Fast'],
            [1004, 'Auto Set Static Dense Reader'],
          ]}
        />
      </>
    ),
  },
  w_imp_searchmode: {
    title: 'Search Mode — IMPINJ',
    body: (
      <>
        <Table
          head={['Valore', 'Modalità']}
          rows={[
            [0, 'Reader Selected'],
            [1, 'Single Target: ogni tag letto una volta'],
            [2, 'Dual Target: rilegge continuamente (default)'],
            [3, 'Single Target With Suppression (TagFocus)'],
          ]}
        />
        <span>Per l&apos;encoding (lettura continua del tag sul banco) usare 2; per inventari con molti tag 1 o 3 con Session 1/2.</span>
      </>
    ),
  },
  w_imp_session: { title: 'Session — IMPINJ', body: <>{sessionText}<span>Valori: <b>0, 1, 2, 3</b>.</span></> },
  w_imp_population: {
    title: 'Population — IMPINJ',
    body: <span>Numero stimato di tag nel campo del reader (tipico <b>1–1000</b>). Il reader lo usa per regolare il Q dell&apos;anti-collisione: impostarlo vicino al numero reale di tag (es. 1–4 per l&apos;encoding, 100+ per gli inventari).</span>,
  },
  w_imp_suppression: {
    title: 'Suppression — IMPINJ',
    body: <span>Attiva = Single Target With Suppression: riduce le letture ripetute dello stesso tag (utile negli inventari). Disattiva = Dual Target, letture continue.</span>,
  },

  // CAEN
  w_cae_comport: { title: 'Porta COM — CAEN', body: <span>Porta seriale / USB-seriale del reader CAEN (es. COM3).</span> },
  w_cae_readerpower: {
    title: 'Potenza — CAEN (mW)',
    body: (
      <>
        <span>Potenza di trasmissione in <b>milliwatt</b>, unica per il reader. Il massimo dipende dal modello (verificare la scheda tecnica del reader): i modelli USB/desktop arrivano tipicamente a 100–500 mW, i fissi fino a 1–2 W.</span>
        <Table
          head={['mW', 'dBm']}
          rows={[10, 25, 50, 100, 200, 300, 500, 1000].map((m) => [m, fmt(mwToDbm(m))])}
        />
        <span>Se si imposta più del massimo, il reader rifiuta il valore o lo limita. Default di RFID_Manager: 50 mW.</span>
      </>
    ),
  },
  w_cae_readerqvalue: { title: 'Q Value — CAEN', body: qText },
  w_cae_readerreadcycle: {
    title: 'Read Cycle — CAEN',
    body: <span>Numero di cicli di inventory per ogni lettura. <b>0</b> = valore usato da RFID_Manager (lettura continua gestita da READ START / READ STOP).</span>,
  },
  w_cae_readersession: { title: 'Session — CAEN', body: <>{sessionText}<span>Valori: <b>S0, S1, S2, S3</b>.</span></> },

  // NORDICID
  w_nor_ip: { title: 'Indirizzo IP — NORDICID', body: <span>Indirizzo del reader Nordic ID in rete (es. 192.168.1.100).</span> },
  w_nor_port: { title: 'Porta — NORDICID', body: <span>Porta TCP del reader. Default Nordic ID: <b>4333</b>.</span> },
  w_nor_comport: { title: 'Porta COM — NORDICID', body: <span>Porta seriale del reader (es. COM3).</span> },
  w_nor_usb_path: { title: 'USB path — NORDICID', body: <span>Percorso del dispositivo USB, se il reader è collegato via USB nativa (alternativa alla porta COM).</span> },
  w_nor_connection_type: { title: 'Tipo connessione driver — NORDICID', body: <span>Tipo di connessione per il driver NurApi: USB, Serial o TCP.</span> },
  w_nor_model: {
    title: 'Modello — NORDICID',
    body: <span>Serve a convertire il TX Level in dBm / W: <b>Sampo S1</b> max 27 dBm (0,5 W), <b>Sampo S1 One</b> max 30 dBm (1 W).</span>,
  },
  w_nor_txlevel: {
    title: 'TX Level — NORDICID',
    body: (
      <>
        <span>Attenuazione rispetto alla potenza massima, <b>0–19</b> a passi di 1 dB. <b>Scala invertita</b>: 0 = potenza massima, 19 = minima.</span>
        <Table
          head={['TX Level', 'S1 dBm', 'S1 mW', 'S1 One dBm', 'S1 One mW']}
          rows={[0, 1, 3, 5, 7, 10, 13, 15, 17, 19].map((l) => [
            l, 27 - l, fmtMw(dbmToMw(27 - l)), 30 - l, fmtMw(dbmToMw(30 - l)),
          ])}
        />
      </>
    ),
  },
  w_nor_q: { title: 'Q — NORDICID', body: qText },
  w_nor_session: { title: 'Session — NORDICID', body: <>{sessionText}<span>Valori: <b>0, 1, 2, 3</b> (= S0…S3).</span></> },
  w_nor_rounds: { title: 'Rounds — NORDICID', body: <span>Round di inventory per ciclo: <b>0</b> = automatico, <b>1–10</b> = fisso. Più round = più probabilità di leggere tutti i tag, cicli più lunghi.</span> },
  w_nor_target: { title: 'Target — NORDICID', body: <span>Popolazione di tag interrogata: <b>0</b> = A, <b>1</b> = B. Con Session 0 normalmente A.</span> },
  w_nor_selected_antenna: { title: 'Antenna selezionata — NORDICID', body: <span><b>0</b> = automatica (usa la maschera antenne), <b>1–4</b> = solo quell&apos;antenna.</span> },
  w_nor_antenna_mask: {
    title: 'Antenna mask — NORDICID',
    body: (
      <>
        <span>Antenne abilitate come somma di bit: antenna 1 = <b>1</b>, 2 = <b>2</b>, 3 = <b>4</b>, 4 = <b>8</b>.</span>
        <span>Esempi: 1 = solo antenna 1, 3 = antenne 1+2, 15 = tutte e 4.</span>
      </>
    ),
  },
  w_nor_link_freq: {
    title: 'Link freq — NORDICID',
    body: <span>Frequenza di collegamento tag→reader in Hz: <b>160000</b>, <b>256000</b> o <b>320000</b>. RFID_Manager non la applica (resta quella del reader): valore informativo.</span>,
  },
  w_nor_rx_decoding: {
    title: 'RX decoding — NORDICID',
    body: <span>Codifica della risposta del tag: <b>0</b> = FM0, <b>1</b> = Miller 2, <b>2</b> = Miller 4, <b>3</b> = Miller 8 (più alto = più robusto e più lento). RFID_Manager non la applica: valore informativo.</span>,
  },
  w_nor_tx_modulation: {
    title: 'TX modulation — NORDICID',
    body: <span>Modulazione reader→tag: <b>0</b> = ASK, <b>1</b> = PR-ASK. RFID_Manager non la applica: valore informativo.</span>,
  },
  w_nor_rssimin: { title: 'RSSI min — NORDICID', body: <span>Soglia minima di segnale in dBm (es. -70): letture più deboli da scartare. Valore registrato nella workstation; al momento RFID_Manager non lo applica in lettura.</span> },
  w_nor_rssimax: { title: 'RSSI max — NORDICID', body: <span>Soglia massima di segnale in dBm (es. -20): letture più forti da scartare. Valore registrato nella workstation; al momento RFID_Manager non lo applica in lettura.</span> },

  // Filtro EPC
  w_epcfilter_enabled: { title: 'Filtro EPC', body: <span>Se abilitato, RFID_Manager considera solo i tag il cui EPC inizia con il prefisso indicato.</span> },
  w_epcfilter_prefix: { title: 'Prefisso EPC', body: <span>Inizio dell&apos;EPC in esadecimale (es. <b>3034</b> per gli SGTIN-96). Vuoto = nessun filtro.</span> },
};
