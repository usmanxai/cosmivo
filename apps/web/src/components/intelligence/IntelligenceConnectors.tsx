'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { type SignalTelemetry } from '@/components/intelligence/useIntelligenceDemo';
import { type UseCaseId } from '@/components/intelligence/types';

interface Point {
  x: number;
  y: number;
}

interface CubicCurve {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
  d: string;
}

interface TrackGeometry {
  width: number;
  height: number;
  toChip: [CubicCurve, CubicCurve, CubicCurve];
  toPayload: [CubicCurve, CubicCurve, CubicCurve];
  arrowStart: Point;
  arrowEnd: Point;
}

function makeHorizontalBezier(from: Point, to: Point): CubicCurve {
  const dx = Math.max(24, (to.x - from.x) * 0.52);
  const p1 = { x: from.x + dx, y: from.y };
  const p2 = { x: to.x - dx, y: to.y };
  const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  return { p0: from, p1, p2, p3: to, d };
}

function evalCubic(curve: CubicCurve, t: number): Point {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * curve.p0.x + b * curve.p1.x + c * curve.p2.x + d * curve.p3.x,
    y: a * curve.p0.y + b * curve.p1.y + c * curve.p2.y + d * curve.p3.y,
  };
}

interface IntelligenceConnectorsProps {
  containerRef: RefObject<HTMLDivElement | null>;
  callCardRef: RefObject<HTMLDivElement | null>;
  chipRefs: RefObject<Array<HTMLButtonElement | null>>;
  payloadCardRef: RefObject<HTMLDivElement | null>;
  useCaseId: UseCaseId;
  pathsRevealed: [boolean, boolean, boolean];
  crmReady: boolean;
  hoveredChip: 0 | 1 | 2 | null;
  reducedMotion: boolean;
  getSignalTelemetry: () => SignalTelemetry;
}

