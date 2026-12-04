'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  BILLING_TIMELINE,
  type BillingDemoState,
  type BillingScenario,
  type PricingCardKind,
  TOTAL_BILLING_CYCLE_MS,
} from '@/components/pricing/types';

export interface BillingDemoSnapshot {
  state: BillingDemoState;
  scenario: BillingScenario;
  highlightedCard: PricingCardKind | null;
  connectedSeconds: number;
  speaker: 'ai' | 'customer';
  isEntered: boolean;
  isPaused: boolean;
  reducedMotion: boolean;
  hoveredCard: PricingCardKind | null;
  setHoveredCard: (card: PricingCardKind | null) => void;
  setInteractionPaused: (paused: boolean) => void;
}

interface TimelineEval {
  state: BillingDemoState;
  scenario: BillingScenario;
  highlightedCard: PricingCardKind | null;
  connectedSeconds: number;
  speaker: 'ai' | 'customer';
}

function evaluateTimeline(elapsedMs: number): TimelineEval {
  const t = ((elapsedMs % TOTAL_BILLING_CYCLE_MS) + TOTAL_BILLING_CYCLE_MS) % TOTAL_BILLING_CYCLE_MS;
  let cursor = 0;

  for (const frame of BILLING_TIMELINE) {
    if (t < cursor + frame.durationMs) {
      const localMs = t - cursor;
      const ratio = localMs / frame.durationMs;

      if (frame.state === 'connected') {
        return {
          state: 'connected',
          scenario: frame.scenario,
          highlightedCard: frame.highlightedCard,
          connectedSeconds: ratio > 0.45 ? 1 : 0,
          speaker: 'ai',
        };
      }

      if (frame.state === 'conversation') {
        const sec = Math.min(4, 1 + Math.floor(ratio * 4));
        const speaker = ratio >= 0.4 && ratio < 0.78 ? 'customer' : 'ai';
        return {
          state: 'conversation',
          scenario: frame.scenario,
          highlightedCard: frame.highlightedCard,
          connectedSeconds: sec,
          speaker,
        };
      }

      if (frame.state === 'ending' || frame.state === 'settling' || frame.state === 'complete') {
        return {
          state: frame.state,
          scenario: frame.scenario,
          highlightedCard: frame.highlightedCard,
          connectedSeconds: 4,
          speaker: 'ai',
        };
      }

      return {
        state: frame.state,
        scenario: frame.scenario,
        highlightedCard: frame.highlightedCard,
        connectedSeconds: 0,
        speaker: 'ai',
      };
    }
    cursor += frame.durationMs;
  }

  return {
    state: 'lead',
    scenario: 'connected',
    highlightedCard: null,
    connectedSeconds: 0,
    speaker: 'ai',
  };
}

function getHoverSnapshot(card: PricingCardKind): TimelineEval {
  if (card === 'unconnected') {
    return {
      state: 'ringing',
      scenario: 'unanswered',
      highlightedCard: 'unconnected',
      connectedSeconds: 0,
      speaker: 'ai',
    };
  }
  if (card === 'connected') {
    return {
      state: 'conversation',
      scenario: 'connected',
      highlightedCard: 'connected',
      connectedSeconds: 4,
      speaker: 'ai',
    };
  }
  return {
    state: 'browser_test',
    scenario: 'browser_test',
    highlightedCard: 'browser_test',
    connectedSeconds: 0,
    speaker: 'ai',
  };
}

export function useBillingDemo(sectionRef: RefObject<HTMLElement | null>): BillingDemoSnapshot {
  const [isEntered, setIsEntered] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hoveredCard, setHoveredCardState] = useState<PricingCardKind | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [evalState, setEvalState] = useState<TimelineEval>(() => evaluateTimeline(0));

  const elapsedMsRef = useRef(0);
  const lastTsRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const hoveredRef = useRef<PricingCardKind | null>(null);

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

  const setHoveredCard = useCallback((card: PricingCardKind | null) => {
    hoveredRef.current = card;
    setHoveredCardState(card);
    if (card === null) {
      lastTsRef.current = null;
    }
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
          elapsedMsRef.current = (elapsedMsRef.current + dt) % TOTAL_BILLING_CYCLE_MS;
        }
        lastTsRef.current = now;

        const next = evaluateTimeline(elapsedMsRef.current);
        setEvalState((prev) =>
          prev.state === next.state &&
          prev.scenario === next.scenario &&
          prev.connectedSeconds === next.connectedSeconds &&
          prev.speaker === next.speaker &&
          prev.highlightedCard === next.highlightedCard
            ? prev
            : next,
        );
      } else {
        lastTsRef.current = null;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isEntered, isInView, reducedMotion]);

  const resolved = hoveredCard !== null ? getHoverSnapshot(hoveredCard) : evalState;

  return {
    ...resolved,
    isEntered,
    isPaused: isPaused || hoveredCard !== null,
    reducedMotion,
    hoveredCard,
    setHoveredCard,
    setInteractionPaused,
  };
}
