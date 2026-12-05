import type { SoundKind } from '../shared/types.ts';
import { getSettings } from './settings.ts';

const MASTER = 0.5;

let audio: AudioContext | null = null;

function ctx(): AudioContext {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  return audio;
}

function tone(
  ac: AudioContext,
  at: number,
  { freq, to, type = 'sine', dur, gain }: { freq: number; to?: number; type?: OscillatorType; dur: number; gain: number },
) {
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur * 0.6);
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

const SOUNDS: Record<Exclude<SoundKind, 'off'>, (ac: AudioContext, t: number, v: number) => void> = {
  chime: (ac, t, v) => {
    tone(ac, t, { freq: 1046.5, dur: 0.35, gain: 0.22 * v });
    tone(ac, t + 0.07, { freq: 1568, dur: 0.5, gain: 0.18 * v });
  },
  pop: (ac, t, v) => {
    tone(ac, t, { freq: 320, to: 960, dur: 0.12, gain: 0.35 * v });
  },
  blip: (ac, t, v) => {
    tone(ac, t, { freq: 1320, type: 'triangle', dur: 0.06, gain: 0.25 * v });
    tone(ac, t + 0.06, { freq: 1760, type: 'triangle', dur: 0.08, gain: 0.2 * v });
  },
};

export function playSound(kind: SoundKind = getSettings().sound, scale = 1) {
  if (kind === 'off') return;
  const ac = ctx();
  SOUNDS[kind](ac, ac.currentTime + 0.01, getSettings().volume * scale * MASTER);
}

export function playFanfare() {
  const { sound } = getSettings();
  if (sound === 'off') return;
  const volume = getSettings().volume * MASTER;
  const ac = ctx();
  const t = ac.currentTime + 0.02;
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) =>
    tone(ac, t + i * 0.09, { freq, type: 'triangle', dur: i === 3 ? 0.7 : 0.22, gain: 0.2 * volume }),
  );
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  shape: 'rect' | 'circle';
  gravity: number;
  drag: number;
}

let canvas: HTMLCanvasElement | null = null;
let particles: Particle[] = [];
let frame = 0;

function surface(): CanvasRenderingContext2D {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'fx-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
  }
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== innerWidth * dpr || canvas.height !== innerHeight * dpr) {
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

function palette(): string[] {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#14998c';
  return [accent, accent, '#f5b83d', '#ef5d8a', '#5aa7e6', '#8b6cf0', '#5cc46c'];
}

function tick() {
  const g = surface();
  g.clearRect(0, 0, innerWidth, innerHeight);
  particles = particles.filter((p) => p.life < p.maxLife && p.y < innerHeight + 40);
  for (const p of particles) {
    p.life++;
    p.vx *= p.drag;
    p.vy = p.vy * p.drag + p.gravity;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    const fade = Math.min(1, (p.maxLife - p.life) / 20);
    g.globalAlpha = fade;
    g.fillStyle = p.color;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    if (p.shape === 'circle') {
      g.beginPath();
      g.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      g.fill();
    } else {
      g.scale(1, Math.cos(p.life * 0.15 + p.vr * 40));
      g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    g.restore();
  }
  g.globalAlpha = 1;
  frame = particles.length ? requestAnimationFrame(tick) : 0;
}

function launch(batch: Particle[]) {
  particles.push(...batch);
  if (!frame) frame = requestAnimationFrame(tick);
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

export function burst(x: number, y: number) {
  const colors = palette();
  launch(
    Array.from({ length: 16 }, (_, i) => {
      const angle = (i / 16) * Math.PI * 2 + rand(-0.2, 0.2);
      const speed = rand(2.2, 4.6);
      return {
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        rot: 0,
        vr: 0,
        size: rand(3, 6),
        color: colors[i % colors.length],
        life: 0,
        maxLife: rand(26, 38),
        shape: 'circle' as const,
        gravity: 0.06,
        drag: 0.9,
      };
    }),
  );
}

export function confetti() {
  const colors = palette();
  const fromSide = (left: boolean) =>
    Array.from({ length: 90 }, () => ({
      x: left ? -10 : innerWidth + 10,
      y: innerHeight * rand(0.55, 0.85),
      vx: (left ? 1 : -1) * rand(6, 15),
      vy: rand(-17, -9),
      rot: rand(0, Math.PI),
      vr: rand(-0.25, 0.25),
      size: rand(7, 12),
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0,
      maxLife: rand(140, 200),
      shape: Math.random() < 0.25 ? ('circle' as const) : ('rect' as const),
      gravity: 0.32,
      drag: 0.985,
    }));
  launch([...fromSide(true), ...fromSide(false)]);
}
