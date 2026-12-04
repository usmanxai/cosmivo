export type BillingDemoState =
  | 'lead'
  | 'reserve'
  | 'dialing'
  | 'ringing'
  | 'connected'
  | 'conversation'
  | 'ending'
  | 'settling'
  | 'complete'
  | 'no_answer'
  | 'browser_test';

export type BillingScenario = 'connected' | 'unanswered' | 'browser_test';

export type PricingCardKind = 'unconnected' | 'connected' | 'browser_test';

export interface BillingTimelineFrame {
  id: string;
  scenario: BillingScenario;
  state: BillingDemoState;
  durationMs: number;
  highlightedCard: PricingCardKind | null;
}

/**
 * Single authoritative ~19.5s sequence covering:
 * - Loop A: Connected Call (~11.1s)
 * - Loop B: Unanswered Call (~5.7s)
 * - Loop C: Browser Voice Test (~2.7s)
 */
export const BILLING_TIMELINE: readonly BillingTimelineFrame[] = [
  // Loop A — Connected Call (11.1s)
  { id: 'a-lead', scenario: 'connected', state: 'lead', durationMs: 950, highlightedCard: null },
  {
    id: 'a-reserve',
    scenario: 'connected',
    state: 'reserve',
    durationMs: 950,
    highlightedCard: null,
  },
  {
    id: 'a-dialing',
    scenario: 'connected',
    state: 'dialing',
    durationMs: 1000,
    highlightedCard: 'unconnected',
  },
  {
    id: 'a-ringing',
    scenario: 'connected',
    state: 'ringing',
    durationMs: 1700,
    highlightedCard: 'unconnected',
  },
  {
    id: 'a-connected',
    scenario: 'connected',
    state: 'connected',
    durationMs: 700,
    highlightedCard: 'connected',
  },
  {
    id: 'a-conversation',
    scenario: 'connected',
    state: 'conversation',
    durationMs: 3200,
    highlightedCard: 'connected',
  },
  {
    id: 'a-ending',
    scenario: 'connected',
    state: 'ending',
    durationMs: 500,
    highlightedCard: 'connected',
  },
  {
    id: 'a-settling',
    scenario: 'connected',
    state: 'settling',
    durationMs: 700,
    highlightedCard: 'connected',
  },
  {
    id: 'a-complete',
    scenario: 'connected',
    state: 'complete',
    durationMs: 1400,
    highlightedCard: 'connected',
  },

  // Loop B — Unanswered Call (5.7s)
  {
    id: 'b-dialing',
    scenario: 'unanswered',
    state: 'dialing',
    durationMs: 850,
    highlightedCard: 'unconnected',
  },
  {
    id: 'b-ringing',
    scenario: 'unanswered',
    state: 'ringing',
    durationMs: 1850,
    highlightedCard: 'unconnected',
  },
  {
    id: 'b-no-answer',
    scenario: 'unanswered',
    state: 'no_answer',
    durationMs: 3000,
    highlightedCard: 'unconnected',
  },

  // Loop C — Browser Voice Testing Micro-Demo (2.7s)
  {
    id: 'c-browser-test',
    scenario: 'browser_test',
    state: 'browser_test',
    durationMs: 2700,
    highlightedCard: 'browser_test',
  },
] as const;

export const TOTAL_BILLING_CYCLE_MS = BILLING_TIMELINE.reduce(
  (sum, frame) => sum + frame.durationMs,
  0,
);

export const DEMO_CALLERS: Record<BillingScenario, { name: string; phone: string; source: string }> =
  {
    connected: {
      name: 'Arjun S.',
      phone: '+91 ••••••42',
      source: 'CRM Webhook',
    },
    unanswered: {
      name: 'Meera K.',
      phone: '+91 ••••••18',
      source: 'Consented List',
    },
    browser_test: {
      name: 'Browser Mic Session',
      phone: 'Zero PSTN dial',
      source: 'AI Studio Sandbox',
    },
  };
