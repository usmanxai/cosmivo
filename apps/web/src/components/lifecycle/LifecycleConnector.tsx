'use client';

import { useEffect, useRef } from 'react';
import { type LifecycleStepIndex } from '@/components/lifecycle/types';

interface LifecycleConnectorProps {
  activeStep: LifecycleStepIndex | null;
  reducedMotion: boolean;
  isPaused: boolean;
  getCyclePhasePosition: () => number;
}

// Ellipse geometry behind the 4 desktop cards in 1000x620 viewBox
const CX = 500;
const CY = 310;
const RX = 316;
const RY = 216;

// Closed clockwise ellipse starting at Top (STEP 01) -> Right (02) -> Bottom (03) -> Left (04) -> Top (01)
const ELLIPSE_PATH_D = `M ${CX} ${CY - RY} A ${RX} ${RY} 0 0 1 ${CX + RX} ${CY} A ${RX} ${RY} 0 0 1 ${CX} ${CY + RY} A ${RX} ${RY} 0 0 1 ${CX - RX} ${CY} A ${RX} ${RY} 0 0 1 ${CX} ${CY - RY} Z`;

const QUADRANT_MID_ANGLES = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4] as const;

function ellipsePoint(theta: number): { x: number; y: number } {
  return {
    x: CX + RX * Math.cos(theta),
    y: CY + RY * Math.sin(theta),
  };
}

function phaseToTheta(phasePosition: number): number {
  return -Math.PI / 2 + (phasePosition * Math.PI) / 2;
}

export function LifecycleConnector({
  activeStep,
  reducedMotion,
  isPaused,
  getCyclePhasePosition,
}: LifecycleConnectorProps) {
  const signalRef = useRef<SVGCircleElement | null>(null);
  const haloRef = useRef<SVGCircleElement | null>(null);
  const activeArcRef = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    if (reducedMotion) {
      return;
    }

    let rafId = 0;

    const renderFrame = () => {
      const pos = getCyclePhasePosition();
      const theta = phaseToTheta(pos);
      const { x, y } = ellipsePoint(theta);

      if (signalRef.current) {
        signalRef.current.setAttribute('cx', x.toFixed(2));
        signalRef.current.setAttribute('cy', y.toFixed(2));
      }
      if (haloRef.current) {
        haloRef.current.setAttribute('cx', x.toFixed(2));
        haloRef.current.setAttribute('cy', y.toFixed(2));
      }

      if (activeArcRef.current) {
        if (isPaused && activeStep !== null) {
          // Highlight the full clockwise arc exiting the hovered/focused stage cleanly.
          activeArcRef.current.setAttribute('stroke-dasharray', '100 300');
          activeArcRef.current.setAttribute('stroke-dashoffset', `${-activeStep * 100}`);
        } else {
          // 68-unit trailing workflow signal segment ending cleanly at the moving signal node.
          const segmentLen = 68;
          const headUnits = (pos % 4) * 100;
          const tailStart = headUnits - segmentLen;
          activeArcRef.current.setAttribute('stroke-dasharray', `${segmentLen} ${400 - segmentLen}`);
          activeArcRef.current.setAttribute('stroke-dashoffset', `${-tailStart}`);
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeStep, reducedMotion, isPaused, getCyclePhasePosition]);

  const initialPoint = ellipsePoint(phaseToTheta(activeStep ?? 0));

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 620"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      {/* Persistent low-opacity dotted circular workflow path */}
      <path
        d={ELLIPSE_PATH_D}
        fill="none"
        stroke="rgba(23, 63, 50, 0.18)"
        strokeWidth="2"
        strokeDasharray="4 7"
        strokeLinecap="round"
        pathLength={400}
      />

      {/* Animated traveling arc highlight */}
      {!reducedMotion ? (
        <path
          ref={activeArcRef}
          d={ELLIPSE_PATH_D}
          fill="none"
          stroke="#2F6B4F"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeOpacity="0.65"
          pathLength={400}
          strokeDasharray="68 332"
          strokeDashoffset="0"
        />
      ) : null}

      {/* Clockwise directional chevron markers in all four quadrants */}
      {QUADRANT_MID_ANGLES.map((theta, idx) => {
        const pt = ellipsePoint(theta);
        const tangentRad = Math.atan2(RY * Math.cos(theta), -RX * Math.sin(theta));
        const angleDeg = (tangentRad * 180) / Math.PI;
        const isLit = activeStep === idx;

        return (
          <g
            key={idx}
            transform={`translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`}
          >
            <circle cx="0" cy="0" r="9" fill="#F3E6D2" />
            <path
              d="M -4 -4 L 4 0 L -4 4 Z"
              fill={isLit ? '#2F6B4F' : 'rgba(23, 63, 50, 0.36)'}
            />
          </g>
        );
      })}

      {/* Moving subtle signal node travelling clockwise around the engine */}
      {!reducedMotion ? (
        <>
          <circle
            ref={haloRef}
            cx={initialPoint.x}
            cy={initialPoint.y}
            r="10"
            fill="rgba(127, 155, 115, 0.25)"
          />
          <circle
            ref={signalRef}
            cx={initialPoint.x}
            cy={initialPoint.y}
            r="5.5"
            fill="#2F6B4F"
            stroke="#F3E6D2"
            strokeWidth="2.2"
          />
        </>
      ) : null}
    </svg>
  );
}