export function IntelligenceConnectors({
  containerRef,
  callCardRef,
  chipRefs,
  payloadCardRef,
  useCaseId,
  pathsRevealed,
  crmReady,
  hoveredChip,
  reducedMotion,
  getSignalTelemetry,
}: IntelligenceConnectorsProps) {
  const [geometry, setGeometry] = useState<TrackGeometry | null>(null);
  const dotGroupRef = useRef<SVGGElement | null>(null);
  const geometryRef = useRef<TrackGeometry | null>(null);
  geometryRef.current = geometry;

  useLayoutEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const callEl = callCardRef.current;
      const payloadEl = payloadCardRef.current;
      const chips = chipRefs.current;

      if (!container || !callEl || !payloadEl || chips.length < 3 || !chips[0] || !chips[1] || !chips[2]) {
        return;
      }

      const cRect = container.getBoundingClientRect();
      if (window.innerWidth < 1024 || cRect.width < 800 || cRect.height < 60) {
        setGeometry(null);
        return;
      }

      const callRect = callEl.getBoundingClientRect();
      const payloadRect = payloadEl.getBoundingClientRect();
      const chipRects = [
        chips[0].getBoundingClientRect(),
        chips[1].getBoundingClientRect(),
        chips[2].getBoundingClientRect(),
      ];

      const callRightX = callRect.right - cRect.left;
      const callAnchorY = callRect.top - cRect.top + callRect.height * 0.56;

      const payloadLeftX = payloadRect.left - cRect.left;
      const payloadAnchorY = payloadRect.top - cRect.top + payloadRect.height * 0.48;
      const entryX = payloadLeftX - 20;

      const offsets = [-12, 0, 12];

      const toChip = [0, 1, 2].map((i) => {
        const chipR = chipRects[i];
        return makeHorizontalBezier(
          { x: callRightX, y: callAnchorY + offsets[i] },
          { x: chipR.left - cRect.left - 3, y: chipR.top - cRect.top + chipR.height / 2 },
        );
      }) as [CubicCurve, CubicCurve, CubicCurve];

      const toPayload = [0, 1, 2].map((i) => {
        const chipR = chipRects[i];
        return makeHorizontalBezier(
          { x: chipR.right - cRect.left + 3, y: chipR.top - cRect.top + chipR.height / 2 },
          { x: entryX, y: payloadAnchorY },
        );
      }) as [CubicCurve, CubicCurve, CubicCurve];

      setGeometry({
        width: cRect.width,
        height: cRect.height,
        toChip,
        toPayload,
        arrowStart: { x: entryX, y: payloadAnchorY },
        arrowEnd: { x: payloadLeftX - 4, y: payloadAnchorY },
      });
    };

    const frame = window.requestAnimationFrame(measure);
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener('resize', measure);
      };
    }

    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    if (callCardRef.current) ro.observe(callCardRef.current);
    if (payloadCardRef.current) ro.observe(payloadCardRef.current);
    chipRefs.current.forEach((el) => {
      if (el) ro.observe(el);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [containerRef, callCardRef, chipRefs, payloadCardRef, useCaseId]);

  useEffect(() => {
    const dotEl = dotGroupRef.current;
    if (!dotEl) return;

    if (reducedMotion) {
      dotEl.style.opacity = '0';
      return;
    }

    let rafId = 0;

    const updateDot = () => {
      const g = geometryRef.current;
      const telemetry = getSignalTelemetry();

      if (
        !g ||
        telemetry.activeTrack === null ||
        telemetry.segment === null ||
        telemetry.fadeAlpha <= 0.01
      ) {
        dotEl.style.opacity = '0';
      } else {
        const curve =
          telemetry.segment === 'to-chip'
            ? g.toChip[telemetry.activeTrack]
            : g.toPayload[telemetry.activeTrack];
        const pt = evalCubic(curve, telemetry.progress);
        dotEl.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
        dotEl.style.opacity = telemetry.fadeAlpha.toFixed(2);
      }

      rafId = window.requestAnimationFrame(updateDot);
    };

    rafId = window.requestAnimationFrame(updateDot);
    return () => window.cancelAnimationFrame(rafId);
  }, [getSignalTelemetry, reducedMotion]);

  if (!geometry) return null;

  const anyPathRevealed = pathsRevealed[0] || pathsRevealed[1] || pathsRevealed[2];

  return (
    <svg
      aria-hidden="true"
      width={geometry.width}
      height={geometry.height}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      className="pointer-events-none absolute inset-0 z-0 hidden lg:block"
      fill="none"
    >
      {/* Track curves: base muted guide + active revealed green strokes */}
      {[0, 1, 2].map((idx) => {
        const revealed = reducedMotion || pathsRevealed[idx];
        const isHovered = hoveredChip === idx;
        const dimmedByOtherHover = hoveredChip !== null && !isHovered;

        const strokeOpacity = isHovered
          ? 0.95
          : dimmedByOtherHover
            ? 0.18
            : revealed
              ? 0.65
              : 0.18;

        const strokeWidth = isHovered ? 2.4 : 1.75;

        return (
          <g key={idx}>
            {/* Subtle resting guide line */}
            <path
              d={geometry.toChip[idx].d}
              stroke="#7F9B73"
              strokeOpacity={0.22}
              strokeWidth={1.4}
              strokeLinecap="round"
            />
            <path
              d={geometry.toPayload[idx].d}
              stroke="#7F9B73"
              strokeOpacity={0.2}
              strokeWidth={1.4}
              strokeLinecap="round"
            />

            {/* Animated active stroke along Left -> Chip */}
            <path
              d={geometry.toChip[idx].d}
              pathLength={1}
              stroke={isHovered ? '#173F32' : '#4A8B4F'}
              strokeOpacity={revealed ? strokeOpacity : 0}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={1}
              strokeDashoffset={revealed ? 0 : 1}
              style={{
                transition: reducedMotion
                  ? 'none'
                  : 'stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1), stroke-opacity 240ms ease, stroke-width 180ms ease',
              }}
            />

            {/* Animated active stroke along Chip -> Payload */}
            <path
              d={geometry.toPayload[idx].d}
              pathLength={1}
              stroke={isHovered ? '#173F32' : '#4A8B4F'}
              strokeOpacity={revealed ? strokeOpacity : 0}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={1}
              strokeDashoffset={revealed ? 0 : 1}
              style={{
                transition: reducedMotion
                  ? 'none'
                  : 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1) 90ms, stroke-opacity 240ms ease, stroke-width 180ms ease',
              }}
            />
          </g>
        );
      })}

      {/* Entry arrow into Extracted Outcome Payload */}
      <g
        style={{
          opacity: reducedMotion || anyPathRevealed ? 1 : 0.28,
          transition: reducedMotion ? 'none' : 'opacity 300ms ease',
        }}
      >
        <line
          x1={geometry.arrowStart.x}
          y1={geometry.arrowStart.y}
          x2={geometry.arrowEnd.x}
          y2={geometry.arrowEnd.y}
          stroke={crmReady ? '#2F6B4F' : '#4A8B4F'}
          strokeWidth={1.9}
          strokeLinecap="round"
        />
        <path
          d={`M ${(geometry.arrowEnd.x - 5).toFixed(1)} ${(geometry.arrowEnd.y - 4.5).toFixed(1)} L ${geometry.arrowEnd.x.toFixed(1)} ${geometry.arrowEnd.y.toFixed(1)} L ${(geometry.arrowEnd.x - 5).toFixed(1)} ${(geometry.arrowEnd.y + 4.5).toFixed(1)}`}
          stroke={crmReady ? '#2F6B4F' : '#4A8B4F'}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Moving green data signal dot */}
      <g ref={dotGroupRef} style={{ opacity: 0 }}>
        <circle r={7} fill="#7F9B73" fillOpacity={0.32} />
        <circle r={3.8} fill="#2F6B4F" />
        <circle r={1.6} fill="#FAF6EE" />
      </g>
    </svg>
  );
}
