/**
 * Dalla riga di workstations ai parametri per RFID_HUB, il manager locale.
 * Protocollo e parametri per marca: C:\_RFID\RFID_HUB\docs\PROTOCOLLO.md
 */

type Row = Record<string, any>;

const LOCAL_KEY = 'rfidHubLocal';

/** La colonna w_channel esiste nel DB (migrazione 2027-01-02_workstations_channel.sql)? */
export const hasChannel = (w: Row | null | undefined) => !!w && 'w_channel' in w;

/**
 * La workstation usa il manager locale? Decide workstations.w_channel; finché la colonna non c'è
 * vale la scelta di prova fatta su questo browser (pagina Encoding).
 */
export function usesLocalManager(w: Row | null | undefined): boolean {
  if (!w) return false;
  if (hasChannel(w)) return w.w_channel === 'local';
  return typeof window !== 'undefined' && localStorage.getItem(`${LOCAL_KEY}:${w.w_id}`) === '1';
}

export function setLocalTrial(wsId: number, on: boolean) {
  if (on) localStorage.setItem(`${LOCAL_KEY}:${wsId}`, '1');
  else localStorage.removeItem(`${LOCAL_KEY}:${wsId}`);
}

/** Identificativo del reader nel manager. */
export const deviceId = (wsId: number) => `r-${wsId}`;

/** Testo senza spazi né virgolette: alcuni valori di default del DB le contengono ('"S0"'). */
const text = (v: unknown) => String(v ?? '').replace(/"/g, '').trim();

/** Intero, oppure undefined se vuoto: in quel caso vale il default del manager. */
function int(w: Row, column: string): number | undefined {
  const t = text(w[column]);
  if (!t) return undefined;
  if (!/^-?\d+$/.test(t)) throw new Error(`Workstation ${w.w_id}: ${column} non è un numero intero ("${t}")`);
  return parseInt(t, 10);
}

const compact = (v: unknown) => text(v).toUpperCase().replace(/[\s/_-]/g, '');

/** Stessa regola di ReaderFactory (RFID_MANAGER): anche le diciture vecchie. */
function connection(v: unknown) {
  const c = compact(v);
  if (['TCP', 'TCPIP', 'LAN', 'ETHERNET'].includes(c)) return 'TCPIP';
  if (['SERIAL', 'COM', 'RS232'].includes(c)) return 'SERIAL';
  return c;
}

function nordicConnection(w: Row) {
  const main = connection(w.w_connection);
  const driver = connection(w.w_nor_connection_type);
  if (main === 'TCPIP') return 'TCPIP';
  if (main === 'SERIAL') return driver === 'USB' ? 'USB' : 'SERIAL';
  return driver;
}

/** RSSI 0 = nessuna soglia: inviato così com'è scarterebbe ogni lettura. */
const threshold = (v: number | undefined) => v || undefined;

export interface ReaderSetup {
  dev: string;
  driver: string;
  settings: Record<string, unknown>;
}

export function readerSetup(w: Row): ReaderSetup {
  const name = compact(w.w_reader);
  const driver = name === 'NORDIC' ? 'NORDICID' : name;
  let settings: Record<string, unknown>;

  switch (driver) {
    case 'CAEN': {
      const session = text(w.w_cae_readersession).toUpperCase();
      settings = {
        comPort: text(w.w_cae_comport),
        power: int(w, 'w_cae_readerpower'),
        q: int(w, 'w_cae_readerqvalue'),
        readCycle: int(w, 'w_cae_readerreadcycle'),
        session: /^[0-3]$/.test(session) ? `S${session}` : session || undefined,
      };
      break;
    }
    case 'IMPINJ':
      settings = {
        ip: text(w.w_imp_ip),
        antennas: [1, 2, 3, 4].map((port) => ({
          port,
          enabled: w[`w_imp_ant${port}`] === true,
          power: int(w, `w_imp_ant${port}_power`),
          rssiMin: int(w, `w_imp_ant${port}_rssi`),
        })),
        rfMode: int(w, 'w_imp_rfmode'),
        searchMode: int(w, 'w_imp_searchmode'),
        session: int(w, 'w_imp_session'),
        population: int(w, 'w_imp_population'),
        suppression: w.w_imp_suppression === true,
      };
      break;
    case 'NORDICID':
      settings = {
        connection: nordicConnection(w),
        ip: text(w.w_nor_ip) || undefined,
        port: int(w, 'w_nor_port'),
        comPort: text(w.w_nor_comport) || undefined,
        usbPath: text(w.w_nor_usb_path) || undefined,
        txLevel: int(w, 'w_nor_txlevel'),
        q: int(w, 'w_nor_q'),
        session: int(w, 'w_nor_session'),
        rounds: int(w, 'w_nor_rounds'),
        target: int(w, 'w_nor_target'),
        antenna: int(w, 'w_nor_selected_antenna'),
        antennaMask: int(w, 'w_nor_antenna_mask'),
        linkFreq: int(w, 'w_nor_link_freq'),
        rxDecoding: int(w, 'w_nor_rx_decoding'),
        txModulation: int(w, 'w_nor_tx_modulation'),
        rssiMin: threshold(int(w, 'w_nor_rssimin')),
        rssiMax: threshold(int(w, 'w_nor_rssimax')),
      };
      break;
    case 'SIMULATOR': // reader simulato del manager, per le prove
      settings = {};
      break;
    default:
      throw new Error(`Workstation ${w.w_id}: reader "${w.w_reader ?? ''}" non riconosciuto (IMPINJ, CAEN o NORDICID)`);
  }

  if (w.w_epcfilter_enabled === true) settings.epcPrefix = text(w.w_epcfilter_prefix).replace(/\s/g, '').toUpperCase() || undefined;
  return { dev: deviceId(w.w_id), driver, settings }; // i valori undefined non entrano nel JSON
}
