'use client';

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { cn } from '@/lib/cn';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#173F32] text-[#FFFFFF] hover:bg-[#2F6B4F] border border-[#173F32] disabled:opacity-50',
  secondary:
    'bg-[#F3E6D2] text-[#173F32] hover:bg-[#EAD8BD] border border-[#DDD6C8] disabled:opacity-50',
  outline:
    'bg-[#FFFFFF] text-[#173F32] hover:bg-[#FAF4EA] border border-[#DDD6C8] disabled:opacity-50',
  ghost:
    'bg-transparent text-[#173F32] hover:bg-[#F3E6D2]/60 border border-transparent disabled:opacity-50',
  danger:
    'bg-[#8C2318] text-[#FFFFFF] hover:bg-[#721B12] border border-[#8C2318] disabled:opacity-50',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg',
  md: 'h-10 px-4 text-sm rounded-lg',
  lg: 'h-11 px-5 text-sm rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </button>
  );
}

export function Card({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] p-5',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

type BadgeTone = 'forest' | 'sage' | 'beige' | 'success' | 'warning' | 'danger' | 'neutral';

const BADGE_TONES: Record<BadgeTone, string> = {
  forest: 'bg-[#173F32] text-[#FFFFFF] border-[#173F32]',
  sage: 'bg-[#E6EFEA] text-[#173F32] border-[#C9DBD1]',
  beige: 'bg-[#F3E6D2] text-[#173F32] border-[#DFCBB0]',
  success: 'bg-[#E6F2EB] text-[#173F32] border-[#BDDAC8]',
  warning: 'bg-[#FDF3DF] text-[#7A4B00] border-[#EDD39E]',
  danger: 'bg-[#FCEAE8] text-[#8C2318] border-[#F0BDB7]',
  neutral: 'bg-[#EDE9DF] text-[#3E4B44] border-[#DDD6C8]',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold text-[#111111]">{title}</h1>
        {description ? (
          <p className="mt-1 text-sm text-[#4E5E55]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function LoadingState({ label = 'Loading Cosmivo workspace...' }: { label?: string }) {
  return (
    <div
      className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] p-8 text-center"
      role="status"
      aria-live="polite"
    >
      <BrandLogo href="" size="sm" className="mb-4 opacity-90" />
      <div className="flex items-end gap-1 h-5 mb-3" aria-hidden="true">
        <span className="voice-bar w-1 h-3 rounded-full bg-[#2F6B4F]" />
        <span className="voice-bar w-1 h-5 rounded-full bg-[#173F32]" style={{ animationDelay: '0.15s' }} />
        <span className="voice-bar w-1 h-3.5 rounded-full bg-[#61766B]" style={{ animationDelay: '0.3s' }} />
      </div>
      <p className="text-sm text-[#4E5E55]">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  showBrand = false,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  showBrand?: boolean;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CFC6B4] bg-[#FAF4EA] px-6 py-12 text-center">
      {showBrand ? <BrandLogo href="" size="sm" className="mb-4" /> : null}
      <h3 className="text-base font-semibold text-[#173F32]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#4E5E55]">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load this data',
  message,
  onRetry,
  permissionDenied = false,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  permissionDenied?: boolean;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-xl border border-[#F0BDB7] bg-[#FCEAE8] px-6 py-8 text-center"
      role="alert"
    >
      {permissionDenied ? (
        <ShieldAlert className="h-7 w-7 text-[#8C2318] mb-2" />
      ) : (
        <AlertTriangle className="h-7 w-7 text-[#8C2318] mb-2" />
      )}
      <h3 className="text-base font-semibold text-[#8C2318]">
        {permissionDenied ? 'Permission denied' : title}
      </h3>
      <p className="mt-1 max-w-lg text-sm text-[#6E2219]">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] p-6">
        <h3 id="confirm-title" className="text-lg font-semibold text-[#111111]">
          {title}
        </h3>
        <p className="mt-2 text-sm text-[#4E5E55]">{description}</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function StatusFeedback({
  type,
  message,
}: {
  type: 'success' | 'error' | 'info';
  message: string | null;
}) {
  if (!message) return null;
  const styles =
    type === 'success'
      ? 'border-[#BDDAC8] bg-[#E6F2EB] text-[#173F32]'
      : type === 'error'
        ? 'border-[#F0BDB7] bg-[#FCEAE8] text-[#8C2318]'
        : 'border-[#DDD6C8] bg-[#F3E6D2] text-[#173F32]';
  return (
    <div className={cn('rounded-lg border px-4 py-2.5 text-sm', styles)} role="status">
      {message}
    </div>
  );
}
