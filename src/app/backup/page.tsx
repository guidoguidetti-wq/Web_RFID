'use client';

import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, FolderOpen, RefreshCw } from 'lucide-react';
import {
  askAccess, backupName, folderSupported, hasAccess, listBackups, pickFolder, saveBackup, savedFolder,
  type BackupFile, type BackupFolder,
} from '@/lib/backupFolder';
import { useIsAdmin } from '@/lib/clientAuth';
import { BACKUP_END } from '@/lib/dbBackup';

const nf = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });
const size = (n: number) => (n < 1e6 ? `${nf.format(n / 1e3)} KB` : `${nf.format(n / 1e6)} MB`);

const button =
  'inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50';
const primary =
  'inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/85 disabled:opacity-50';

export default function BackupPage() {
  const admin = useIsAdmin();
  const [supported, setSupported] = useState(true);
  const [folder, setFolder] = useState<BackupFolder | null>(null);
  const [open, setOpen] = useState(false); // il browser ha dato accesso alla cartella
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [bytes, setBytes] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (f: BackupFolder) => {
    setFolder(f);
    const access = await hasAccess(f);
    setOpen(access);
    setFiles(access ? await listBackups(f) : []);
  }, []);

  const fail = (e: any) => {
    if (e?.name !== 'AbortError') setMsg({ ok: false, text: e?.name === 'NotFoundError' ? 'Cartella non trovata: scegline un’altra.' : e.message }); // AbortError = scelta annullata
  };

  useEffect(() => {
    setSupported(folderSupported());
    if (folderSupported()) savedFolder().then((f) => (f ? load(f) : undefined)).catch(fail);
  }, [load]);

  const choose = async () => {
    setMsg(null);
    try {
      await load(await pickFolder());
    } catch (e) {
      fail(e);
    }
  };

  const reopen = async () => {
    setMsg(null);
    try {
      if (folder && (await askAccess(folder))) await load(folder);
    } catch (e) {
      fail(e);
    }
  };

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folder) return;
    setMsg(null);
    setBytes(0);
    setBusy(true);
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error || `Errore del sito (${res.status})`);
      const name = backupName();
      await saveBackup(folder, name, res.body, BACKUP_END, setBytes);
      setPassword('');
      setMsg({ ok: true, text: `Backup salvato: ${name}` });
    } catch (err: any) {
      setMsg({ ok: false, text: `Backup non riuscito: ${err.message}` });
    } finally {
      setBusy(false);
      await load(folder).catch(fail);
    }
  };

  if (!admin) return <p className="p-6 text-sm text-muted-foreground">Il backup del database è riservato agli utenti admin.</p>;

  return (
    <div className="grid max-w-5xl gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Backup Data Base</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Salva in una cartella di questo PC una copia completa del database, struttura e dati. Il file contiene anche gli utenti e le password: conservalo in un
          posto sicuro.
        </p>
      </div>

      {!supported ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm">Questo browser non può salvare in una cartella: usa Chrome o Edge.</p>
      ) : (
        <>
          <section className="grid gap-4 rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="mr-auto text-sm">
                Cartella dei backup: <b>{folder ? folder.name : 'da scegliere'}</b>
              </p>
              {folder && !open && (
                <button type="button" onClick={reopen} className={primary}>
                  <FolderOpen className="size-4" /> Consenti l’accesso
                </button>
              )}
              <button type="button" onClick={choose} disabled={busy} className={folder ? button : primary}>
                <FolderOpen className="size-4" /> {folder ? 'Cambia cartella' : 'Scegli cartella'}
              </button>
            </div>
            {open && (
              <form onSubmit={run} className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
                <label className="text-sm font-medium">
                  La tua password
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    disabled={busy}
                    className="mt-1.5 block h-10 w-64 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </label>
                <button className={primary} disabled={busy || !password}>
                  {busy ? <RefreshCw className="size-4 animate-spin" /> : <DatabaseBackup className="size-4" />}
                  {busy ? `In corso… ${size(bytes)}` : 'Esegui backup'}
                </button>
              </form>
            )}
            {msg && (
              <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-green-700' : 'text-sm text-red-700'}>
                {msg.text}
              </p>
            )}
          </section>

          {open && (
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <h2 className="border-b border-border px-5 py-3 font-semibold">Backup eseguiti ({files.length})</h2>
              {files.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">Nessun backup in questa cartella.</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2 font-medium">Data</th>
                      <th className="px-5 py-2 font-medium">File</th>
                      <th className="px-5 py-2 text-right font-medium">Dimensione</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {files.map((f) => (
                      <tr key={f.name}>
                        <td className="px-5 py-2 whitespace-nowrap tabular-nums">{f.date.toLocaleString('it-IT')}</td>
                        <td className="px-5 py-2 font-mono break-all">{f.name}</td>
                        <td className="px-5 py-2 text-right whitespace-nowrap tabular-nums">{size(f.size)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
