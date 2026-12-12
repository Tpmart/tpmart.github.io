import { Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../utils/themeCookie';
import { playActionSound } from '../utils/soundFx';

interface ThemeSwitchProps {
  theme: ThemeMode;
  onToggle: () => void;
}

export function ThemeSwitch({ theme, onToggle }: ThemeSwitchProps) {
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => {
        playActionSound();
        onToggle();
      }}
      className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 h-8 w-8 text-black hover:bg-slate-200 transition-colors shrink-0"
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-amber-400 shrink-0" />
      ) : (
        <Moon className="w-4 h-4 text-slate-700 shrink-0" />
      )}
    </button>
  );
}
