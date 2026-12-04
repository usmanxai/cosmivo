'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type LifecycleStepIndex,
  TOTAL_CYCLE_MS,
  lifecycleSteps,
} from '@/components/lifecycle/types';

export interface LifecycleTimelineState {
  /** Authoritative active index (0..3), or null when reduced-motion is idle. */
  activeStep: LifecycleStepIndex | null;
  /** True while pointer/focus is holding a stage steady. */
  isPaused: boolean;
  /** True when prefers-reduced-motion: reduce is active. */
  reducedMotion: boolean;
  /** Live fractional stage + travel progress in [0, 4) for SVG signal node tracking without 60fps React re-renders. */
  getCyclePhasePosition: () => number;
  setHoveredStep: (step: LifecycleStepIndex | null) => void;
  setInteractionPaused: (paused: boolean) => void;
}

function resolveStepAtTime(elapsedMs: number): {
  step: LifecycleStepIndex;
  phasePosition: number;
} {
  const t = ((elapsedMs % TOTAL_CYCLE_MS) + TOTAL_CYCLE_MS) % TOTAL_CYCLE_MS;
  let cursor = 0;

  for (const item of lifecycleSteps) {
    const stepTotal = item.holdMs + item.transitionMs;
    if (t < cursor + stepTotal) {
      const local = t - cursor;
      if (local <= item.holdMs) {
        // Signal lingers gently / slows right near the stage node while card holds active.
        const settleFraction = 0.08 * (local / item.holdMs);
        return {
          step: item.index,
          phasePosition: item.index + settleFraction,
        };
      }
      // Smooth eased advance toward next stage during the 500ms transition window.
      const u = (local - item.holdMs) / item.transitionMs;
      // Cubic-out approximation aligned with cubic-bezier(0.22, 1, 0.36, 1)
      const eased = 1 - Math.pow(1 - u, 3);
      return {
        step: u > 0.72 ? (((item.index + 1) % 4) as LifecycleStepIndex) : item.index,
        phasePosition: item.index + 0.08 + 0.92 * eased,
      };
    }
    cursor += stepTotal;
  }

  return { step: 0, phasePosition: 0 };
}

export function useCallLifecycle(): LifecycleTimelineState {
  const [autoStep, setAutoStep] = useState<LifecycleStepIndex>(0);
  const [hoveredStep, setHoveredStepState] = useState<LifecycleStepIndex | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const elapsedMsRef = useRef(0);
  const lastFrameTsRef = useRef<number | null>(null);
  const phasePosRef = useRef(0);
  const pausedRef = useRef(false);
  const hoveredRef = useRef<LifecycleStepIndex | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const setHoveredStep = useCallback((step: LifecycleStepIndex | null) => {
    hoveredRef.current = step;
    setHoveredStepState(step);
  }, []);

  const setInteractionPaused = useCallback((paused: boolean) => {
    pausedRef.current = paused;
    setIsPaused(paused);
    if (!paused) {
      lastFrameTsRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      return;
    }

    let rafId = 0;

    const tick = (now: number) => {
      if (!pausedRef.current && hoveredRef.current === null) {
        if (lastFrameTsRef.current !== null) {
          const dt = Math.min(100, now - lastFrameTsRef.current);
          elapsedMsRef.current = (elapsedMsRef.current + dt) % TOTAL_CYCLE_MS;
        }
        lastFrameTsRef.current = now;

        const { step, phasePosition } = resolveStepAtTime(elapsedMsRef.current);
        phasePosRef.current = phasePosition;
        setAutoStep((prev) => (prev === step ? prev : step));
      } else {
        lastFrameTsRef.current = null;
        if (hoveredRef.current !== null) {
          phasePosRef.current = hoveredRef.current;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const activeStep: LifecycleStepIndex | null =
    hoveredStep !== null ? hoveredStep : reducedMotion ? null : autoStep;

  const getCyclePhasePosition = useCallback(() => {
    if (hoveredRef.current !== null) {
      return hoveredRef.current;
    }
    return phasePosRef.current;
  }, []);

  return {
    activeStep,
    isPaused: isPaused || hoveredStep !== null,
    reducedMotion,
    getCyclePhasePosition,
    setHoveredStep,
    setInteractionPaused,
  };
}
