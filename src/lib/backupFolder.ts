'use client';

/** Cartella dei backup sul PC (File System Access API: Chrome ed Edge). Il browser la ricorda in IndexedDB. */
type Folder = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};
export type BackupFolder = Folder;
export interface BackupFile {
  name: string;
  size: number;
  date: Date;
}

const MODE = { mode: 'readwrite' } as const;
export const folderSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function store<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rfid-backup', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folder');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const r = action(open.result.transaction('folder', mode).objectStore('folder'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.transaction!.oncomplete = () => open.result.close();
    };
  });
}

export const savedFolder = () => store<Folder | undefined>('readonly', (s) => s.get('handle'));

export async function pickFolder(): Promise<Folder> {
  const f: Folder = await (window as any).showDirectoryPicker({ id: 'rfid-backup', ...MODE });
  await store('readwrite', (s) => s.put(f, 'handle'));
  return f;
}

export const hasAccess = async (f: Folder) => (await f.queryPermission(MODE)) === 'granted';
/** Va chiamata da un clic. */
export const askAccess = async (f: Folder) => (await hasAccess(f)) || (await f.requestPermission(MODE)) === 'granted';

/** Backup presenti nella cartella, dal più recente. */
export async function listBackups(f: Folder): Promise<BackupFile[]> {
  const list: BackupFile[] = [];
  for await (const h of f.values()) {
    if (h.kind !== 'file' || !/^rfid_db_.*\.(sql|dump)$/i.test(h.name)) continue;
    const file = await (h as FileSystemFileHandle).getFile();
    list.push({ name: file.name, size: file.size, date: new Date(file.lastModified) });
  }
  return list.sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** rfid_db_AAAAMMGG_HHMMSS.sql, come i backup fatti con pg_dump. */
export function backupName(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `rfid_db_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.sql`;
}

/** Scrive il backup; se si interrompe o non arriva alla riga finale, il file non resta nella cartella. */
export async function saveBackup(f: Folder, name: string, body: ReadableStream<Uint8Array>, end: string, onBytes: (n: number) => void) {
  const file = await f.getFileHandle(name, { create: true });
  let out: FileSystemWritableFileStream | null = null;
  const reader = body.getReader();
  try {
    out = await file.createWritable();
    const decoder = new TextDecoder();
    let size = 0;
    let tail = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await out.write(value as Uint8Array<ArrayBuffer>);
      size += value.length;
      tail = (tail + decoder.decode(value, { stream: true })).slice(-200);
      onBytes(size);
    }
    if (!tail.trimEnd().endsWith(end)) throw new Error('Il backup si è interrotto prima della fine.');
    await out.close();
  } catch (e) {
    await reader.cancel().catch(() => {});
    await out?.abort().catch(() => {});
    await f.removeEntry(name).catch(() => {});
    throw e;
  }
}
