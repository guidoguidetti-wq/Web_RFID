'use client';

import ManagementTable from '@/components/ManagementTable';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Settings, List, SlidersHorizontal } from 'lucide-react';
import { useIsAdmin } from '@/lib/clientAuth';

interface Option { label: string; value: any }

export default function UtentiPage() {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [placeOptions, setPlaceOptions] = useState<Option[]>([]);
  const [zones, setZones] = useState<any[]>([]);
  const [workOptions, setWorkOptions] = useState<Option[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const [plRes, znRes, wsRes] = await Promise.all([fetch('/api/places'), fetch('/api/zones'), fetch('/api/workstations')]);
        if (wsRes.ok) {
          const ws = await wsRes.json();
          setWorkOptions((Array.isArray(ws) ? ws : []).map((w: any) => ({ label: `${w.w_id} · ${w.w_description || w.w_reader || ''}`, value: w.w_id })));
        }
        if (plRes.ok) {
          const places = await plRes.json();
          setPlaceOptions((Array.isArray(places) ? places : []).map((p: any) => ({ label: p.place_name, value: p.place_id })));
        }
        if (znRes.ok) {
          const z = await znRes.json();
          setZones(Array.isArray(z) ? z : []);
        }
      } catch (error) {
        console.error('Failed to fetch places/zones', error);
      }
    };
    load();
  }, []);

  // Solo le zone il cui Default Place coincide con quello dell'utente
  const zoneOptionsFor = (row: any): Option[] =>
    zones
      .filter(z => row?.usr_def_place && String(z.zone_def_place ?? '') === String(row.usr_def_place))
      .map(z => ({ label: z.zone_name || z.zone_id, value: z.zone_id }));

  const columns = [
    { key: 'usr_id', label: 'ID', isId: true },
    { key: 'usr_name', label: 'Username' },
    { key: 'usr_pwd', label: 'Password', type: 'password' as const, revealable: isAdmin },
    {
      key: 'usr_role',
      label: 'Ruolo',
      type: 'select' as const,
      options: [
        { label: 'Admin', value: 0 },
        { label: 'KeyUser', value: 1 },
        { label: 'User', value: 2 }
      ]
    },
    { key: 'usr_def_place', label: 'Default Place', type: 'select' as const, options: placeOptions, resets: ['usr_def_zone'] },
    { key: 'usr_def_zone', label: 'Default Zone', type: 'select' as const, getOptions: zoneOptionsFor, allowEmpty: true },
    { key: 'usr_def_work', label: 'Default Workstation', type: 'select' as const, options: workOptions, allowEmpty: true },
  ];

  const extraActions = [
    {
      icon: <Settings size={18} />,
      title: 'Funzioni',
      onClick: (item: any) => router.push(`/utenti/${item.usr_id}/funzioni`),
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="px-6 pt-6 flex justify-end gap-2">
        {isAdmin && (
          <button
            onClick={() => router.push('/utenti/configurazioni')}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/85 transition-colors text-sm"
            title="Gestione tabella configurations (solo admin)"
          >
            <SlidersHorizontal size={16} />
            Configurazioni
          </button>
        )}
        <button
          onClick={() => router.push('/funzioni')}
          className="flex items-center gap-2 bg-slate-700 text-white px-4 py-2 rounded-lg hover:bg-slate-800 transition-colors text-sm"
        >
          <List size={16} />
          Gestione Funzioni
        </button>
      </div>
      <ManagementTable
        title="Gestione Utenti"
        columns={columns}
        apiEndpoint="/api/users"
        extraActions={extraActions}
      />
    </div>
  );
}
