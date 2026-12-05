import { useSyncExternalStore } from 'react';
import type { Accent, Motion, Settings, SoundKind, ThemeMode } from '../shared/types.ts';

const CACHE_KEY = 'todo-settings';

export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  { id: 'teal', label: 'Teal', swatch: '#14998c' },
  { id: 'ocean', label: 'Ocean', swatch: '#2f86d0' },
  { id: 'violet', label: 'Violet', swatch: '#8565de' },
  { id: 'rose', label: 'Rose', swatch: '#dc4a76' },
  { id: 'amber', label: 'Amber', swatch: '#d9821f' },
  { id: 'forest', label: 'Forest', swatch: '#3f9a44' },
  { id: 'graphite', label: 'Graphite', swatch: '#6b7280' },
];

const THEMES: ThemeMode[] = ['system', 'light', 'dark'];
const MOTIONS: Motion[] = ['off', 'subtle', 'fancy'];
const SOUNDS: SoundKind[] = ['off', 'chime', 'pop', 'blip'];

function defaults(): Settings {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return { theme: 'system', accent: 'teal', motion: reduce ? 'off' : 'subtle', sound: 'off', volume: 0.6, confetti: true };
}

function normalise(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = defaults();
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(value as T) ? (value as T) : fallback);
  return {
    theme: pick(s.theme, THEMES, d.theme),
    accent: pick(s.accent, ACCENTS.map((a) => a.id), d.accent),
    motion: pick(s.motion, MOTIONS, d.motion),
    sound: pick(s.sound, SOUNDS, d.sound),
    volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : d.volume,
    confetti: typeof s.confetti === 'boolean' ? s.confetti : d.confetti,
  };
}

function readCache(): unknown {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

let current = normalise(readCache());
const listeners = new Set<() => void>();
let saveTimer = 0;

function apply(s: Settings) {
  const root = document.documentElement;
  root.dataset.accent = s.accent;
  root.dataset.motion = s.motion;
  if (s.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = s.theme;
  const accent = getComputedStyle(root).getPropertyValue('--accent').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', accent || '#0f766e');
}

function set(next: Settings) {
  current = next;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage disabled: settings still sync through the server.
  }
  apply(next);
  listeners.forEach((l) => l());
}

export function getSettings(): Settings {
  return current;
}

let pendingSave: ((err: unknown) => void) | null = null;

function flushSave() {
  const onError = pendingSave;
  if (!onError) return;
  clearTimeout(saveTimer);
  pendingSave = null;
  fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(current),
    keepalive: true,
  })
    .then((res) => {
      if (!res.ok) throw new Error(`Couldn't save settings (${res.status})`);
    })
    .catch(onError);
}

addEventListener('pagehide', flushSave);

export function updateSettings(patch: Partial<Settings>, onError: (err: unknown) => void) {
  set({ ...current, ...patch });
  pendingSave = onError;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushSave, 400);
}

export function loadSettings() {
  apply(current);
  return fetch('/api/settings')
    .then((res) => (res.ok ? res.json() : null))
    .then((remote) => {
      if (remote && Object.keys(remote).length && !pendingSave) set(normalise(remote));
    })
    .catch(() => undefined);
}

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply(current));

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
