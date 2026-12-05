import { useEffect, useRef } from 'react';
import type { Motion, Settings, SoundKind, ThemeMode } from '../shared/types.ts';
import { ACCENTS, updateSettings, useSettings } from './settings.ts';
import { confetti, playFanfare, playSound } from './effects.ts';
import { CheckIcon, CloseIcon } from './icons.tsx';

interface Props {
  onClose: () => void;
  onError: (err: unknown) => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsDialog({ onClose, onError }: Props) {
  const settings = useSettings();
  const ref = useRef<HTMLDialogElement>(null);
  const set = (patch: Partial<Settings>) => updateSettings(patch, onError);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <div className="settings-inner">
        <header className="settings-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="icon-btn" aria-label="Close settings" onClick={() => ref.current?.close()}>
            <CloseIcon />
          </button>
        </header>

        <section className="settings-section">
          <h3>Appearance</h3>
          <div className="setting">
            <span className="setting-label">Theme</span>
            <Segmented<ThemeMode>
              label="Theme"
              value={settings.theme}
              options={[
                { id: 'system', label: 'System' },
                { id: 'light', label: 'Light' },
                { id: 'dark', label: 'Dark' },
              ]}
              onChange={(theme) => set({ theme })}
            />
          </div>
          <div className="setting setting-stack">
            <span className="setting-label">Accent colour</span>
            <div className="swatches" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.accent === a.id}
                  aria-label={a.label}
                  title={a.label}
                  className="swatch"
                  style={{ background: a.swatch }}
                  onClick={() => set({ accent: a.id })}
                >
                  {settings.accent === a.id && <CheckIcon size={16} />}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="settings-section">
          <h3>Motion</h3>
          <div className="setting">
            <span className="setting-label">
              Animations
              <small>Fancy adds sparkles, bouncy checkboxes and sliding rows.</small>
            </span>
            <Segmented<Motion>
              label="Animations"
              value={settings.motion}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'subtle', label: 'Subtle' },
                { id: 'fancy', label: 'Fancy' },
              ]}
              onChange={(motion) => set({ motion })}
            />
          </div>
        </section>

        <section className="settings-section">
          <h3>Celebrations</h3>
          <label className="setting">
            <span className="setting-label">
              Confetti
              <small>When the last open task in a list is completed.</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.confetti}
              onChange={(e) => set({ confetti: e.target.checked })}
            />
          </label>
          <div className="setting">
            <span className="setting-label">Completion sound</span>
            <Segmented<SoundKind>
              label="Completion sound"
              value={settings.sound}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'chime', label: 'Chime' },
                { id: 'pop', label: 'Pop' },
                { id: 'blip', label: 'Blip' },
              ]}
              onChange={(sound) => {
                set({ sound });
                playSound(sound);
              }}
            />
          </div>
          {settings.sound !== 'off' && (
            <label className="setting">
              <span className="setting-label">Volume</span>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={settings.volume}
                onChange={(e) => set({ volume: Number(e.target.value) })}
                onPointerUp={() => playSound()}
                onKeyUp={() => playSound()}
              />
            </label>
          )}
          <button
            type="button"
            className="try-btn"
            onClick={() => {
              confetti();
              playFanfare();
            }}
          >
            Try the celebration
          </button>
        </section>

        <p className="settings-foot">Saved on the server, so every device you use gets the same settings.</p>
      </div>
    </dialog>
  );
}
