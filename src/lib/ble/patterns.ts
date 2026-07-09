/**
 * Rhythm patterns: a pattern is a sequence of steps, each holding an
 * intensity (0-100 %) and a duration in milliseconds. Patterns are played in
 * a loop by the pattern player and mapped to each device's protocol.
 */

export interface PatternStep {
  /** 0-100 %. */
  intensity: number;
  /** Step duration in milliseconds. */
  ms: number;
}

export interface Pattern {
  id: string;
  name: string;
  steps: PatternStep[];
  /** Presets are read-only; custom patterns can be edited/deleted. */
  preset?: boolean;
}

function step(intensity: number, ms: number): PatternStep {
  return { intensity, ms };
}

function sineWave(steps: number, ms: number, min = 5, max = 100): PatternStep[] {
  return Array.from({ length: steps }, (_, i) => {
    const phase = (i / steps) * Math.PI * 2;
    const value = min + ((Math.sin(phase - Math.PI / 2) + 1) / 2) * (max - min);
    return step(Math.round(value), ms);
  });
}

export const PRESET_PATTERNS: Pattern[] = [
  {
    id: 'preset-wave',
    name: 'Vague',
    preset: true,
    steps: sineWave(16, 200),
  },
  {
    id: 'preset-pulse',
    name: 'Pulsation',
    preset: true,
    steps: [step(100, 300), step(0, 300)],
  },
  {
    id: 'preset-heartbeat',
    name: 'Battement de cœur',
    preset: true,
    steps: [step(100, 150), step(20, 120), step(80, 150), step(0, 600)],
  },
  {
    id: 'preset-ramp',
    name: 'Montée',
    preset: true,
    steps: [
      ...Array.from({ length: 10 }, (_, i) => step((i + 1) * 10, 250)),
      step(0, 500),
    ],
  },
  {
    id: 'preset-stairs',
    name: 'Escalier',
    preset: true,
    steps: [
      step(25, 800),
      step(50, 800),
      step(75, 800),
      step(100, 800),
      step(0, 400),
    ],
  },
  {
    id: 'preset-tease',
    name: 'Taquin',
    preset: true,
    steps: [
      step(60, 200),
      step(0, 400),
      step(90, 150),
      step(30, 300),
      step(0, 700),
      step(100, 250),
      step(0, 250),
      step(45, 500),
    ],
  },
];

const STORAGE_KEY = 'ble-custom-patterns';

export function loadCustomPatterns(): Pattern[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is Pattern =>
        p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.steps)
    );
  } catch {
    return [];
  }
}

export function saveCustomPatterns(patterns: Pattern[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(patterns));
}

export function newPatternId(): string {
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function patternDurationMs(pattern: Pattern): number {
  return pattern.steps.reduce((total, s) => total + s.ms, 0);
}
