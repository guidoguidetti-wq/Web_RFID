'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Finestra modale: si chiude con Esc o con la X. */
export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[90dvh] w-[min(64rem,94vw)] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/50"
    >
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-card px-5 py-3">
        <h2 className="min-w-0 flex-1 text-lg font-semibold break-all">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Chiudi" className="grid size-10 place-items-center rounded-lg hover:bg-muted">
          <X className="size-5" />
        </button>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
