export type LifecycleStepIndex = 0 | 1 | 2 | 3;

export type LifecycleMicroKind = 'trigger' | 'safety' | 'conversation' | 'sync';

export interface LifecycleStep {
  index: LifecycleStepIndex;
  number: '01' | '02' | '03' | '04';
  title: string;
  description: string;
  engineStatus: string;
  microKind: LifecycleMicroKind;
  /** Active display window (ms) before advancing to the next stage. */
  holdMs: number;
  /** Transition travel window (ms) from this stage to the next. */
  transitionMs: number;
}

export const LIFECYCLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const lifecycleSteps: readonly LifecycleStep[] = [
  {
    index: 0,
    number: '01',
    title: 'Trigger a Call',
    description:
      'Start calls immediately from CRM lead webhooks or upload consented CSV contact lists.',
    engineStatus: 'Lead received',
    microKind: 'trigger',
    holdMs: 2200,
    transitionMs: 500,
  },
  {
    index: 1,
    number: '02',
    title: 'Pre-Dial Safety Gate',
    description:
      'Checks customer consent, central opt-out lists, calling hours (09:00–21:00 IST), and prepaid credit before dialing.',
    engineStatus: 'Safety checks passed',
    microKind: 'safety',
    holdMs: 2200,
    transitionMs: 500,
  },
  {
    index: 2,
    number: '03',
    title: 'Live Multilingual Conversation',
    description:
      'AI callers speak naturally in English, Hindi, or Telugu grounded in your business knowledge.',
    engineStatus: 'Conversation live',
    microKind: 'conversation',
    holdMs: 2800,
    transitionMs: 500,
  },
  {
    index: 3,
    number: '04',
    title: 'Transcript & CRM Sync',
    description:
      'Delivers full call recordings/transcripts and structured JSON dispositions straight back to your system.',
    engineStatus: 'Outcome synced',
    microKind: 'sync',
    holdMs: 2200,
    transitionMs: 500,
  },
] as const;

export const TOTAL_CYCLE_MS = lifecycleSteps.reduce(
  (sum, s) => sum + s.holdMs + s.transitionMs,
  0,
);
