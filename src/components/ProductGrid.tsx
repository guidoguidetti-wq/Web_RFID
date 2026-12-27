'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { Box, X, Save, Pencil, Trash2, ArrowLeftRight, Download, FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useIsAdmin } from '@/lib/clientAuth';

interface ProductLabel {
  pr_fld: string;
  pr_lab: string;
  pr_des: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ProductGridProps {
  products: any[];
  labels: ProductLabel[];
  pagination: Pagination;
  filters: { [key: string]: string };
  onPageChange: (page: number) => void;
  onFilterChange: (filters: { [key: string]: string }) => void;
  onProductAdded?: () => void;
  onRefresh?: () => void;
  isAddModalOpen: boolean;
  onCloseAddModal: () => void;
}

export default function ProductGrid({ products, labels, pagination, filters, onPageChange, onFilterChange, onProductAdded, onRefresh, isAddModalOpen, onCloseAddModal }: ProductGridProps) {
  const isAdmin = useIsAdmin();
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [currentProduct, setCurrentProduct] = useState<any>({});
  const [localFilters, setLocalFilters] = useState<{ [key: string]: string }>(filters);
  const debounceTimer = useRef<NodeJS.Timeout | null>(null);

  // Internal state for Edit Modal only
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  useEffect(() => {
    if (isAddModalOpen) {
        setCurrentProduct({});
        setIsEditing(false);
    }
  }, [isAddModalOpen]);

  useEffect(() => {
    setLocalFilters(filters);
  }, [filters]);

  useEffect(() => {
    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, []);

  // Colonne della griglia: ID + tutti i campi definiti in Products_labels
  const columns = useMemo(() => {
    const fieldCols = labels
      .filter(l => l.pr_fld && l.pr_fld !== 'product_id')
      .map(l => ({ key: l.pr_fld, label: l.pr_lab || l.pr_des || l.pr_fld }));
    return [{ key: 'product_id', label: 'ID' }, ...fieldCols];
  }, [labels]);

  const formFields = useMemo(
    () => columns.map(c => (c.key === 'product_id' ? { ...c, label: 'ID Prodotto' } : c)),
    [columns]
  );

  // Selezione manuale (persistente tra le pagine)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const pageIds: string[] = products.map(p => String(p.product_id));
  const allPageSelected = pageIds.length > 0 && pageIds.every(id => selected.has(id));
  const activeFilters = Object.keys(filters).filter(k => filters[k]);
  // Filtri attivi come query string (filter_<col>=valore) per export e report
  const filterQuery = activeFilters.map(k => `filter_${encodeURIComponent(k)}=${encodeURIComponent(filters[k])}`).join('&');

  const toggleOne = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const togglePage = () => {
    setSelected(prev => {
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach(id => next.delete(id));
      else pageIds.forEach(id => next.add(id));
      return next;
    });
  };

  const describeCounts = (c: any) => {
    const parts = [`${c.products} prodotti`];
    if (c.items) parts.push(`${c.items} items`);
    if (c.movements) parts.push(`${c.movements} movimenti`);
    if (c.checklistItems) parts.push(`${c.checklistItems} righe checklist (items)`);
    if (c.checklistProducts) parts.push(`${c.checklistProducts} righe checklist (prodotti)`);
    if (c.inventoryItems) parts.push(`${c.inventoryItems} righe inventario`);
    if (c.workOrderRows) parts.push(`${c.workOrderRows} righe ordini di lavoro`);
    return parts.join('\n - ');
  };

  // Eliminazione con cascata: prima conteggio (dryRun), poi conferma, poi esecuzione
  const runDelete = async (payload: { ids?: string[]; filters?: { [key: string]: string } }) => {
    try {
      setDeleting(true);
      const preview = await fetch('/api/products/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, dryRun: true }),
      });
      const counts = await preview.json();
      if (!preview.ok) { alert(counts.error || 'Errore'); return; }
      if (!counts.products) { alert('Nessun prodotto da eliminare.'); return; }

      const hasDeps = counts.items || counts.movements || counts.checklistItems ||
        counts.checklistProducts || counts.inventoryItems || counts.workOrderRows;
      const msg = `Verranno eliminati definitivamente:\n - ${describeCounts(counts)}` +
        (hasDeps ? '\n\nATTENZIONE: verranno eliminate anche tutte le dipendenze collegate.' : '') +
        '\n\nConfermi?';
      if (!confirm(msg)) return;

      const res = await fetch('/api/products/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || 'Errore durante la cancellazione'); return; }

      setSelected(prev => {
        if (payload.ids) {
          const next = new Set(prev);
          payload.ids.forEach(id => next.delete(id));
          return next;
        }
        return new Set();
      });
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error deleting products', error);
      alert('Errore di connessione');
    } finally {
      setDeleting(false);
    }
  };

  const handleFilterChange = (key: string, value: string) => {
    const newFilters = { ...localFilters, [key]: value };
    setLocalFilters(newFilters);

    // Clear existing timer
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }

    // Set new timer to call API after 500ms of no typing
    debounceTimer.current = setTimeout(() => {
      onFilterChange(newFilters);
    }, 500);
  };

  const openEditModal = (product: any) => {
    setCurrentProduct({ ...product });
    setIsEditing(true);
    setIsEditModalOpen(true);
  };

  const closeModals = () => {
      if (isAddModalOpen) onCloseAddModal();
      setIsEditModalOpen(false);
  };

  const handleSave = async () => {
    try {
      const url = '/api/products';
      const method = isEditing ? 'PUT' : 'POST';
      
      const res = await fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(currentProduct)
      });
      
      if (res.ok) {
        closeModals();
        setCurrentProduct({});
        if (onRefresh) onRefresh();
        if (!isEditing && onProductAdded) onProductAdded();
      } else {
        const err = await res.json();
        alert('Errore nel salvataggio: ' + (err.error || 'Unknown error'));
      }
    } catch (error) {
      console.error("Error saving product", error);
      alert("Errore di connessione");
    }
  };

  const handleDeleteProduct = (id: string) => runDelete({ ids: [String(id)] });

  // Logic to determine if modal should be shown
  const showModal = isAddModalOpen || isEditModalOpen;

  return (
    <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden relative">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-200 bg-gray-50 text-xs">
        <span className="text-gray-600">
          {pagination.total} prodotti{activeFilters.length > 0 ? ' (filtrati)' : ''} · {selected.size} selezionati
        </span>
        {selected.size > 0 && (
          <button
            onClick={() => setSelected(new Set())}
            className="px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
          >
            Deseleziona tutti
          </button>
        )}
        <div className="flex-1" />
        <a
          href={`/api/products/export?${filterQuery}`}
          download
          className="flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
          title="Esporta in CSV tutti i campi dei prodotti filtrati"
        >
          <Download size={12} /> Export CSV ({pagination.total})
        </a>
        <button
          onClick={() => window.open(`/products/report?${filterQuery}`, '_blank')}
          disabled={pagination.total === 0}
          className="flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
          title="Report stampabile dei prodotti filtrati con barcode dell'ID prodotto"
        >
          <FileText size={12} /> Report
        </button>
        {isAdmin && (
          <button
            onClick={() => runDelete({ ids: Array.from(selected) })}
            disabled={selected.size === 0 || deleting}
            className="flex items-center gap-1 px-2 py-1 rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 size={12} /> Elimina selezionati ({selected.size})
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => runDelete({ filters })}
            disabled={pagination.total === 0 || deleting}
            className="flex items-center gap-1 px-2 py-1 rounded bg-red-700 text-white hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed"
            title={activeFilters.length > 0 ? 'Elimina tutti i prodotti che soddisfano i filtri' : 'Nessun filtro attivo: elimina TUTTI i prodotti'}
          >
            <Trash2 size={12} /> {activeFilters.length > 0 ? `Elimina filtrati (${pagination.total})` : `Elimina tutti (${pagination.total})`}
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-white border-b border-gray-200">
              <th className="px-2 py-2 align-top w-6">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={togglePage}
                  title="Seleziona/deseleziona pagina"
                />
              </th>
              {columns.map((col) => (
                <th key={col.key} className="px-3 py-2 text-xs font-bold text-gray-700 align-top">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {col.label}
                    </div>
                    <input
                      type="text"
                      placeholder={`Filter...`}
                      className="text-xs font-normal p-1 border border-gray-300 rounded w-full"
                      value={localFilters[col.key] || ''}
                      onChange={(e) => handleFilterChange(col.key, e.target.value)}
                    />
                  </div>
                </th>
              ))}
              <th className="px-3 py-2 text-xs font-bold text-gray-700 align-top">
                Azioni
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {products.length === 0 ? (
               <tr><td colSpan={columns.length + 2} className="p-4 text-center text-gray-500 text-sm">Nessun prodotto trovato.</td></tr>
            ) : (
              products.map((product, idx) => (
                <tr key={idx} className={selected.has(String(product.product_id)) ? 'bg-blue-50' : ''}>
                  <td className="px-2 py-1">
                    <input
                      type="checkbox"
                      checked={selected.has(String(product.product_id))}
                      onChange={() => toggleOne(String(product.product_id))}
                    />
                  </td>
                  {columns.map((col) => {
                    let cellClass = "px-3 py-1 text-xs text-gray-700 ";
                    const maxWidth = col.key === 'product_id'
                      ? "max-w-[90px]"
                      : col.key.startsWith('fldd') ? "max-w-[180px]" : "max-w-[110px]";

                    cellClass += maxWidth + " truncate overflow-hidden";

                    return (
                      <td
                        key={col.key}
                        className={cellClass}
                        title={String(product[col.key] || '')}
                      >
                        {product[col.key]}
                      </td>
                    );
                  })}
                  <td className="px-3 py-1">
                    <div className="flex items-center gap-1">
                        <button
                          onClick={() => router.push(`/products/${product.product_id || product.id}/items`)}
                          className="text-blue-600 hover:text-blue-800 p-0.5 rounded hover:bg-blue-100 transition"
                          title="View Items"
                        >
                          <Box size={14} />
                        </button>
                        <button
                          onClick={() => router.push(`/movimenti?product=${encodeURIComponent(product.product_id || product.id)}`)}
                          className="text-teal-600 hover:text-teal-800 p-0.5 rounded hover:bg-teal-100 transition"
                          title="Movimenti degli EPC del prodotto"
                        >
                          <ArrowLeftRight size={14} />
                        </button>
                        <button
                          onClick={() => openEditModal(product)}
                          className="text-yellow-600 hover:text-yellow-800 p-0.5 rounded hover:bg-yellow-100 transition"
                          title="Edit"
                        >
                          <Pencil size={14} />
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => handleDeleteProduct(product.product_id || product.id)}
                            className="text-red-600 hover:text-red-800 p-0.5 rounded hover:bg-red-100 transition"
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal for Adding/Editing Product */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50 rounded-t-xl">
              <h3 className="text-lg font-bold text-gray-800">{isEditing ? 'Modifica Prodotto' : 'Aggiungi Prodotto'}</h3>
              <button onClick={closeModals} className="text-gray-500 hover:text-red-500">
                <X size={24} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">
              <div className="space-y-4">
                {formFields.length === 0 && <p className="text-gray-500 italic">Nessun campo configurato (Products_labels).</p>}
                {formFields.map((field) => (
                   <div key={field.key}>
                     <label className="block text-sm font-medium text-gray-700 mb-1">{field.label}</label>
                     <input
                       type="text"
                       className={`w-full p-2 border rounded outline-none ${
                         field.key === 'product_id' && isEditing 
                           ? 'bg-gray-100 text-gray-500 border-gray-300 cursor-not-allowed' 
                           : 'border-blue-300 focus:ring-2 focus:ring-blue-500'
                       }`}
                       value={currentProduct[field.key] || ''}
                       onChange={(e) => setCurrentProduct({ ...currentProduct, [field.key]: e.target.value })}
                       disabled={field.key === 'product_id' && isEditing}
                     />
                   </div>
                ))}
              </div>
            </div>
            <div className="p-4 border-t border-gray-200 flex justify-end gap-2">
              <button 
                onClick={closeModals}
                className="bg-gray-200 text-gray-800 px-4 py-2 rounded hover:bg-gray-300"
              >
                Annulla
              </button>
              <button 
                onClick={handleSave}
                className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 flex items-center gap-2"
              >
                <Save size={18} /> Salva
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}