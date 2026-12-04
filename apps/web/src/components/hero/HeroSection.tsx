import { ArrowRight } from 'lucide-react';
import { HeroCallPhone } from '@/components/hero/HeroCallPhone';

export function HeroSection() {
  return (
    <section
      aria-label="Cosmivo overview"
      className="overflow-x-clip bg-[#F3E6D2] pb-12 pt-[82px] sm:pb-14 sm:pt-[104px] lg:flex lg:min-h-[100svh] lg:items-center lg:pb-14 lg:pt-[104px]"
    >
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 sm:gap-10 sm:px-6 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] lg:gap-12">
        {/* LEFT (~55%): Dominant H1, description, Book Demo CTA */}
        <div className="max-w-[680px] text-left">
          <h1 className="font-display text-[clamp(2.05rem,8vw,2.65rem)] font-bold leading-[1.06] tracking-[-0.03em] text-[#173F32] sm:text-[clamp(2.5rem,4.2vw,4.25rem)] sm:leading-[1.03]">
            AI phone callers that dial, converse, and book outcomes 24/7.
          </h1>

          <p className="mt-4 max-w-[590px] text-[15px] leading-relaxed text-[#3E4B44] sm:mt-5 sm:text-lg">
            Beyond human hours. Automate instant lead callbacks, appointment confirmations, and
            consented outbound campaigns with natural voices, live call transcripts, and built-in
            consent controls.
          </p>

          <div className="mt-6 sm:mt-8">
            <a
              href="#book-demo"
              className="group touch-manipulation inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#173F32] px-6 py-3.5 text-sm font-medium text-[#FAF5EC] transition-colors duration-200 hover:bg-[#2F6B4F] sm:w-auto focus-visible:outline-2 focus-visible:outline-[#173F32]"
            >
              <span>Book Demo</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </a>
          </div>
        </div>

        {/* RIGHT (~45%): Stylized animated AI phone call experience */}
        <div className="flex justify-center lg:justify-end">
          <HeroCallPhone />
        </div>
      </div>
    </section>
  );
}
