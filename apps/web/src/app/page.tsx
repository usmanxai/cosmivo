import { BookDemoSection } from '@/components/BookDemoSection';
import { BrandLogo } from '@/components/BrandLogo';
import { CallingPlatformSection } from '@/components/capabilities/CallingPlatformSection';
import { HeroSection } from '@/components/hero/HeroSection';
import { UseCasesIntelligenceSection } from '@/components/intelligence/UseCasesIntelligenceSection';
import { LandingNavbar } from '@/components/LandingNavbar';
import { CallLifecycleSection } from '@/components/lifecycle/CallLifecycleSection';
import { UsagePricingSection } from '@/components/pricing/UsagePricingSection';

const FAQS = [
  {
    q: 'What does Cosmivo do as an AI calling software?',
    a: 'Cosmivo automates outbound and follow-up business phone calls using multilingual AI voice agents. You define the call script, upload company FAQs, trigger calls via CRM webhooks or consented CSV lists, and receive structured transcripts and outcomes after every call.',
  },
  {
    q: 'Which languages and voices are available?',
    a: 'Pilot voice presets support Indian English (en-IN), Hindi (hi-IN), and Telugu (te-IN) out of the box, with regional rollout expanding across Tamil, Kannada, and Malayalam.',
  },
  {
    q: 'How does Cosmivo prevent spam or compliance violations?',
    a: 'Every outbound call passes through a strict pre-dial gate before dialing. Calls missing valid consent, matching your central suppression/opt-out list, or outside 09:00–21:00 IST are automatically blocked.',
  },
  {
    q: 'How are AI phone calls billed?',
    a: 'Usage-based INR billing with zero mandatory base software fee during the pilot. Connected calls are billed pro-rata by connected seconds (pilot tiers ₹3.50 – ₹7.00/min), while unconnected attempts (busy, no-answer, failed) cost ₹0.00.',
  },
];

export default function MarketingLandingPage() {
  return (
    <div className="min-h-screen bg-[#F6F5EF] text-[#111111]">
      <LandingNavbar />

      <main>
        <HeroSection />

        <CallLifecycleSection />

        <CallingPlatformSection />

        <UseCasesIntelligenceSection />

        <UsagePricingSection />

        {/* FAQ */}
        <section id="faq" className="border-t border-[#DDD6C8] bg-[#F6F5EF] py-14 sm:py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="font-display text-2xl font-bold text-[#173F32] sm:text-3xl">
              Frequently Asked Questions
            </h2>
            <div className="mt-6 divide-y divide-[#DDD6C8] rounded-xl border border-[#DDD6C8] bg-[#FFFFFF]">
              {FAQS.map((item) => (
                <div key={item.q} className="p-5 sm:p-6">
                  <h3 className="text-base font-semibold text-[#173F32]">{item.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#4E5E55]">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
        <BookDemoSection />
      </main>

      <footer className="border-t border-[#DDD6C8] bg-[#FAF4EA] py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 text-xs text-[#4E5E55] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-4">
            <BrandLogo href="/" size="sm" />
            <span>Cosmic Digitalz · AI Calling Software · Beyond human hours.</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a href="#book-demo" className="font-medium text-[#173F32] hover:underline">
              Book Demo
            </a>
            <span>Consent &amp; TRAI/DPDP checks enforced prior to live PSTN dialing.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
