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
      onClick={() => {
        playActionSound();
        onToggle();
      }}
      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-2.5 h-8 text-xs font-bold text-black hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-slate-700 shrink-0" />
      )}
      <span>{isDark ? 'Dark' : 'Light'}</span>
      <span
        aria-hidden="true"
        className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
          isDark ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
        }`}
      >
        <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
      </span>
    </button>
  );
}
