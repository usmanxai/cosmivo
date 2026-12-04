'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  PHASE_BOUNDARIES,
  USE_CASES,
  type IntelligencePhase,
  type UseCaseConfig,
  type UseCaseId,
} from '@/components/intelligence/types';

export interface SignalTelemetry {
  activeTrack: 0 | 1 | 2 | null;
  segment: 'to-chip' | 'to-payload' | null;
  progress: number;
  fadeAlpha: number;
}

export interface IntelligenceSnapshot {
  useCaseId: UseCaseId;
  phase: IntelligencePhase;
  complianceCount: number;
  callActive: boolean;
  timerVisible: boolean;
  chipsVisible: [boolean, boolean, boolean];
  pathsRevealed: [boolean, boolean, boolean];
  dispositionVisible: boolean;
  fieldsVisible: [boolean, boolean, boolean];
  recentField: 0 | 1 | 2 | null;
  crmReady: boolean;
  isTransitioningOut: boolean;
}

export interface IntelligenceDemoController {
  useCase: UseCaseConfig;
  snapshot: IntelligenceSnapshot;
  isEntered: boolean;
  reducedMotion: boolean;
  hoveredChip: 0 | 1 | 2 | null;
  setHoveredChip: (chipIndex: 0 | 1 | 2 | null) => void;
  selectUseCase: (id: UseCaseId) => void;
  getSignalTelemetry: () => SignalTelemetry;
}

function buildStaticCompletedSnapshot(useCaseId: UseCaseId): IntelligenceSnapshot {
  return {
    useCaseId,
    phase: 'payload-complete',
    complianceCount: 3,
    callActive: true,
    timerVisible: true,
    chipsVisible: [true, true, true],
    pathsRevealed: [true, true, true],
    dispositionVisible: true,
    fieldsVisible: [true, true, true],
    recentField: null,
    crmReady: true,
    isTransitioningOut: false,
  };
}

function resolveSnapshot(useCaseId: UseCaseId, elapsedMs: number): IntelligenceSnapshot {
  const b = PHASE_BOUNDARIES;

  let phase: IntelligencePhase = 'guardrails';
  if (elapsedMs < b.guardrailsEnd) phase = 'guardrails';
  else if (elapsedMs < b.aiSpeakingEnd) phase = 'ai-speaking';
  else if (elapsedMs < b.customerSpeakingEnd) phase = 'customer-speaking';
  else if (elapsedMs < b.extract0End) phase = 'extracting-interest';
  else if (elapsedMs < b.extract1End) phase = 'extracting-time';
  else if (elapsedMs < b.extract2End) phase = 'extracting-location';
  else if (elapsedMs < b.payloadCompleteEnd) phase = 'payload-complete';
  else phase = 'transition';

  let complianceCount = 0;
  if (elapsedMs >= 110) complianceCount = 1;
  if (elapsedMs >= 300) complianceCount = 2;
  if (elapsedMs >= 490) complianceCount = 3;
  if (phase === 'transition' && elapsedMs >= b.payloadCompleteEnd + 360) {
    complianceCount = 0;
  }

  const fadeOutCutoff = b.payloadCompleteEnd + 160;
  const isTransitioningOut = elapsedMs >= b.payloadCompleteEnd;

  const chip0Start = b.customerSpeakingEnd + 95;
  const chip1Start = b.extract0End + 95;
  const chip2Start = b.extract1End + 95;

  const field0Start = b.extract0End - 45;
  const field1Start = b.extract1End - 45;
  const field2Start = b.extract2End - 45;

  let recentField: 0 | 1 | 2 | null = null;
  if (elapsedMs >= field2Start && elapsedMs < field2Start + 500) {
    recentField = 2;
  } else if (elapsedMs >= field1Start && elapsedMs < field1Start + 500) {
    recentField = 1;
  } else if (elapsedMs >= field0Start && elapsedMs < field0Start + 500) {
    recentField = 0;
  }

  return {
    useCaseId,
    phase,
    complianceCount,
    callActive: elapsedMs >= 380 && elapsedMs < b.payloadCompleteEnd + 280,
    timerVisible: elapsedMs >= 520 && elapsedMs < b.payloadCompleteEnd + 240,
    chipsVisible: [
      elapsedMs >= chip0Start && elapsedMs < fadeOutCutoff,
      elapsedMs >= chip1Start && elapsedMs < fadeOutCutoff,
      elapsedMs >= chip2Start && elapsedMs < fadeOutCutoff,
    ],
    pathsRevealed: [
      elapsedMs >= b.customerSpeakingEnd && elapsedMs < fadeOutCutoff,
      elapsedMs >= b.extract0End && elapsedMs < fadeOutCutoff,
      elapsedMs >= b.extract1End && elapsedMs < fadeOutCutoff,
    ],
    dispositionVisible: elapsedMs >= b.customerSpeakingEnd + 180 && elapsedMs < fadeOutCutoff,
    fieldsVisible: [
      elapsedMs >= field0Start && elapsedMs < fadeOutCutoff,
      elapsedMs >= field1Start && elapsedMs < fadeOutCutoff,
      elapsedMs >= field2Start && elapsedMs < fadeOutCutoff,
    ],
    recentField,
    crmReady: elapsedMs >= b.extract2End + 120 && elapsedMs < fadeOutCutoff,
    isTransitioningOut,
  };
}

