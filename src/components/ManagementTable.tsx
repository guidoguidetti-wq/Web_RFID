'use client';

import { useState, useEffect } from 'react';
import { Pencil, Trash2, Plus, X, Save, Eye, EyeOff } from 'lucide-react';
import { useIsAdmin } from '@/lib/clientAuth';

interface Column {
  key: string;
  label: string;
  type?: 'text' | 'password' | 'select';
  isId?: boolean;
  options?: { label: string; value: any }[];
  /** Opzioni calcolate in base alla riga corrente (es. combo dipendenti) */
  getOptions?: (row: any) => { label: string; value: any }[];
  /** Chiavi da azzerare quando questo campo cambia */
  resets?: string[];
  /** Consente di lasciare il campo vuoto (select) */
  allowEmpty?: boolean;
  /** Password visualizzabile (pulsante occhio), es. solo per gli admin */
  revealable?: boolean;
}

interface ExtraAction {
  icon: React.ReactNode;
  title: string;
  onClick: (item: any) => void;
}

interface ManagementTableProps {
  title: string;
  columns: Column[];
  apiEndpoint: string;
  extraActions?: ExtraAction[];
}

export default function ManagementTable({ title, columns, apiEndpoint, extraActions }: ManagementTableProps) {
  const isAdmin = useIsAdmin();
  const [data, setData] = useState<any[]>([]);
  // Password visualizzate ("<id>:<colonna>")
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const toggleReveal = (k: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [newItem, setNewItem] = useState<any>(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const response = await fetch(apiEndpoint);
      const result = await response.json();
      setData(Array.isArray(result) ? result : []);
      setLoading(false);
    } catch (error) {
      console.error('Error fetching data:', error);
      setLoading(false);
    }
  };

  const optionsFor = (col: Column, row: any) =>
    (col.getOptions ? col.getOptions(row || {}) : col.options) || [];

  const applyChange = (row: any, col: Column, value: any) => {
    const next = { ...row, [col.key]: value };
    col.resets?.forEach(k => { next[k] = null; });
    return next;
  };

  const renderSelect = (col: Column, row: any, setRow: (r: any) => void) => (
    <select
      className="w-full p-2 border border-blue-300 rounded"
      value={row?.[col.key] ?? ''}
      onChange={(e) => setRow(applyChange(row, col, e.target.value === '' ? null : e.target.value))}
    >
      <option value="" disabled={!col.allowEmpty}>
        {col.allowEmpty ? '— Nessuno —' : `Seleziona ${col.label}`}
      </option>
      {optionsFor(col, row).map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );

  const handleSave = async (item: any, isNew: boolean) => {
    try {
      const method = isNew ? 'POST' : 'PUT';
      const response = await fetch(apiEndpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      if (response.ok) {
        fetchData();
        setEditingItem(null);
        setNewItem(null);
      }
    } catch (error) {
      console.error('Error saving item:', error);
    }
  };

  const handleDelete = async (id: any) => {
    if (!confirm('Sei sicuro di voler eliminare questo elemento?')) return;
    try {
      const response = await fetch(`${apiEndpoint}?id=${id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        fetchData();
      }
    } catch (error) {
      console.error('Error deleting item:', error);
    }
  };

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
        </div>
        <button
          onClick={() => setNewItem({})}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={20} /> Aggiungi
        </button>
      </div>

      <div className="bg-white rounded-xl shadow overflow-hidden border border-gray-200">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-gray-50 border-bottom border-gray-200">
              {columns.map((col) => (
                <th key={col.key} className="px-6 py-4 text-sm font-semibold text-gray-600">
                  {col.label}
                  {col.type === 'password' && col.revealable && (() => {
                    const idKey = columns.find(c => c.isId)?.key ?? 'id';
                    const keys = data.map((it, i) => `${it[idKey] ?? i}:${col.key}`);
                    const all = keys.length > 0 && keys.every((k) => revealed.has(k));
                    return (
                      <button
                        type="button"
                        title={all ? 'Nascondi tutte le password' : 'Mostra tutte le password'}
                        onClick={() => setRevealed((prev) => {
                          const next = new Set(prev);
                          keys.forEach((k) => (all ? next.delete(k) : next.add(k)));
                          return next;
                        })}
                        className="ml-2 inline-flex align-middle text-gray-400 hover:text-gray-700"
                      >
                        {all ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    );
                  })()}
                </th>
              ))}
              <th className="px-6 py-4 text-sm font-semibold text-gray-600 text-right">Azioni</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {newItem && (
              <tr className="bg-blue-50">
                {columns.map((col) => (
                  <td key={col.key} className="px-6 py-4">
                    {col.type === 'select' ? (
                      renderSelect(col, newItem, setNewItem)
                    ) : (
                      <input
                        type={col.type || 'text'}
                        className="w-full p-2 border border-blue-300 rounded"
                        placeholder={col.label}
                        onChange={(e) => setNewItem({ ...newItem, [col.key]: e.target.value })}
                      />
                    )}
                  </td>
                ))}
                <td className="px-6 py-4 text-right flex justify-end gap-2">
                  <button onClick={() => handleSave(newItem, true)} className="text-green-600 hover:text-green-800">
                    <Save size={20} />
                  </button>
                  <button onClick={() => setNewItem(null)} className="text-red-600 hover:text-red-800">
                    <X size={20} />
                  </button>
                </td>
              </tr>
            )}
            {data.map((item, idx) => {
              const idKey = columns.find(c => c.isId)?.key ?? 'id';
              const idVal = item[idKey] ?? idx;
              return (
              <tr key={idVal} className="hover:bg-gray-50 transition-colors">
                {editingItem && editingItem[idKey] === item[idKey] ? (
                  <>
                    {columns.map((col) => (
                      <td key={col.key} className="px-6 py-4">
                        {col.type === 'select' ? (
                          renderSelect(col, editingItem, setEditingItem)
                        ) : (
                          <input
                            type={col.type === 'password' && col.revealable ? 'text' : col.type || 'text'}
                            className="w-full p-2 border border-blue-300 rounded"
                            placeholder={col.type === 'password' && !col.revealable ? 'invariata' : undefined}
                            autoComplete={col.type === 'password' ? 'new-password' : undefined}
                            value={editingItem[col.key] || ''}
                            disabled={col.isId}
                            onChange={(e) => setEditingItem({ ...editingItem, [col.key]: e.target.value })}
                          />
                        )}
                      </td>
                    ))}
                    <td className="px-6 py-4 text-right flex justify-end gap-2">
                      <button onClick={() => handleSave(editingItem, false)} className="text-green-600 hover:text-green-800">
                        <Save size={20} />
                      </button>
                      <button onClick={() => setEditingItem(null)} className="text-red-600 hover:text-red-800">
                        <X size={20} />
                      </button>
                    </td>
                  </>
                ) : (
                  <>
                    {columns.map((col) => (
                      <td key={col.key} className="px-6 py-4 text-sm text-gray-700">
                        {col.type === 'password' ? (
                          col.revealable ? (
                            <span className="inline-flex items-center gap-2">
                              <span className="font-mono">{revealed.has(`${idVal}:${col.key}`) ? item[col.key] ?? '' : '********'}</span>
                              <button
                                type="button"
                                title={revealed.has(`${idVal}:${col.key}`) ? 'Nascondi password' : 'Mostra password'}
                                onClick={() => toggleReveal(`${idVal}:${col.key}`)}
                                className="text-gray-400 hover:text-gray-700"
                              >
                                {revealed.has(`${idVal}:${col.key}`) ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </span>
                          ) : '********'
                        ) : (
                          col.type === 'select' 
                            ? optionsFor(col, item).find(o => String(o.value) === String(item[col.key]))?.label || item[col.key]
                            : item[col.key]
                        )}
                      </td>
                    ))}
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-3">
                        {extraActions?.map((action, idx) => (
                          <button
                            key={idx}
                            title={action.title}
                            onClick={() => action.onClick(item)}
                            className="text-purple-600 hover:text-purple-800"
                          >
                            {action.icon}
                          </button>
                        ))}
                        <button onClick={() => setEditingItem(item)} className="text-blue-600 hover:text-blue-800">
                          <Pencil size={18} />
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => handleDelete(idVal)}
                            className="text-red-600 hover:text-red-800"
                          >
                            <Trash2 size={18} />
                          </button>
                        )}
                      </div>
                    </td>
                  </>
                )}
              </tr>
              );
            })}
          </tbody>
        </table>
        {loading && <div className="p-10 text-center text-gray-500">Caricamento in corso...</div>}
        {!loading && data.length === 0 && !newItem && (
          <div className="p-10 text-center text-gray-500">Nessun dato trovato.</div>
        )}
      </div>
    </div>
  );
}
