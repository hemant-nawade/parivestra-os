import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'pos-theme';

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage off */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Light / dark switch. The choice is kept in this browser. */
export default function ThemeToggle({ compact }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>(initial);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem(KEY, theme); } catch { /* storage off */ }
  }, [theme]);
  const next = theme === 'dark' ? 'light' : 'dark';
  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={compact
        ? 'flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink2'
        : 'flex w-full items-center gap-2.5 rounded-lg border border-line px-3 py-2 text-[13.5px] font-medium text-ink2 hover:bg-canvas'}
    >
      <Icon size={17} />
      {!compact && (theme === 'dark' ? 'Light mode' : 'Dark mode')}
    </button>
  );
}