function resolveSignal(elapsedMs: number): SignalTelemetry {
  const b = PHASE_BOUNDARIES;
  const spans: Array<{ idx: 0 | 1 | 2; start: number; end: number }> = [
    { idx: 0, start: b.customerSpeakingEnd, end: b.extract0End },
    { idx: 1, start: b.extract0End, end: b.extract1End },
    { idx: 2, start: b.extract1End, end: b.extract2End },
  ];

  for (const span of spans) {
    if (elapsedMs >= span.start && elapsedMs < span.end) {
      const u = (elapsedMs - span.start) / (span.end - span.start);
      if (u < 0.42) {
        const localT = u / 0.42;
        return {
          activeTrack: span.idx,
          segment: 'to-chip',
          progress: 1 - Math.pow(1 - localT, 2),
          fadeAlpha: Math.min(1, localT * 4),
        };
      }
      if (u < 0.94) {
        const localT = (u - 0.42) / 0.52;
        return {
          activeTrack: span.idx,
          segment: 'to-payload',
          progress: 1 - Math.pow(1 - localT, 2),
          fadeAlpha: localT > 0.88 ? Math.max(0, (1 - localT) / 0.12) : 1,
        };
      }
    }
  }

  return { activeTrack: null, segment: null, progress: 0, fadeAlpha: 0 };
}

function snapshotEquals(a: IntelligenceSnapshot, b: IntelligenceSnapshot): boolean {
  return (
    a.useCaseId === b.useCaseId &&
    a.phase === b.phase &&
    a.complianceCount === b.complianceCount &&
    a.callActive === b.callActive &&
    a.timerVisible === b.timerVisible &&
    a.recentField === b.recentField &&
    a.dispositionVisible === b.dispositionVisible &&
    a.crmReady === b.crmReady &&
    a.isTransitioningOut === b.isTransitioningOut &&
    a.chipsVisible[0] === b.chipsVisible[0] &&
    a.chipsVisible[1] === b.chipsVisible[1] &&
    a.chipsVisible[2] === b.chipsVisible[2] &&
    a.pathsRevealed[0] === b.pathsRevealed[0] &&
    a.pathsRevealed[1] === b.pathsRevealed[1] &&
    a.pathsRevealed[2] === b.pathsRevealed[2] &&
    a.fieldsVisible[0] === b.fieldsVisible[0] &&
    a.fieldsVisible[1] === b.fieldsVisible[1] &&
    a.fieldsVisible[2] === b.fieldsVisible[2]
  );
}

