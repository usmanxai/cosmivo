import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  FileSpreadsheet,
  Webhook,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { PublicVoicePreview } from '@/components/PublicVoicePreview';

const MODES = [
  {
    icon: Bot,
    title: 'AI Employee Studio',
    desc: 'Configure identity, instructions, grounded knowledge, voice presets, and strict structured extraction schemas with immutable version publishing.',
  },
  {
    icon: Webhook,
    title: 'Instant Lead Response',
    desc: 'Accept signed, idempotent lead webhooks from CRMs, validate consent and calling windows, reserve credit atomically, and dispatch within seconds.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Consented CSV Campaigns',
    desc: 'Map columns, validate E.164 numbers, enforce central opt-out suppression, preview maximum cost before launch, and pause or cancel anytime.',
  },
];

const FAQS = [
  {
    q: 'What is included in the Cosmivo P0 Controlled Pilot?',
    a: 'Workspace isolation, AI Employee Studio with immutable versioning, tenant-scoped text knowledge base, browser voice testing, English/Hindi/Telugu validated voices, Instant Lead webhooks, basic CSV campaigns, structured outcomes, and manual prepaid INR credits.',
  },
  {
    q: 'Does Cosmivo allow unrestricted automated cold calling?',
    a: 'No. Cosmivo is built around consented outreach and fail-closed dispatch gates. Missing consent, active opt-out suppression, suspended workspaces, or out-of-window calls are blocked before dialing.',
  },
  {
    q: 'How does pricing work?',
    a: 'Usage-based INR billing without a mandatory base subscription. Pilot pricing tiers under evaluation are ₹3.50 / ₹5.00 / ₹7.00 per connected minute, billed pro-rata by connected seconds with zero usage charges for unconnected calls.',
  },
];

export default function MarketingLandingPage() {
  return (
    <div className="min-h-screen bg-[#F6F5EF] text-[#111111]">
      <header className="border-b border-[#DDD6C8] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <BrandLogo href="/" size="md" />
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-[#173F32] hover:bg-[#F3E6D2]/60"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 rounded-lg bg-[#173F32] px-4 py-2 text-sm font-medium text-[#FFFFFF] hover:bg-[#2F6B4F]"
            >
              Start pilot
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#DFCBB0] bg-[#F3E6D2] px-3 py-1 text-xs font-medium text-[#173F32]">
                <span>Cosmic Digitalz · India-First P0 Controlled Pilot</span>
              </div>
              <h1 className="mt-5 text-4xl font-bold tracking-tight text-[#111111] sm:text-5xl">
                Deploy AI voice employees built for real business outcomes.
              </h1>
              <p className="mt-4 max-w-2xl text-lg text-[#4E5E55]">
                Beyond human hours. Configure multilingual AI employees in English, Hindi, and Telugu,
                verify responses in your browser before dialing, and capture structured CRM outcomes with
                built-in consent and suppression controls.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#173F32] px-5 py-3 text-sm font-medium text-[#FFFFFF] hover:bg-[#2F6B4F]"
                >
                  Create workspace
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] px-5 py-3 text-sm font-medium text-[#173F32] hover:bg-[#FAF4EA]"
                >
                  Open existing studio
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <PublicVoicePreview />
            </div>
          </div>
        </section>

        {/* Product Modes */}
        <section className="border-t border-[#DDD6C8] bg-[#FFFFFF] py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold text-[#111111]">
              One core pipeline: Workspace → AI Employee → Version → Conversation → Outcome
            </h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {MODES.map((mode) => {
                const Icon = mode.icon;
                return (
                  <div
                    key={mode.title}
                    className="rounded-xl border border-[#DDD6C8] bg-[#FAF4EA] p-6"
                  >
                    <Icon className="h-5 w-5 text-[#173F32]" />
                    <h3 className="mt-4 text-lg font-semibold text-[#173F32]">{mode.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#4E5E55]">{mode.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Pricing Explanation */}
        <section className="border-t border-[#DDD6C8] bg-[#F6F5EF] py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="rounded-2xl border border-[#DDD6C8] bg-[#F3E6D2]/60 p-8">
              <h2 className="text-2xl font-semibold text-[#173F32]">
                Transparent, usage-based INR pricing
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-[#3E4B44]">
                No mandatory base software subscription during the P0 pilot. Credits are tracked in an
                append-only paise ledger, reserved atomically before outbound calls, and settled pro-rata
                by connected seconds.
              </p>
              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                {[
                  { tier: 'Pilot Usage Hypothesis', rate: '₹3.50 – ₹7.00 / min', note: 'Connected seconds pro-rata' },
                  { tier: 'Unconnected Attempts', rate: '₹0.00', note: 'Reserved balance released automatically' },
                  { tier: 'Browser Voice Testing', rate: 'Included in pilot', note: 'Isolated from PSTN dialing' },
                ].map((item) => (
                  <div key={item.tier} className="rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] p-4">
                    <div className="text-xs font-medium uppercase tracking-wider text-[#61766B]">
                      {item.tier}
                    </div>
                    <div className="mt-2 text-xl font-bold text-[#173F32]">{item.rate}</div>
                    <div className="mt-1 text-xs text-[#4E5E55]">{item.note}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-[#DDD6C8] bg-[#FFFFFF] py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold text-[#111111]">Frequently Asked Questions</h2>
            <div className="mt-6 divide-y divide-[#DDD6C8] rounded-xl border border-[#DDD6C8]">
              {FAQS.map((item) => (
                <div key={item.q} className="p-5">
                  <h3 className="text-base font-semibold text-[#173F32]">{item.q}</h3>
                  <p className="mt-2 text-sm text-[#4E5E55]">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DDD6C8] bg-[#FAF4EA] py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 text-xs text-[#4E5E55] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-4">
            <BrandLogo href="/" size="sm" />
            <span>Cosmic Digitalz · Beyond human hours.</span>
          </div>
          <div className="flex gap-4">
            <span>Controlled Pilot Notice: Consent & TRAI/DPDP review required prior to PSTN launch.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
