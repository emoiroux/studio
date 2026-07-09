'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Pattern } from '@/lib/ble/patterns';

export interface PlayerState {
  pattern: Pattern | null;
  stepIndex: number;
  playing: boolean;
  loop: boolean;
  /** Playback speed multiplier: 2 = twice as fast. */
  speed: number;
}

/**
 * Steps through a pattern and pushes each step's intensity through
 * `onIntensity`. Loop and speed can be changed while playing.
 */
export function usePatternPlayer(onIntensity: (percent: number) => void) {
  const [state, setState] = useState<PlayerState>({
    pattern: null,
    stepIndex: 0,
    playing: false,
    loop: true,
    speed: 1,
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onIntensityRef = useRef(onIntensity);
  onIntensityRef.current = onIntensity;
  const loopRef = useRef(state.loop);
  const speedRef = useRef(state.speed);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const stop = useCallback(() => {
    clearTimer();
    onIntensityRef.current(0);
    setState((prev) => ({ ...prev, playing: false, stepIndex: 0 }));
  }, []);

  const play = useCallback(
    (pattern: Pattern) => {
      clearTimer();
      if (pattern.steps.length === 0) return;
      setState((prev) => ({ ...prev, pattern, playing: true, stepIndex: 0 }));

      const tick = (index: number) => {
        const step = pattern.steps[index];
        onIntensityRef.current(step.intensity);
        setState((prev) => ({ ...prev, stepIndex: index }));
        const duration = Math.max(20, step.ms / speedRef.current);
        const next = index + 1;
        timerRef.current = setTimeout(() => {
          if (next >= pattern.steps.length) {
            if (loopRef.current) {
              tick(0);
            } else {
              onIntensityRef.current(0);
              setState((prev) => ({ ...prev, playing: false, stepIndex: 0 }));
            }
          } else {
            tick(next);
          }
        }, duration);
      };

      tick(0);
    },
    []
  );

  const setLoop = useCallback((loop: boolean) => {
    loopRef.current = loop;
    setState((prev) => ({ ...prev, loop }));
  }, []);

  const setSpeed = useCallback((speed: number) => {
    speedRef.current = speed;
    setState((prev) => ({ ...prev, speed }));
  }, []);

  // Make sure the devices are stopped when leaving the page.
  useEffect(() => () => clearTimer(), []);

  return { state, play, stop, setLoop, setSpeed };
}

export type PatternPlayer = ReturnType<typeof usePatternPlayer>;
