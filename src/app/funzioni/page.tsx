'use client';

import ManagementTable from '@/components/ManagementTable';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { NAV_SECTIONS } from '@/components/shell/nav';

// fun_group = sezione del menù in cui compare la funzione
// (le funzioni mobile stanno nella sezione 'Android')
const groupOptions = [
  ...NAV_SECTIONS.filter((s) => s.label).map((s) => ({ label: s.label!, value: s.label! })),
  { label: 'Android', value: 'Android' },
];

// fun_platform: desktop = menù di questa applicazione, mobile = app Android
const platformOptions = [
  { label: 'Desktop', value: 'desktop' },
  { label: 'Mobile (Android)', value: 'mobile' },
];

const columns = [
  { key: 'fun_id', label: 'ID', isId: true },
  { key: 'fun_platform', label: 'Piattaforma', type: 'select' as const, options: platformOptions },
  { key: 'fun_label', label: 'Label Funzione' },
  { key: 'fun_group', label: 'Sezione Menù', type: 'select' as const, options: groupOptions, allowEmpty: true },
  { key: 'fun_des', label: 'Descrizione' },
];

export default function FunzioniPage() {
  const router = useRouter();

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="px-6 pt-6">
        <button
          onClick={() => router.push('/utenti')}
          className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors mb-2"
        >
          <ArrowLeft size={18} />
          <span>Utenti</span>
        </button>
      </div>
      <ManagementTable
        title="Gestione Funzioni"
        columns={columns}
        apiEndpoint="/api/functions"
      />
    </div>
  );
}
