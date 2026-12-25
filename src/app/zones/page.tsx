'use client';

import { useEffect, useState } from 'react';
import ManagementTable from '@/components/ManagementTable';

export default function ZonesPage() {
  const [placeOptions, setPlaceOptions] = useState<{ label: string; value: any }[]>([]);

  useEffect(() => {
    fetch('/api/places')
      .then(res => (res.ok ? res.json() : []))
      .then((places: any[]) =>
        setPlaceOptions(
          (Array.isArray(places) ? places : []).map(p => ({ label: p.place_name || p.place_id, value: p.place_id }))
        )
      )
      .catch(err => console.error('Failed to fetch places', err));
  }, []);

  const columns = [
    { key: 'zone_id', label: 'Zone ID', isId: true },
    { key: 'zone_name', label: 'Nome' },
    { key: 'zone_type', label: 'Tipo' },
    { key: 'zone_def_place', label: 'Default Place', type: 'select' as const, options: placeOptions, allowEmpty: true },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <ManagementTable
        title="Gestione Zones"
        columns={columns}
        apiEndpoint="/api/zones"
      />
    </div>
  );
}
