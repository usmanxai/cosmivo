'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { NavbarLanguageTicker } from '@/components/NavbarLanguageTicker';
import { cn } from '@/lib/cn';

const NAV_LINKS = [
  { href: '#call-flow', label: 'How It Works' },
  { href: '#capabilities', label: 'Capabilities' },
  { href: '#use-cases', label: 'Use Cases' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
] as const;

export function LandingNavbar() {
  const [visible, setVisible] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    lastScrollYRef.current = Math.max(0, window.scrollY);

    const onScroll = () => {
      const currentY = Math.max(0, window.scrollY);
      const delta = currentY - lastScrollYRef.current;

      if (mobileOpen) {
        setVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      if (currentY <= 28) {
        setVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      // Ignore mobile Safari/Android overscroll bounce near bottom of document
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      if (maxScroll > 0 && currentY >= maxScroll - 8 && delta < 0) {
        lastScrollYRef.current = currentY;
        return;
      }

      if (Math.abs(delta) < 8) {
        return;
      }

      if (delta > 0 && currentY > 64) {
        setVisible(false);
      } else if (delta < 0) {
        setVisible(true);
      }

      lastScrollYRef.current = currentY;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mobileOpen]);

  // Close mobile glass sheet on Escape key or outside tap/click
  useEffect(() => {
    if (!mobileOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mobileOpen]);

  const effectiveVisible = visible || mobileOpen;

  return (
    <header
      ref={headerRef}
      onFocusCapture={() => setVisible(true)}
      className={cn(
        'pointer-events-none fixed inset-x-0 top-0 z-40 px-2 pt-[max(0.625rem,env(safe-area-inset-top))] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 sm:pt-4',
        effectiveVisible ? 'translate-y-0 opacity-100' : '-translate-y-3 opacity-0',
      )}
    >
      <div
        className={cn(
          'cosmivo-liquid-glass relative mx-auto flex max-w-6xl items-center justify-between gap-1 overflow-hidden rounded-[20px] border border-white/70 px-2 py-1.5 ring-1 ring-[#173F32]/10 min-[400px]:gap-1.5 min-[400px]:px-2.5 min-[400px]:py-2 sm:gap-3 sm:rounded-[26px] sm:px-5 sm:py-2.5',
          effectiveVisible ? 'pointer-events-auto' : 'pointer-events-none',
        )}
      >
        {/* Specular top liquid-glass sheen */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/90 to-transparent"
        />

        <div className="relative flex min-w-0 items-center gap-1 min-[400px]:gap-1.5 sm:gap-3.5">
          <BrandLogo
            href="/"
            size="md"
            className="shrink-0 [&_img]:h-5 min-[400px]:[&_img]:h-6 sm:[&_img]:h-8"
          />
          <NavbarLanguageTicker />
        </div>

        <nav
          aria-label="Primary landing navigation"
          className="relative hidden items-center gap-1 text-sm font-medium text-[#2A3A32] lg:flex xl:gap-2"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-xl px-3 py-1.5 transition-colors hover:bg-[#173F32]/[0.07] hover:text-[#173F32]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="relative flex shrink-0 items-center gap-1 min-[400px]:gap-1.5 sm:gap-2.5">
          <Link
            href="/login"
            className="touch-manipulation whitespace-nowrap rounded-xl border border-[#173F32]/12 bg-white/45 px-2 py-1.5 text-[11px] font-medium text-[#173F32] transition-colors hover:bg-white/75 sm:px-3.5 sm:py-2 sm:text-sm"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="touch-manipulation inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#173F32] px-2.5 py-1.5 text-[11px] font-medium text-[#FFFFFF] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_rgba(23,63,50,0.18)] transition-colors hover:bg-[#2F6B4F] sm:gap-2 sm:px-4 sm:py-2 sm:text-sm"
          >
            <span>Sign up</span>
            <ArrowRight
              className="hidden h-3 w-3 min-[400px]:inline sm:h-4 sm:w-4"
              aria-hidden="true"
            />
          </Link>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-sheet"
            onClick={() => setMobileOpen((open) => !open)}
            className="touch-manipulation inline-flex h-7 w-7 items-center justify-center rounded-xl border border-[#173F32]/14 bg-white/55 text-[#173F32] transition-colors hover:bg-white/80 min-[400px]:h-8 min-[400px]:w-8 sm:h-9 sm:w-9 lg:hidden focus-visible:outline-2 focus-visible:outline-[#173F32]"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Liquid-glass expandable navigation drawer for mobile & tablet (< lg) */}
      {mobileOpen && (
        <nav
          id="mobile-nav-sheet"
          aria-label="Mobile navigation"
          className="cosmivo-liquid-glass pointer-events-auto relative mx-auto mt-2 max-w-6xl overflow-hidden rounded-[22px] border border-white/70 p-2.5 ring-1 ring-[#173F32]/10 lg:hidden"
        >
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="touch-manipulation flex min-h-[44px] items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#173F32] transition-colors hover:bg-[#173F32]/[0.08] active:bg-[#173F32]/[0.12]"
              >
                <span>{item.label}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#2F6B4F]" aria-hidden="true" />
              </a>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
