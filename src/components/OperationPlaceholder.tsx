import type { LucideIcon } from 'lucide-react';

/** Operazione già nel menù, con contenuto ancora da definire. */
export default function OperationPlaceholder({ title, icon: Icon }: { title: string; icon: LucideIcon }) {
  return (
    <div className="grid min-h-[60vh] place-items-center p-6 text-center">
      <div>
        <Icon className="mx-auto size-16 text-muted-foreground" strokeWidth={1.5} aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Funzione in preparazione.</p>
      </div>
    </div>
  );
}