export function useIntelligenceDemo(
  sectionRef: RefObject<HTMLElement | null>,
): IntelligenceDemoController {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isEntered, setIsEntered] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [hoveredChip, setHoveredChipState] = useState<0 | 1 | 2 | null>(null);
  const [snapshot, setSnapshot] = useState<IntelligenceSnapshot>(() =>
    resolveSnapshot('speed-to-lead', 0),
  );

  const useCaseIndexRef = useRef(0);
  const elapsedRef = useRef(0);
  const lastFrameTsRef = useRef<number | null>(null);
  const idleHoldMsRef = useRef(0);
  const hoveredChipRef = useRef<0 | 1 | 2 | null>(null);
  const signalRef = useRef<SignalTelemetry>({
    activeTrack: null,
    segment: null,
    progress: 0,
    fadeAlpha: 0,
  });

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

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry.isIntersecting);
        if (entry.isIntersecting) {
          setIsEntered(true);
        }
      },
      { threshold: 0.12 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [sectionRef]);

  useEffect(() => {
    if (reducedMotion) {
      const currentId = USE_CASES[useCaseIndexRef.current]?.id ?? 'speed-to-lead';
      setSnapshot(buildStaticCompletedSnapshot(currentId));
      signalRef.current = { activeTrack: null, segment: null, progress: 0, fadeAlpha: 0 };
      return;
    }

    if (!isEntered || !isInView) {
      lastFrameTsRef.current = null;
      return;
    }

    let rafId = 0;

    const tick = (now: number) => {
      if (lastFrameTsRef.current !== null) {
        const dt = Math.min(80, now - lastFrameTsRef.current);

        if (idleHoldMsRef.current > 0) {
          idleHoldMsRef.current = Math.max(0, idleHoldMsRef.current - dt);
        } else if (hoveredChipRef.current === null) {
          let nextElapsed = elapsedRef.current + dt;
          if (nextElapsed >= PHASE_BOUNDARIES.totalCycleMs) {
            nextElapsed = 0;
            useCaseIndexRef.current = (useCaseIndexRef.current + 1) % USE_CASES.length;
          }
          elapsedRef.current = nextElapsed;
        }
      }
      lastFrameTsRef.current = now;

      const currentId = USE_CASES[useCaseIndexRef.current]?.id ?? 'speed-to-lead';
      signalRef.current = resolveSignal(elapsedRef.current);

      const nextSnapshot = resolveSnapshot(currentId, elapsedRef.current);
      setSnapshot((prev) => (snapshotEquals(prev, nextSnapshot) ? prev : nextSnapshot));

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isEntered, isInView, reducedMotion]);

  const setHoveredChip = useCallback((chipIndex: 0 | 1 | 2 | null) => {
    hoveredChipRef.current = chipIndex;
    setHoveredChipState(chipIndex);
  }, []);

  const selectUseCase = useCallback(
    (id: UseCaseId) => {
      const idx = USE_CASES.findIndex((item) => item.id === id);
      if (idx < 0) return;

      useCaseIndexRef.current = idx;
      elapsedRef.current = 0;
      lastFrameTsRef.current = null;
      idleHoldMsRef.current = 180;
      signalRef.current = { activeTrack: null, segment: null, progress: 0, fadeAlpha: 0 };

      if (reducedMotion) {
        setSnapshot(buildStaticCompletedSnapshot(id));
      } else {
        setSnapshot(resolveSnapshot(id, 0));
      }
    },
    [reducedMotion],
  );

  const getSignalTelemetry = useCallback(() => signalRef.current, []);

  const useCase = USE_CASES.find((item) => item.id === snapshot.useCaseId) ?? USE_CASES[0];

  return {
    useCase,
    snapshot,
    isEntered,
    reducedMotion,
    hoveredChip,
    setHoveredChip,
    selectUseCase,
    getSignalTelemetry,
  };
}
