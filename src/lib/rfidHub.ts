'use client';

/**
 * Collegamento diretto con RFID_HUB, il manager installato sul PC (WebSocket su 127.0.0.1).
 * Protocollo: C:\_RFID\RFID_HUB\docs\PROTOCOLLO.md
 */

export const HUB_PORT = 47800;
const TOKEN_KEY = 'rfidHubToken';
const CLIENT_KEY = 'rfidHubClient';
const RETRY_MS = 3000;

export type HubState = 'connecting' | 'offline' | 'unpaired' | 'ready';

export interface HubTag {
  epc: string;
  tid?: string;
  ant?: number;
  pwr?: number;
  rssi?: number;
  rssiMax?: number;
  count: number;
  first: string;
  last: string;
}

export interface HubDevice {
  dev: string;
  driver: string;
  state: 'disconnected' | 'connecting' | 'connected' | 'reading' | 'error';
  reader?: { model: string; serial: string; firmware: string };
  owner?: { name: string; client: string };
  session?: string;
  error?: string;
}

export interface HubSummary {
  session: string;
  active: boolean;
  reason: string;
  seq: number;
  unique: number;
  reads: number;
  tags: HubTag[];
}

export interface HubEvents {
  onState?: (state: HubState) => void;
  onDevice?: (device: HubDevice) => void;
  onTags?: (dev: string, session: string, seq: number, tags: HubTag[]) => void;
}

export class HubError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    Object.setPrototypeOf(this, HubError.prototype); // target ES5
    this.code = code;
  }
}

type Waiter = { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Identifica la scheda: dopo una riconnessione o un aggiornamento pagina ritrova il suo reader. */
export function hubClientId() {
  let id = sessionStorage.getItem(CLIENT_KEY);
  if (!id) sessionStorage.setItem(CLIENT_KEY, (id = randomId()));
  return id;
}

/**
 * Permesso del browser per parlare con i programmi di questo PC (richiesto ai siti HTTPS).
 * null se il browser non lo prevede: in quel caso il collegamento è libero.
 */
export async function localPermission(): Promise<PermissionStatus | null> {
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      return await navigator.permissions.query({ name: name as PermissionName });
    } catch {
      // nome non previsto da questa versione del browser
    }
  }
  return null;
}

export class RfidHub {
  private ws: WebSocket | null = null;
  private waiting = new Map<string, Waiter>();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  state: HubState = 'connecting';

  constructor(private events: HubEvents, private port = HUB_PORT) {}

  open() {
    if (this.closed || this.ws) return;
    const ws = new WebSocket(`ws://127.0.0.1:${this.port}/`);
    this.ws = ws;
    ws.onopen = () => this.hello();
    ws.onmessage = (e) => this.receive(e.data);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.waiting.forEach((w) => {
        clearTimeout(w.timer);
        w.reject(new HubError('offline', 'Collegamento con il manager interrotto'));
      });
      this.waiting.clear();
      if (this.closed) return;
      this.setState('offline');
      this.retry = setTimeout(() => this.open(), RETRY_MS);
    };
  }

  close() {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.ws?.close();
  }

  /** Primo collegamento: codice mostrato dalla finestra di RFID_HUB. */
  async pair(code: string, name: string) {
    const r = await this.send('pair', { code, name, client: hubClientId() });
    localStorage.setItem(TOKEN_KEY, r.token);
    this.ready(r);
  }

  /** Invia un comando e attende la risposta; in caso di rifiuto genera HubError con il codice del manager. */
  send(cmd: string, data: Record<string, unknown> = {}, timeoutMs = 20000): Promise<any> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new HubError('offline', 'Manager non collegato'));
    const id = randomId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new HubError('timeout', `${cmd}: nessuna risposta dal manager`));
      }, timeoutMs);
      this.waiting.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...data, id, cmd }));
    });
  }

  setup = (dev: string, driver: string, settings: object) => this.send('setup', { dev, driver, settings });
  connect = (dev: string): Promise<HubDevice> => this.send('connect', { dev }, 40000);
  disconnect = (dev: string) => this.send('disconnect', { dev });
  readStart = (dev: string): Promise<{ session: string }> => this.send('read.start', { dev });
  readStop = (dev: string): Promise<HubSummary> => this.send('read.stop', { dev });
  /** L'unico tag nel campo; errore se non ce n'è o sono più di uno. */
  singleTag = (dev: string): Promise<{ epc: string; tid?: string }> => this.send('tag.single', { dev });
  /** Cambia l'EPC del tag che ora ha l'EPC current; il manager rilegge per verifica. */
  write = (dev: string, current: string, epc: string): Promise<{ epc: string; previous: string; tid?: string }> =>
    this.send('write', { dev, current, epc }, 30000);
  getTags = (dev: string): Promise<HubSummary> => this.send('tags.get', { dev });

  private async hello() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return this.setState('unpaired');
    try {
      this.ready(await this.send('hello', { token, client: hubClientId() }));
    } catch (e) {
      if (e instanceof HubError && e.code === 'unauthorized') {
        localStorage.removeItem(TOKEN_KEY); // abbinamento revocato
        this.setState('unpaired');
      } else this.ws?.close();
    }
  }

  private ready(r: { devices: HubDevice[] }) {
    this.setState('ready');
    r.devices.forEach((d) => this.events.onDevice?.(d));
  }

  private receive(text: string) {
    const m = JSON.parse(text);
    if (m.ev === 'tags') this.events.onTags?.(m.dev, m.session, m.seq, m.tags);
    else if (m.ev === 'status') this.events.onDevice?.(m);
    else if (!m.ev) {
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      clearTimeout(w.timer);
      if (m.ok) w.resolve(m);
      else w.reject(new HubError(m.code, m.message));
    }
  }

  private setState(s: HubState) {
    this.state = s;
    this.events.onState?.(s);
  }
}
