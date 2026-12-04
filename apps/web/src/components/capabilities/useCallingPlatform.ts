'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  type CapabilityIndex,
  TOTAL_PLATFORM_CYCLE_MS,
  capabilities,
} from '@/components/capabilities/types';

export interface CallingPlatformState {
  activeIndex: CapabilityIndex | null;
  isEntered: boolean;
  isPaused: boolean;
  reducedMotion: boolean;
  getSignalProgress: () => number;
  setHoveredIndex: (index: CapabilityIndex | null) => void;
  selectIndex: (index: CapabilityIndex) => void;
  setInteractionPaused: (paused: boolean) => void;
}

function resolvePlatformAtTime(elapsedMs: number): {
  index: CapabilityIndex;
  progress: number;
} {
  const t = ((elapsedMs % TOTAL_PLATFORM_CYCLE_MS) + TOTAL_PLATFORM_CYCLE_MS) % TOTAL_PLATFORM_CYCLE_MS;
  let cursor = 0;

  for (const cap of capabilities) {
    if (t < cursor + cap.holdMs) {
      const local = t - cursor;
      const u = local / cap.holdMs;
      // Hold smoothly around the card node for ~72% of holdMs, then travel smoothly across the arc in the final ~28%
      const arcPhase =
        u <= 0.72 ? 0 : 1 - Math.pow(1 - (u - 0.72) / 0.28, 3);
      return {
        index: cap.index,
        progress: cap.index + arcPhase,
      };
    }
    cursor += cap.holdMs;
  }

  return { index: 0, progress: 0 };
}

export function useCallingPlatform(sectionRef: RefObject<HTMLElement | null>): CallingPlatformState {
  const [autoIndex, setAutoIndex] = useState<CapabilityIndex>(0);
  const [hoveredIndex, setHoveredIndexState] = useState<CapabilityIndex | null>(null);
  const [isEntered, setIsEntered] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const elapsedRef = useRef(0);
  const lastTsRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const pausedRef = useRef(false);
  const hoveredRef = useRef<CapabilityIndex | null>(null);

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

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsEntered(true);
      setIsInView(true);
      return;
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry.isIntersecting);
        if (entry.isIntersecting) {
          setIsEntered(true);
        }
      },
      { threshold: 0.14 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [sectionRef]);

  const setHoveredIndex = useCallback((index: CapabilityIndex | null) => {
    hoveredRef.current = index;
    setHoveredIndexState(index);
    if (index === null) {
      lastTsRef.current = null;
    } else {
      progressRef.current = index;
    }
  }, []);

  const selectIndex = useCallback((index: CapabilityIndex) => {
    let acc = 0;
    for (const cap of capabilities) {
      if (cap.index === index) break;
      acc += cap.holdMs;
    }
    elapsedRef.current = acc;
    progressRef.current = index;
    setAutoIndex(index);
    lastTsRef.current = null;
  }, []);

  const setInteractionPaused = useCallback((paused: boolean) => {
    pausedRef.current = paused;
    setIsPaused(paused);
    if (!paused) {
      lastTsRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isEntered || !isInView || reducedMotion) {
      lastTsRef.current = null;
      return;
    }

    let rafId = 0;

    const tick = (now: number) => {
      if (!pausedRef.current && hoveredRef.current === null) {
        if (lastTsRef.current !== null) {
          const dt = Math.min(100, now - lastTsRef.current);
          elapsedRef.current = (elapsedRef.current + dt) % TOTAL_PLATFORM_CYCLE_MS;
        }
        lastTsRef.current = now;

        const { index, progress } = resolvePlatformAtTime(elapsedRef.current);
        progressRef.current = progress;
        setAutoIndex((prev) => (prev === index ? prev : index));
      } else {
        lastTsRef.current = null;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isEntered, isInView, reducedMotion]);

  const activeIndex: CapabilityIndex | null =
    hoveredIndex !== null ? hoveredIndex : reducedMotion ? null : autoIndex;

  const getSignalProgress = useCallback(() => {
    if (hoveredRef.current !== null) {
      return hoveredRef.current;
    }
    return progressRef.current;
  }, []);

  return {
    activeIndex,
    isEntered,
    isPaused: isPaused || hoveredIndex !== null,
    reducedMotion,
    getSignalProgress,
    setHoveredIndex,
    selectIndex,
    setInteractionPaused,
  };
}
