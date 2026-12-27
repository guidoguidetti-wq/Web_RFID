'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Copy, Loader2, Plus, Save, Search, ShieldAlert, Undo2, X } from 'lucide-react';
import { getStoredUser, useIsAdmin } from '@/lib/clientAuth';
import { cn } from '@/lib/utils';

interface UserSummary { usr_id: number; usr_name: string; count: number }
interface ConfigRow {
  config_key: string;
  config_value: string | null;
  config_group: string;
  description: string | null;
  updated_at?: string;
}
interface EditRow extends ConfigRow {
  _id: string;      // chiave locale stabile
  _new: boolean;    // record non ancora salvato
  _orig?: ConfigRow;
}

const inputCls = 'w-full rounded-md border border-input bg-background px-2 py-1 text-sm';
let seq = 0;
const toEdit = (r: ConfigRow): EditRow => ({ ...r, _id: `k:${r.config_key}`, _new: false, _orig: { ...r } });
const isDirty = (r: EditRow) =>
  r._new
    ? !!r.config_key.trim()
    : r.config_value !== r._orig!.config_value ||
      r.config_group !== r._orig!.config_group ||
      (r.description ?? '') !== (r._orig!.description ?? '');

export default function ConfigurazioniPage() {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [target, setTarget] = useState<number | null>(null);
  const [source, setSource] = useState<number | ''>('');
  const [rows, setRows] = useState<EditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saveDialog, setSaveDialog] = useState(false);
  const [propagate, setPropagate] = useState(false);

  useEffect(() => setReady(true), []);

  const loadUsers = useCallback(async () => {
    const res = await fetch('/api/configurations');
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Errore');
    setUsers(d);
    return d as UserSummary[];
  }, []);

  const loadRows = useCallback(async (uid: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/configurations?userId=${uid}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Errore');
      setRows((d as ConfigRow[]).map(toEdit));
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    loadUsers()
      .then((list) => {
        const me = getStoredUser()?.id;
        const first = list.find((u) => u.usr_id === me) ?? list[0];
        if (first) setTarget(first.usr_id);
      })
      .catch((e) => setMsg({ kind: 'error', text: e.message }));
  }, [isAdmin, loadUsers]);

  useEffect(() => {
    if (target != null) loadRows(target);
  }, [target, loadRows]);

  const dirty = useMemo(() => rows.filter(isDirty), [rows]);
  const targetUser = users.find((u) => u.usr_id === target);

  const changeTarget = (uid: number) => {
    if (dirty.length && !confirm(`Ci sono ${dirty.length} modifiche non salvate. Cambiare utente e perderle?`)) return;
    setMsg(null);
    setSource('');
    setTarget(uid);
  };

  const update = (id: string, patch: Partial<ConfigRow>) =>
    setRows((prev) => prev.map((r) => (r._id === id ? { ...r, ...patch } : r)));

  const addRow = () => {
    setText('');
    setRows((prev) => [
      { _id: `new:${++seq}`, _new: true, config_key: '', config_value: '', config_group: 'general', description: '' },
      ...prev,
    ]);
  };

  const undo = (r: EditRow) =>
    r._new ? setRows((prev) => prev.filter((x) => x._id !== r._id)) : update(r._id, { ...r._orig! });

  // ─── Copia da ─────────────────────────────────────────────────────────────
  const copyFrom = async (overwrite = false): Promise<void> => {
    if (target == null || source === '') return;
    const src = users.find((u) => u.usr_id === source);
    if (!overwrite && dirty.length && !confirm(`Ci sono ${dirty.length} modifiche non salvate che andranno perse. Continuare?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/configurations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'copy', from: source, to: target, overwrite }),
      });
      const d = await res.json();
      if (res.status === 409) {
        setBusy(false);
        const ok = confirm(
          `L'utente ${targetUser?.usr_name} ha già ${d.existing} record di configurazione.\n\n` +
            `Sovrascriverli tutti con i ${src?.count ?? ''} record di ${src?.usr_name}?`
        );
        if (ok) return copyFrom(true);
        return;
      }
      if (!res.ok) throw new Error(d.error || 'Errore nella copia');
      setMsg({ kind: 'ok', text: `Copiati ${d.copied} record da ${src?.usr_name} a ${targetUser?.usr_name}${d.replaced ? ` (sostituiti ${d.replaced})` : ''}.` });
      setSource('');
      await Promise.all([loadRows(target), loadUsers()]);
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  // ─── Salva ────────────────────────────────────────────────────────────────
  const openSave = () => {
    const keys = dirty.map((r) => r.config_key.trim().toLowerCase());
    const dup = keys.find((k, i) => keys.indexOf(k) !== i) ??
      dirty.filter((r) => r._new).map((r) => r.config_key.trim().toLowerCase())
        .find((k) => rows.some((x) => !x._new && x.config_key.toLowerCase() === k));
    if (dup) {
      setMsg({ kind: 'error', text: `La chiave "${dup}" è già presente.` });
      return;
    }
    setPropagate(false);
    setSaveDialog(true);
  };

  const save = async () => {
    if (target == null) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/configurations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: target,
          propagate,
          rows: dirty.map(({ config_key, config_value, config_group, description }) => ({
            config_key: config_key.trim(), config_value, config_group, description,
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Errore nel salvataggio');
      setSaveDialog(false);
      setMsg({
        kind: 'ok',
        text: propagate
          ? `Salvati ${d.saved} record e propagati a tutti gli utenti (${d.users}).`
          : `Salvati ${d.saved} record per ${targetUser?.usr_name}.`,
      });
      await Promise.all([loadRows(target), loadUsers()]);
    } catch (e: any) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const visible = useMemo(() => {
    const t = text.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter((r) =>
      r._new || [r.config_key, r.config_value, r.config_group, r.description].some((v) => (v ?? '').toLowerCase().includes(t))
    );
  }, [rows, text]);

  if (!ready) return null;

  if (!isAdmin) {
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-4 p-8">
        <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <ShieldAlert className="size-5" /> La gestione delle configurazioni è riservata agli utenti admin.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-3">
          <button onClick={() => router.push('/utenti')} className="mt-1 text-muted-foreground hover:text-foreground" title="Torna a Utenti">
            <ArrowLeft className="size-5" />
          </button>
          <div>
            <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Setup · Utenti</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Configurazioni utente</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Parametri della tabella configurations, per utente.</p>
          </div>
        </div>
      </div>

      {/* Utente, copia da */}
      <div className="flex flex-wrap items-end gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <label className="grid min-w-56 gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Utente</span>
          <select className={inputCls + ' py-2'} value={target ?? ''} onChange={(e) => changeTarget(Number(e.target.value))} disabled={busy}>
            {users.map((u) => (
              <option key={u.usr_id} value={u.usr_id}>{u.usr_name} ({u.count} record)</option>
            ))}
          </select>
        </label>
        <div className="mx-2 hidden h-10 w-px bg-border sm:block" />
        <label className="grid min-w-56 gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Copia da</span>
          <select className={inputCls + ' py-2'} value={source} onChange={(e) => setSource(e.target.value ? Number(e.target.value) : '')} disabled={busy}>
            <option value="">Seleziona utente origine…</option>
            {users.filter((u) => u.usr_id !== target).map((u) => (
              <option key={u.usr_id} value={u.usr_id} disabled={u.count === 0}>
                {u.usr_name} ({u.count} record)
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => copyFrom()}
          disabled={source === '' || busy}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          <Copy className="size-4" /> Copia
        </button>
      </div>

      {msg && (
        <p className={cn('rounded-xl border p-3 text-sm', msg.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700')}>
          {msg.text}
        </p>
      )}

      {/* Griglia */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="flex min-w-56 flex-1 items-center gap-2">
            <Search className="size-4 text-muted-foreground" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Cerca chiave, valore, gruppo…" className="flex-1 border-0 bg-transparent text-sm outline-none" />
          </div>
          <button onClick={addRow} disabled={target == null || busy} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50">
            <Plus className="size-4" /> Nuovo record
          </button>
          <button
            onClick={openSave}
            disabled={!dirty.length || busy}
            className="flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/85 disabled:opacity-50"
          >
            <Save className="size-4" /> Salva{dirty.length ? ` (${dirty.length})` : ''}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-3 py-2.5 font-medium">Gruppo</th>
                <th className="px-3 py-2.5 font-medium">Chiave</th>
                <th className="px-3 py-2.5 font-medium">Valore</th>
                <th className="px-3 py-2.5 font-medium">Descrizione</th>
                <th className="px-3 py-2.5 font-medium">Aggiornato</th>
                <th className="w-10 px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((r) => {
                const changed = isDirty(r);
                return (
                  <tr key={r._id} className={cn(changed && 'bg-amber-50')}>
                    <td className="w-36 px-3 py-1.5">
                      <input className={inputCls} value={r.config_group} onChange={(e) => update(r._id, { config_group: e.target.value })} />
                    </td>
                    <td className="w-56 px-3 py-1.5">
                      {r._new ? (
                        <input className={inputCls + ' font-mono'} autoFocus value={r.config_key} placeholder="Chiave" onChange={(e) => update(r._id, { config_key: e.target.value })} />
                      ) : (
                        <span className="font-mono text-xs">{r.config_key}</span>
                      )}
                    </td>
                    <td className="w-56 px-3 py-1.5">
                      <input
                        className={inputCls + ' font-mono'}
                        type={/password|pwd|secret/i.test(r.config_key) ? 'password' : 'text'}
                        autoComplete="off"
                        value={r.config_value ?? ''}
                        onChange={(e) => update(r._id, { config_value: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input className={inputCls} value={r.description ?? ''} onChange={(e) => update(r._id, { description: e.target.value })} />
                    </td>
                    <td className="px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {r.updated_at ? new Date(r.updated_at).toLocaleString('it-IT') : r._new ? 'nuovo' : '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      {changed && (
                        <button onClick={() => undo(r)} title={r._new ? 'Rimuovi riga' : 'Annulla modifica'} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted">
                          {r._new ? <X className="size-4" /> : <Undo2 className="size-4" />}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && <p className="p-8 text-center text-sm text-muted-foreground">Caricamento…</p>}
        {!loading && rows.length === 0 && (
          <p className="p-8 text-center text-sm text-muted-foreground">Nessuna configurazione per questo utente. Usa “Copia da” oppure “Nuovo record”.</p>
        )}
      </div>

      {saveDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => !busy && setSaveDialog(false)}>
          <div className="grid w-full max-w-md gap-4 rounded-2xl border border-border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Confermi il salvataggio?</h2>
            <p className="text-sm text-muted-foreground">
              {dirty.length} record modificati o nuovi per <span className="font-medium text-foreground">{targetUser?.usr_name}</span>:
            </p>
            <ul className="max-h-40 overflow-y-auto rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs">
              {dirty.map((r) => (
                <li key={r._id} className="truncate">
                  {r.config_key} = {r.config_value ?? ''}
                </li>
              ))}
            </ul>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 text-sm">
              <input type="checkbox" className="mt-0.5" checked={propagate} onChange={(e) => setPropagate(e.target.checked)} />
              <span>
                <span className="font-medium">Propaga a tutti gli utenti</span>
                <span className="block text-xs text-muted-foreground">
                  Scrive questi {dirty.length} record anche per gli altri {Math.max(users.length - 1, 0)} utenti (li aggiunge o ne sovrascrive il valore).
                </span>
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSaveDialog(false)} disabled={busy} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted">
                Annulla
              </button>
              <button onClick={save} disabled={busy} className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/85">
                {busy && <Loader2 className="size-4 animate-spin" />} {propagate ? 'Salva e propaga' : 'Salva'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
