'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Download, Upload, Wifi, WifiOff, Play, Square, ClipboardList, X, RefreshCw, Eye, EyeOff, Save, FileUp } from 'lucide-react';
import { useIsAdmin } from '@/lib/clientAuth';

const STORAGE_KEY = 'interfacce_config';
const CRON_KEY    = 'interfacce_cron';

interface FtpConfig {
  host: string;
  port: string;
  user: string;
  password: string;
  security: 'auto' | 'none' | 'explicit' | 'implicit';
  insecureCert: boolean;
}

interface ImporterSection {
  filePrefix: string;
  timingMs: string;
}

interface Config {
  ftp: FtpConfig;
  cronIntervalSec: string;
  products: ImporterSection;
  items: ImporterSection;
  checklists: ImporterSection;
  workOrders: ImporterSection;
}

const defaultConfig: Config = {
  ftp: { host: '', port: '21', user: '', password: '', security: 'auto', insecureCert: false },
  cronIntervalSec: '60',
  products:   { filePrefix: 'PRO_', timingMs: '0' },
  items:      { filePrefix: 'EPC_', timingMs: '0' },
  checklists: { filePrefix: 'CHK_', timingMs: '0' },
  workOrders: { filePrefix: 'WO_',  timingMs: '0' },
};

const templateMap: Record<keyof Omit<Config, 'ftp' | 'cronIntervalSec'>, string> = {
  products:   '/api/products/template',
  items:      '/Templates/EPC_.csv',
  checklists: '/Templates/CHK_.csv',
  workOrders: '/Templates/WO_.csv',
};

const sectionLabels: Record<keyof Omit<Config, 'ftp' | 'cronIntervalSec'>, string> = {
  products:   'Products',
  items:      'Items',
  checklists: 'Checklists',
  workOrders: 'Work Orders',
};

const sectionHints: Partial<Record<keyof Omit<Config, 'ftp' | 'cronIntervalSec'>, string>> = {
  workOrders: 'testata + dettagli',
};

// tipo di file per l'import da file locale
const sectionKind: Record<keyof Omit<Config, 'ftp' | 'cronIntervalSec'>, string> = {
  products:   'PRO',
  items:      'EPC',
  checklists: 'CHK',
  workOrders: 'WO',
};

interface LogEntry { time: string; msg: string; ok: boolean; }

