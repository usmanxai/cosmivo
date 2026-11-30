'use client';

import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/cn';

interface BrandLogoProps {
  href?: string;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-6 w-auto',
  md: 'h-8 w-auto',
  lg: 'h-10 w-auto',
};

export function BrandLogo({
  href = '/',
  size = 'md',
  showTagline = false,
  className,
}: BrandLogoProps) {
  const content = (
    <div className={cn('inline-flex flex-col items-start', className)}>
      {/* Official Cosmivo logo rendered unmodified on light surface preserving 3:1 aspect ratio */}
      <Image
        src="/brand/cosmivo-logo.png"
        alt="cosmivo."
        width={1024}
        height={341}
        priority
        className={cn(SIZE_CLASSES[size], 'select-none object-contain')}
      />
      {showTagline ? (
        <span className="mt-1 text-xs font-medium tracking-wide text-[#61766B]">
          Beyond human hours.
        </span>
      ) : null}
    </div>
  );

  if (!href) {
    return content;
  }

  return (
    <Link
      href={href}
      className="inline-flex items-center rounded-md px-1 py-0.5 focus-visible:outline-2 focus-visible:outline-[#173F32]"
      aria-label="Cosmivo Home"
    >
      {content}
    </Link>
  );
}
