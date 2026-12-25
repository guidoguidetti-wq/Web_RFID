'use client';

import { useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { THEME_EVENT, THEME_KEY, THEMES, type Theme } from '@/lib/theme';

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;
const LABELS = { light: 'Chiaro', dark: 'Scuro', system: 'Sistema' } as const;

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

function readTheme(): Theme {
  const v = window.localStorage.getItem(THEME_KEY);
  return (THEMES as readonly string[]).includes(v ?? '') ? (v as Theme) : 'system';
}

function setTheme(theme: Theme) {
  window.localStorage.setItem(THEME_KEY, theme);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export default function ThemeToggle({ className }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => null);
  return (
    <div role="radiogroup" aria-label="Tema" className={cn('flex items-center gap-0.5 rounded-lg bg-muted p-0.5', className)}>
      {THEMES.map((value) => {
        const Icon = ICONS[value];
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            title={LABELS[value]}
            aria-label={LABELS[value]}
            onClick={() => setTheme(value)}
            className={cn(
              'grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground',
              active && 'bg-background text-foreground shadow-sm',
            )}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}
