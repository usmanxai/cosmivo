'use client';

import { useEffect, useRef } from 'react';
import { type CapabilityIndex } from '@/components/capabilities/types';

interface PlatformConnectorArcsProps {
  activeIndex: CapabilityIndex | null;
  reducedMotion: boolean;
  isPaused: boolean;
  getSignalProgress: () => number;
}

// Anchors aligned cleanly with top center of 3 equal desktop grid cards (accounting for grid gap)
const NODES = [159.5, 500, 840.5] as const;
const BASE_Y = 72;
const CTRL_Y = 14;

const ARC_1_D = `M ${NODES[0]} ${BASE_Y} Q 329.75 ${CTRL_Y} ${NODES[1]} ${BASE_Y}`;
const ARC_2_D = `M ${NODES[1]} ${BASE_Y} Q 670.25 ${CTRL_Y} ${NODES[2]} ${BASE_Y}`;

function evalQuad(p0x: number, p1x: number, p2x: number, t: number): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * p0x + 2 * mt * t * p1x + t * t * p2x,
    y: mt * mt * BASE_Y + 2 * mt * t * CTRL_Y + t * t * BASE_Y,
  };
}

export function PlatformConnectorArcs({
  activeIndex,
  reducedMotion,
  isPaused,
  getSignalProgress,
}: PlatformConnectorArcsProps) {
  const arc1ActiveRef = useRef<SVGPathElement | null>(null);
  const arc2ActiveRef = useRef<SVGPathElement | null>(null);
  const travelerRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    if (reducedMotion) {
      return;
    }

    let rafId = 0;

    const frame = () => {
      const p = getSignalProgress();

      // Update traveler position across Arc 1 (p in 0..1) or Arc 2 (p in 1..2), or rest on Node 3 (p in 2..3)
      let x: number = NODES[0];
      let y = BASE_Y;
      let arc1Draw = 0;
      let arc2Draw = 0;
      let showTraveler = false;

      if (p >= 0 && p < 1) {
        const pt = evalQuad(NODES[0], 329.75, NODES[1], p);
        x = pt.x;
        y = pt.y;
        arc1Draw = p * 100;
        showTraveler = p > 0.02 && p < 0.98;
      } else if (p >= 1 && p < 2) {
        const u = p - 1;
        const pt = evalQuad(NODES[1], 670.25, NODES[2], u);
        x = pt.x;
        y = pt.y;
        arc1Draw = 100;
        arc2Draw = u * 100;
        showTraveler = u > 0.02 && u < 0.98;
      } else {
        // Card 3 active (resting calm before returning to Card 1)
        const u = Math.min(1, Math.max(0, p - 2));
        x = NODES[2];
        y = BASE_Y;
        arc1Draw = u > 0.72 ? 0 : 100;
        arc2Draw = u > 0.72 ? 0 : 100;
        showTraveler = false;
      }

      if (isPaused && activeIndex !== null) {
        arc1Draw = activeIndex >= 1 ? 100 : 0;
        arc2Draw = activeIndex >= 2 ? 100 : 0;
        showTraveler = false;
      }

      if (arc1ActiveRef.current) {
        arc1ActiveRef.current.setAttribute('stroke-dashoffset', `${100 - arc1Draw}`);
      }
      if (arc2ActiveRef.current) {
        arc2ActiveRef.current.setAttribute('stroke-dashoffset', `${100 - arc2Draw}`);
      }
      if (travelerRef.current) {
        travelerRef.current.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)})`);
        travelerRef.current.style.opacity = showTraveler ? '1' : '0';
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeIndex, reducedMotion, isPaused, getSignalProgress]);

  return (
    <div aria-hidden="true" className="relative z-20 -mb-[1px] hidden md:block">
      <svg
        viewBox="0 0 1000 72"
        preserveAspectRatio="none"
        className="pointer-events-none block h-[58px] w-full overflow-visible"
      >
        {/* Static subtle dashed arches */}
        <path
          d={ARC_1_D}
          fill="none"
          stroke="rgba(23, 63, 50, 0.24)"
          strokeWidth="1.75"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
        <path
          d={ARC_2_D}
          fill="none"
          stroke="rgba(23, 63, 50, 0.24)"
          strokeWidth="1.75"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />

        {/* Animated active progression overlays */}
        {!reducedMotion ? (
          <>
            <path
              ref={arc1ActiveRef}
              d={ARC_1_D}
              fill="none"
              stroke="var(--cosmivo-green)"
              strokeWidth="2.2"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100"
              strokeDashoffset={100}
            />
            <path
              ref={arc2ActiveRef}
              d={ARC_2_D}
              fill="none"
              stroke="var(--cosmivo-green)"
              strokeWidth="2.2"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100"
              strokeDashoffset={100}
            />
            <g ref={travelerRef} style={{ opacity: 0 }}>
              <circle cx="0" cy="0" r="8" fill="rgba(127, 155, 115, 0.28)" />
              <circle
                cx="0"
                cy="0"
                r="4"
                fill="var(--cosmivo-green)"
                stroke="var(--cosmivo-beige)"
                strokeWidth="1.5"
              />
            </g>
          </>
        ) : null}

        {/* Three card top anchor dots */}
        {NODES.map((cx, idx) => {
          const isLit = activeIndex === idx;
          return (
            <g key={cx} transform={`translate(${cx}, ${BASE_Y})`}>
              <circle
                cx="0"
                cy="0"
                r={isLit ? 11 : 7}
                fill={isLit ? 'rgba(127, 155, 115, 0.28)' : 'rgba(127, 155, 115, 0.14)'}
                className="transition-all duration-300"
              />
              <circle
                cx="0"
                cy="0"
                r={isLit ? 5.5 : 4}
                fill={isLit ? 'var(--cosmivo-green)' : 'var(--cosmivo-sage-soft)'}
                stroke="#FAF5EC"
                strokeWidth="1.8"
                className="transition-all duration-300"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
