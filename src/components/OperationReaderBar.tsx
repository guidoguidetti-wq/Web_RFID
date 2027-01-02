'use client';

import { Eraser, Play, Square } from 'lucide-react';
import HubNotice from '@/components/HubNotice';
import type { OperationReader } from '@/lib/useOperationReader';
import { cn } from '@/lib/utils';

export const bigButton =
  'inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-card px-5 text-base font-semibold hover:bg-muted disabled:opacity-40 disabled:pointer-events-none';
const solid = 'border-transparent text-white';

/** Avvisi, Start/Stop e Azzera delle pagine con il reader. I pulsanti della pagina vanno in children. */
export default function OperationReaderBar({
  reader, canStart = true, canClear, onClear, children,
}: {
  reader: OperationReader;
  canStart?: boolean;
  canClear: boolean;
  onClear: () => void;
  children?: React.ReactNode;
}) {
  const { phase } = reader;
  return (
    <>
      {reader.active?.workstationId != null && (
        <div className="empty:hidden">
          <HubNotice state={reader.hubState} onPair={reader.pair} />
        </div>
      )}
      {reader.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{reader.error}</p>
      )}
      <div className="flex flex-wrap gap-3">
        {phase === 'idle' ? (
          <button type="button" onClick={() => reader.start()} disabled={!canStart} className={cn(bigButton, solid, 'bg-green-600 hover:bg-green-700')}>
            <Play className="size-5" /> Start
          </button>
        ) : (
          <button type="button" onClick={() => reader.stop()} disabled={phase !== 'reading'} className={cn(bigButton, solid, 'bg-red-600 hover:bg-red-700')}>
            <Square className="size-5" /> {phase === 'reading' ? 'Stop' : reader.step || 'Attendi…'}
          </button>
        )}
        <button type="button" onClick={() => reader.clear(onClear)} disabled={!canClear || phase === 'starting' || phase === 'stopping'} className={bigButton}>
          <Eraser className="size-5" /> Azzera
        </button>
        {children}
      </div>
    </>
  );
}

export function Counter({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className={cn('rounded-2xl border border-border bg-card p-4 text-center', className)}>
      <p className="text-4xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{label}</p>
    </div>
  );
}