export default function InterfaccePage() {
  const isAdmin = useIsAdmin();
  const [protocol, setProtocol] = useState<'ftp' | 'sftp'>('ftp');
  const [showPwd, setShowPwd]   = useState(false);
  // Parametri FTP: salvati nel DB (app_settings), modificabili solo dagli admin
  const [ftpAdmin, setFtpAdmin]     = useState(false);
  const [ftpHasPwd, setFtpHasPwd]   = useState(false);
  const [ftpSaved, setFtpSaved]     = useState<FtpConfig>(defaultConfig.ftp);
  const [ftpSaving, setFtpSaving]   = useState(false);
  const [config, setConfig]     = useState<Config>(defaultConfig);
  const [cronActive, setCronActive] = useState(false);
  const [lastRun, setLastRun]       = useState<string>('');
  const [importing, setImporting]   = useState(false);
  const [log, setLog]               = useState<LogEntry[]>([]);
  // configurations.WO_Generate_Checklist dell'utente: l'import WO_ genera anche la checklist (codice = WO)
  const [woChecklist, setWoChecklist] = useState<boolean | null>(null);
  const [woChecklistSaving, setWoChecklistSaving] = useState(false);
  const [dbLogOpen, setDbLogOpen]   = useState(false);
  const [dbLog, setDbLog]           = useState<any[]>([]);
  const [dbLogLoading, setDbLogLoading] = useState(false);

  const cronRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // keep a ref in sync so the interval callback always sees fresh config
  const configRef = useRef<Config>(config);
  useEffect(() => { configRef.current = config; }, [config]);

  useEffect(() => {
    fetch('/api/configurations/user?key=WO_Generate_Checklist')
      .then(r => r.json())
      .then(d => { if (!d.error) setWoChecklist(d.value !== '0'); })
      .catch(() => {});
  }, []);

  const toggleWoChecklist = async (on: boolean) => {
    setWoChecklistSaving(true);
    try {
      const r = await fetch('/api/configurations/user', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'WO_Generate_Checklist', value: on ? '1' : '0' }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Errore salvataggio');
      setWoChecklist(d.value !== '0');
    } catch (e: any) {
      addLog(`Parametro checklist WO non salvato: ${e.message}`, false);
    } finally {
      setWoChecklistSaving(false);
    }
  };

  // ─── Persist / restore ────────────────────────────────────────────────────

  useEffect(() => {
    let localFtp: Partial<FtpConfig> | null = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        localFtp = parsed.ftp ?? null;
        // migrate: add cronIntervalSec if missing from old saved config; i parametri FTP arrivano dal DB
        const restored = { ...defaultConfig, ...parsed, ftp: defaultConfig.ftp };
        configRef.current = restored;
        setConfig(restored);
      }
    } catch { /* noop */ }

    loadFtpSettings(localFtp);

    // restore cron state
    try {
      const cronSaved = localStorage.getItem(CRON_KEY);
      if (cronSaved) {
        const { active } = JSON.parse(cronSaved);
        if (active) {
          // small delay so configRef is populated first
          setTimeout(() => startCronInternal(), 200);
        }
      }
    } catch { /* noop */ }
  }, []);

  // ─── Config helpers ───────────────────────────────────────────────────────

  const saveConfig = useCallback((updated: Config) => {
    configRef.current = updated;
    setConfig(updated);
    // nel browser restano solo prefissi, tempi e intervallo cron; i parametri FTP stanno nel DB
    const { ftp: _ftp, ...local } = updated;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
  }, []);

  const applyFtp = (data: any) => {
    const ftp: FtpConfig = {
      host: data.host ?? '',
      port: data.port ?? '21',
      user: data.user ?? '',
      password: data.password ?? '',
      security: data.security ?? 'auto',
      insecureCert: !!data.insecureCert,
    };
    setFtpAdmin(!!data.admin);
    setFtpHasPwd(!!data.hasPassword);
    setFtpSaved(ftp);
    const updated = { ...configRef.current, ftp };
    configRef.current = updated;
    setConfig(updated);
  };

  const putFtp = async (ftp: Partial<FtpConfig>) => {
    const res = await fetch('/api/settings/ftp', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ftp),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    applyFtp(data);
  };

  /** Legge i parametri FTP dal DB; se il DB è vuoto e il browser ha ancora i vecchi valori, un admin li sposta nel DB. */
  const loadFtpSettings = async (localFtp: Partial<FtpConfig> | null) => {
    try {
      const res = await fetch('/api/settings/ftp');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      if (!data.host && localFtp?.host && data.admin) {
        await putFtp({ ...defaultConfig.ftp, ...localFtp });
        addLog('Parametri FTP spostati dal browser al DB', true);
      } else {
        applyFtp(data);
      }
      // i vecchi parametri FTP salvati nel browser non servono più (password compresa)
      if (localFtp && (data.host || data.admin)) {
        try {
          const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
          delete saved.ftp;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
        } catch { /* noop */ }
      }
    } catch (e: any) {
      addLog(`Lettura parametri FTP: ${e.message}`, false);
    }
  };

  const setFtp = <K extends keyof FtpConfig>(field: K, value: FtpConfig[K]) => {
    const updated = { ...configRef.current, ftp: { ...configRef.current.ftp, [field]: value } };
    configRef.current = updated;
    setConfig(updated);
  };

  const ftpDirty = (Object.keys(ftpSaved) as (keyof FtpConfig)[]).some(k => config.ftp[k] !== ftpSaved[k]);

  const handleSaveFtp = async () => {
    setFtpSaving(true);
    try {
      await putFtp(configRef.current.ftp);
      addLog('Parametri FTP salvati', true);
    } catch (e: any) {
      addLog(`Salvataggio parametri FTP: ${e.message}`, false);
    } finally {
      setFtpSaving(false);
    }
  };

  const setSection = (key: keyof Omit<Config, 'ftp' | 'cronIntervalSec'>, field: keyof ImporterSection, value: string) =>
    saveConfig({ ...configRef.current, [key]: { ...configRef.current[key], [field]: value } });

  const setCronSec = (value: string) =>
    saveConfig({ ...configRef.current, cronIntervalSec: value });

  // ─── Import logic ─────────────────────────────────────────────────────────

  const addLog = (msg: string, ok: boolean) => {
    const time = new Date().toLocaleTimeString('it-IT');
    setLog(prev => [{ time, msg, ok }, ...prev.slice(0, 99)]);
    // persist to DB — fire and forget
    try {
      const userStr = localStorage.getItem('user');
      const logUser = userStr ? (JSON.parse(userStr)?.name ?? 'system') : 'system';
      fetch('/api/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log_user: logUser, log_section: 'Importers', log_text: msg }),
      }).catch(() => { /* noop */ });
    } catch { /* noop */ }
  };

  const runImport = useCallback(async (prefix?: string) => {
    const cfg = configRef.current;
    if (!cfg.ftp.host) {
      addLog('Host FTP non configurato', false);
      return;
    }
    setImporting(true);
    const now = new Date().toLocaleTimeString('it-IT');
    setLastRun(now);
    localStorage.setItem(CRON_KEY, JSON.stringify({ active: cronRef.current !== null }));

    try {
      const storedUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
      const res = await fetch('/api/ftp/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefix:   prefix ?? null,
          logUser:  storedUser?.name ?? 'system',
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        addLog(`Errore FTP: ${data.error || res.statusText}`, false);
        return;
      }

      if (data.message) {
        addLog(data.message, true);
        return;
      }

      for (const r of data.results ?? []) {
        const ok = !r.status.startsWith('errore');
        const movedInfo = r.moved ? ` → ${r.moved}` : '';
        addLog(`[${r.file}] ${r.rows} righe — ${r.status}${movedInfo}`, ok);
        for (const err of r.errors ?? []) {
          addLog(`  ↳ ${err}`, false);
        }
      }
    } catch (e: any) {
      addLog(`Errore di rete: ${e.message}`, false);
    } finally {
      setImporting(false);
    }
  }, []);

  // ─── Cron ─────────────────────────────────────────────────────────────────

  const startCronInternal = useCallback(() => {
    if (cronRef.current) clearInterval(cronRef.current);
    const sec = Number(configRef.current.cronIntervalSec) || 60;
    runImport(); // fire immediately
    cronRef.current = setInterval(() => runImport(), sec * 1000);
    setCronActive(true);
    localStorage.setItem(CRON_KEY, JSON.stringify({ active: true }));
  }, [runImport]);

  const handleStartCron = () => {
    if (!configRef.current.ftp.host) {
      addLog('Configura prima l\'host FTP', false);
      return;
    }
    startCronInternal();
  };

  const handleStopCron = useCallback(() => {
    if (cronRef.current) { clearInterval(cronRef.current); cronRef.current = null; }
    setCronActive(false);
    localStorage.setItem(CRON_KEY, JSON.stringify({ active: false }));
    addLog('Cron disattivato', true);
  }, []);

  // cleanup on unmount
  useEffect(() => () => { if (cronRef.current) clearInterval(cronRef.current); }, []);

  // ─── DB Log viewer ───────────────────────────────────────────────────────

  const fetchDbLog = async () => {
    setDbLogLoading(true);
    try {
      const res = await fetch('/api/log?limit=200');
      if (res.ok) setDbLog(await res.json());
    } catch { /* noop */ } finally {
      setDbLogLoading(false);
    }
  };

  const openDbLog = () => {
    setDbLogOpen(true);
    fetchDbLog();
  };

  // ─── Template export ──────────────────────────────────────────────────────

  const handleExportTemplate = (section: keyof Omit<Config, 'ftp' | 'cronIntervalSec'>) => {
    const a = document.createElement('a');
    a.href = templateMap[section];
    a.download = section === 'products' ? 'PRO_.csv' : (templateMap[section].split('/').pop() || 'template.csv');
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };

  const sections = (['products', 'items', 'checklists', 'workOrders'] as const);

  // ─── Import da file locale ────────────────────────────────────────────────
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const handleLocalFile = async (section: (typeof sections)[number], file: File) => {
    setImporting(true);
    try {
      const content = await file.text();
      const storedUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
      const res = await fetch('/api/import/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: sectionKind[section], fileName: file.name, content, logUser: storedUser?.name ?? 'system' }),
      });
      const data = await res.json();
      if (!res.ok) {
        addLog(`[${file.name}] errore: ${data.error || res.statusText}`, false);
      } else {
        addLog(`[${file.name}] ${data.rows} righe — ${data.status} (file locale)`, true);
        for (const err of data.errors ?? []) addLog(`  ↳ ${err}`, false);
      }
    } catch (e: any) {
      addLog(`[${file.name}] errore: ${e.message}`, false);
    } finally {
      setImporting(false);
      const input = fileInputs.current[section];
      if (input) input.value = '';
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="flex justify-between items-center mb-3">
        <h1 className="text-2xl font-bold text-gray-800">Interfacce</h1>
        <button
          onClick={openDbLog}
          className="flex items-center gap-2 px-3 py-1.5 bg-slate-600 text-white text-sm rounded-lg hover:bg-slate-700 transition-colors"
        >
          <ClipboardList size={15} /> Log DB
        </button>
      </div>

      {/* Importers card */}
      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 mb-4">
        <h2 className="text-lg font-semibold text-gray-700 mb-2">Importers</h2>

        {/* ── Header bar: protocol + cron controls ── */}
        <div className="flex flex-wrap items-center gap-3 mb-3 pb-3 border-b border-gray-100">

          {/* Protocol buttons */}
          <button
            onClick={() => setProtocol('ftp')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-medium transition-colors ${
              protocol === 'ftp'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-gray-600 border-gray-300 hover:border-blue-400'
            }`}
          >
            <Wifi size={14} /> FTP
          </button>
          <button
            disabled
            title="Non disponibile"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-medium bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
          >
            <WifiOff size={14} /> SFTP <span className="text-xs">(presto)</span>
          </button>

          <span className="text-gray-200">|</span>

          {/* Cron Start / Stop */}
          <button
            onClick={handleStartCron}
            disabled={cronActive || importing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-medium hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Play size={14} /> Start Cron
          </button>
          <button
            onClick={handleStopCron}
            disabled={!cronActive}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Square size={14} /> Stop Cron
          </button>

          {/* Interval input */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500 whitespace-nowrap">ogni</span>
            <input
              type="number"
              min={5}
              className="w-16 px-2 py-1.5 border border-gray-300 rounded-lg text-sm text-center focus:outline-none focus:border-blue-400"
              value={config.cronIntervalSec}
              onChange={e => setCronSec(e.target.value)}
            />
            <span className="text-xs text-gray-500">sec</span>
          </div>

          {/* Status */}
          <div className="ml-auto flex flex-col items-end text-xs leading-tight">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${cronActive ? 'bg-green-500 animate-pulse' : 'bg-gray-300'}`}></span>
              <span className={cronActive ? 'text-green-600 font-medium' : 'text-gray-400'}>
                {cronActive
                  ? `Timer attivo ogni ${config.cronIntervalSec} sec`
                  : 'Cron inattivo'}
              </span>
            </div>
            {lastRun && (
              <span className="text-gray-400 mt-0.5">Ultima att.: {lastRun}</span>
            )}
          </div>
        </div>

        {/* FTP Config */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-2">
          {(
            [
              { field: 'host'     as const, label: 'Host' },
              { field: 'port'     as const, label: 'Port' },
              { field: 'user'     as const, label: 'User' },
              { field: 'password' as const, label: 'Password' },
            ] as const
          ).map(({ field, label }) => (
            <div key={field}>
              <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
              <div className="relative">
                <input
                  type={field === 'password' && !(ftpAdmin && showPwd) ? 'password' : 'text'}
                  disabled={!ftpAdmin}
                  className={`w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-blue-400 disabled:bg-gray-50 disabled:text-gray-500 ${field === 'password' && ftpAdmin ? 'pr-9' : ''}`}
                  value={config.ftp[field]}
                  onChange={e => setFtp(field, e.target.value)}
                  placeholder={field === 'port' ? '21' : field === 'password' && !ftpAdmin && ftpHasPwd ? '•••••••• (impostata)' : label}
                  autoComplete={field === 'password' ? 'new-password' : 'off'}
                />
                {field === 'password' && ftpAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowPwd(v => !v)}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-gray-400 hover:text-gray-600"
                    title={showPwd ? 'Nascondi password' : 'Mostra password'}
                    aria-label={showPwd ? 'Nascondi password' : 'Mostra password'}
                  >
                    {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Sicurezza</label>
            <select
              className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:border-blue-400"
              value={config.ftp.security}
              disabled={!ftpAdmin}
              onChange={e => setFtp('security', e.target.value as FtpConfig['security'])}
            >
              <option value="auto">Automatica (FTPS se richiesto)</option>
              <option value="explicit">FTPS esplicito (TLS)</option>
              <option value="implicit">FTPS implicito (porta 990)</option>
              <option value="none">FTP senza cifratura</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600 pb-2">
            <input
              type="checkbox"
              checked={config.ftp.insecureCert}
              disabled={!ftpAdmin}
              onChange={e => setFtp('insecureCert', e.target.checked)}
            />
            Accetta certificato non verificato
          </label>
          {ftpAdmin ? (
            <button
              type="button"
              onClick={handleSaveFtp}
              disabled={!ftpDirty || ftpSaving}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Save size={14} /> {ftpSaving ? 'Salvataggio…' : 'Salva parametri FTP'}
            </button>
          ) : (
            <span className="text-xs text-gray-400 pb-2">Parametri FTP modificabili solo dagli admin.</span>
          )}
          <span className="text-xs text-gray-400 pb-2">
            File letti da <code>imports</code>; dopo l&apos;import spostati in <code>imports/elapsed</code> (ok) o <code>imports/failed</code> (errore).
          </span>
        </div>

      </div>

      {/* Comandi importers (sinistra) + Import Log (destra) */}
      <div className="grid grid-cols-1 lg:grid-cols-[640px_minmax(0,1fr)] gap-4 items-stretch">
        <div className="bg-white rounded-xl shadow border border-gray-200 p-3 space-y-2">
          {sections.map(sectionKey => (
            <div key={sectionKey} className="border border-gray-100 rounded-lg px-3 py-2 bg-gray-50">
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-24 shrink-0 leading-tight">
                  <h3 className="text-sm font-semibold text-gray-700">{sectionLabels[sectionKey]}</h3>
                  {sectionHints[sectionKey] && (
                    <span className="text-[10px] text-gray-400">{sectionHints[sectionKey]}</span>
                  )}
                </div>
                <label className="flex items-center gap-1 text-[11px] text-gray-500">
                  Prefisso
                  <input
                    type="text"
                    className="w-16 px-2 py-1 border border-gray-300 rounded-md text-xs focus:outline-none focus:border-blue-400"
                    value={config[sectionKey].filePrefix}
                    onChange={e => setSection(sectionKey, 'filePrefix', e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-1 text-[11px] text-gray-500" title="Timing in secondi (riferimento)">
                  Sec
                  <input
                    type="number"
                    min={0}
                    className="w-14 px-2 py-1 border border-gray-300 rounded-md text-xs focus:outline-none focus:border-blue-400"
                    value={config[sectionKey].timingMs}
                    onChange={e => setSection(sectionKey, 'timingMs', e.target.value)}
                  />
                </label>
                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    onClick={() => runImport(config[sectionKey].filePrefix)}
                    disabled={importing}
                    title="Importa i file con questo prefisso dalla cartella imports del server FTP"
                    className="flex items-center gap-1 px-2.5 py-1 bg-green-600 text-white rounded-md text-xs hover:bg-green-700 transition-colors disabled:opacity-50"
                  >
                    <Upload size={12} />
                    {importing ? 'Import...' : 'Import FTP'}
                  </button>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    className="hidden"
                    ref={el => { fileInputs.current[sectionKey] = el; }}
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleLocalFile(sectionKey, f); }}
                  />
                  <button
                    onClick={() => fileInputs.current[sectionKey]?.click()}
                    disabled={importing}
                    title="Importa un file dal computer (stesso formato dei file FTP)"
                    className="flex items-center gap-1 px-2.5 py-1 bg-teal-600 text-white rounded-md text-xs hover:bg-teal-700 transition-colors disabled:opacity-50"
                  >
                    <FileUp size={12} />
                    Da file
                  </button>
                  <button
                    onClick={() => handleExportTemplate(sectionKey)}
                    title="Scarica il template CSV"
                    className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 text-white rounded-md text-xs hover:bg-indigo-700 transition-colors"
                  >
                    <Download size={12} />
                    Template
                  </button>
                </div>
              </div>
              {sectionKey === 'workOrders' && (
                <label
                  className="mt-1.5 flex items-center gap-1.5 text-[11px] text-gray-600 select-none"
                  title="Parametro WO_Generate_Checklist in configurations (per utente)"
                >
                  <input
                    type="checkbox"
                    className="size-3.5"
                    checked={woChecklist ?? true}
                    disabled={woChecklist === null || woChecklistSaving}
                    onChange={e => toggleWoChecklist(e.target.checked)}
                  />
                  Genera anche la checklist con codice = numero work order
                  {woChecklistSaving && <span className="text-gray-400">salvataggio…</span>}
                </label>
              )}
            </div>
          ))}
        </div>

        {/* Import Log */}
        <div className="bg-white rounded-xl shadow border border-gray-200 p-3 flex flex-col min-h-[220px] lg:max-h-[calc(100vh-24rem)]">
          <div className="flex justify-between items-center mb-2">
            <h2 className="text-sm font-semibold text-gray-600">Import Log</h2>
            {log.length > 0 && (
              <button onClick={() => setLog([])} className="text-xs text-gray-400 hover:text-red-500">Svuota</button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto space-y-0.5 font-mono text-xs">
            {log.length === 0 ? (
              <div className="text-gray-400 font-sans">Nessuna attività in questa sessione.</div>
            ) : log.map((entry, i) => (
              <div key={i} className={`flex gap-2 py-0.5 ${entry.ok ? 'text-gray-700' : 'text-red-600'}`}>
                <span className="text-gray-400 shrink-0">{entry.time}</span>
                <span className="break-words min-w-0">{entry.msg}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* DB Log modal */}
      {dbLogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[80vh] flex flex-col">
            {/* Modal header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <ClipboardList size={16} className="text-slate-600" />
                <span className="font-semibold text-gray-800">Log DB</span>
                <span className="text-xs text-gray-400">({dbLog.length} righe)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={fetchDbLog}
                  disabled={dbLogLoading}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-gray-600 hover:text-blue-600 transition-colors disabled:opacity-50"
                  title="Aggiorna"
                >
                  <RefreshCw size={13} className={dbLogLoading ? 'animate-spin' : ''} /> Aggiorna
                </button>
                {isAdmin && (
                  <button
                    onClick={async () => {
                      if (!confirm('Eliminare tutti i record del log?')) return;
                      await fetch('/api/log', { method: 'DELETE' });
                      setDbLog([]);
                    }}
                    className="flex items-center gap-1 px-2 py-1 text-xs text-red-500 hover:text-red-700 transition-colors"
                  >
                    <X size={13} /> Svuota Log
                  </button>
                )}
                <button onClick={() => setDbLogOpen(false)} className="text-gray-400 hover:text-red-500 transition-colors">
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-auto flex-1">
              {dbLogLoading && !dbLog.length ? (
                <div className="p-10 text-center text-gray-400 text-sm">Caricamento...</div>
              ) : dbLog.length === 0 ? (
                <div className="p-10 text-center text-gray-400 text-sm">Nessun record nel log</div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      {Object.keys(dbLog[0]).map(col => (
                        <th key={col} className="px-4 py-2 font-semibold text-gray-500 whitespace-nowrap border-b border-gray-200">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {dbLog.map((row, i) => (
                      <tr key={i} className="hover:bg-gray-50">
                        {Object.values(row).map((val: any, j) => (
                          <td key={j} className="px-4 py-1.5 text-gray-700 whitespace-nowrap max-w-xs truncate">
                            {val === null ? <span className="text-gray-300">—</span> : String(val)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
