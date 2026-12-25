import { cn } from '@/lib/utils';

/** Logo con variante per sfondo chiaro e scuro (commuta con la classe .dark). */
export default function Logo({ className, alt = 'RFID System Middleware' }: { className?: string; alt?: string }) {
  return (
    <>
      <img src="/Logo_Sfondo_Chiaro.png" alt={alt} className={cn('w-auto dark:hidden', className)} />
      <img src="/Logo_Sfondo_Scuro.png" alt={alt} className={cn('hidden w-auto dark:block', className)} />
    </>
  );
}
