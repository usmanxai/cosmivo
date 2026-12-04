'use client';

import { useCallback, useRef } from 'react';
import { ComplianceBar } from '@/components/intelligence/ComplianceBar';
import { ExtractionLayer } from '@/components/intelligence/ExtractionLayer';
import { IntelligenceConnectors } from '@/components/intelligence/IntelligenceConnectors';
import { LiveCallPanel } from '@/components/intelligence/LiveCallPanel';
import { MobileDownwardFlow } from '@/components/intelligence/MobileDownwardFlow';
import { OutcomePayload } from '@/components/intelligence/OutcomePayload';
import { SectionHeader } from '@/components/intelligence/SectionHeader';
import { UseCaseTabs } from '@/components/intelligence/UseCaseTabs';
import { useIntelligenceDemo } from '@/components/intelligence/useIntelligenceDemo';
import { cn } from '@/lib/cn';

export function UseCasesIntelligenceSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const flowContainerRef = useRef<HTMLDivElement | null>(null);
  const callCardRef = useRef<HTMLDivElement | null>(null);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null]);
  const payloadCardRef = useRef<HTMLDivElement | null>(null);

  const {
    useCase,
    snapshot,
    isEntered,
    reducedMotion,
    hoveredChip,
    setHoveredChip,
    selectUseCase,
    getSignalTelemetry,
  } = useIntelligenceDemo(sectionRef);

  const setChipRef = useCallback((index: 0 | 1 | 2, el: HTMLButtonElement | null) => {
    chipRefs.current[index] = el;
  }, []);

  const extractingActive =
    snapshot.phase === 'extracting-interest' ||
    snapshot.phase === 'extracting-time' ||
    snapshot.phase === 'extracting-location' ||
    snapshot.phase === 'payload-complete';

  const anyChipsVisible =
    snapshot.chipsVisible[0] || snapshot.chipsVisible[1] || snapshot.chipsVisible[2];
  const anyPayloadVisible =
    snapshot.dispositionVisible ||
    snapshot.fieldsVisible[0] ||
    snapshot.fieldsVisible[1] ||
    snapshot.fieldsVisible[2];

  return (
    <section
      ref={sectionRef}
      id="use-cases"
      aria-label="Use Cases and Call Intelligence"
      className="relative overflow-x-clip border-t border-[rgba(23,63,50,0.12)] bg-[var(--cosmivo-beige)] py-16 sm:py-20"
    >
      {/* Extremely subtle sage ambient radial backdrop shapes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-[56%] h-[460px] w-[460px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(127,155,115,0.13)_0%,rgba(127,155,115,0)_70%)]" />
      </div>

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader isEntered={isEntered} reducedMotion={reducedMotion} />

        <UseCaseTabs
          activeUseCase={snapshot.useCaseId}
          isEntered={isEntered}
          reducedMotion={reducedMotion}
          onSelect={selectUseCase}
        />

        {/* Intelligence Flow Region */}
        <div
          id="cosmivo-intelligence-panel"
          role="tabpanel"
          aria-label={`${useCase.label} extraction flow`}
          ref={flowContainerRef}
          className="relative mt-10 sm:mt-12"
        >
          {/* Subtle pale-green glow region behind the desktop connector flow during active extraction */}
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute left-1/2 top-1/2 hidden h-56 w-[44%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(127,155,115,0.22)_0%,rgba(127,155,115,0)_72%)] transition-[transform,opacity] duration-500 lg:block',
              !reducedMotion && extractingActive
                ? 'scale-105 opacity-100'
                : 'scale-95 opacity-35',
            )}
          />

          {/* Desktop smooth SVG Bézier connectors & moving signal dot */}
          <IntelligenceConnectors
            containerRef={flowContainerRef}
            callCardRef={callCardRef}
            chipRefs={chipRefs}
            payloadCardRef={payloadCardRef}
            useCaseId={snapshot.useCaseId}
            pathsRevealed={snapshot.pathsRevealed}
            crmReady={snapshot.crmReady}
            hoveredChip={hoveredChip}
            reducedMotion={reducedMotion}
            getSignalTelemetry={getSignalTelemetry}
          />

          {/* Responsive Layout: Desktop 3-column Horizontal Flow -> Mobile/Tablet Vertical Flow */}
          <div className="relative z-10 flex flex-col items-stretch lg:grid lg:grid-cols-[minmax(0,256px)_minmax(0,1fr)_minmax(0,358px)] lg:items-center lg:gap-5 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)_minmax(0,390px)] xl:gap-8">
            {/* LEFT: Live AI Call Panel */}
            <LiveCallPanel
              ref={callCardRef}
              phase={snapshot.phase}
              timer={useCase.timer}
              callActive={snapshot.callActive}
              timerVisible={snapshot.timerVisible}
              isEntered={isEntered}
              reducedMotion={reducedMotion}
            />

            {/* Mobile/Tablet Vertical Connector 1 */}
            <MobileDownwardFlow
              active={anyChipsVisible}
              reducedMotion={reducedMotion}
              label="Call conversation flows to extracted fields"
            />

            {/* CENTER: Extraction Chips */}
            <ExtractionLayer
              chips={useCase.chips}
              chipsVisible={snapshot.chipsVisible}
              phase={snapshot.phase}
              hoveredChip={hoveredChip}
              reducedMotion={reducedMotion}
              onHoverChip={setHoveredChip}
              setChipRef={setChipRef}
            />

            {/* Mobile/Tablet Vertical Connector 2 */}
            <MobileDownwardFlow
              active={anyPayloadVisible}
              reducedMotion={reducedMotion}
              label="Extracted fields populate structured JSON payload"
            />

            {/* RIGHT: Extracted Outcome Payload */}
            <OutcomePayload
              ref={payloadCardRef}
              useCase={useCase}
              dispositionVisible={snapshot.dispositionVisible}
              fieldsVisible={snapshot.fieldsVisible}
              recentField={snapshot.recentField}
              hoveredChip={hoveredChip}
              crmReady={snapshot.crmReady}
              isEntered={isEntered}
              reducedMotion={reducedMotion}
            />
          </div>
        </div>

        {/* Compliance Verification Bar */}
        <ComplianceBar
          complianceCount={snapshot.complianceCount}
          isEntered={isEntered}
          reducedMotion={reducedMotion}
        />
      </div>
    </section>
  );
}
