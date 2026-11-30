'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bot,
  BookOpen,
  Coins,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PhoneCall,
  Settings,
  Shield,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { Badge, Button, LoadingState } from '@/components/ui/primitives';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/agents', label: 'AI Employees', icon: Bot },
  { href: '/calls', label: 'Calls', icon: PhoneCall },
  { href: '/instant-leads', label: 'Instant Leads', icon: Webhook },
  { href: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { href: '/contacts', label: 'Contacts', icon: Users },
  { href: '/knowledge', label: 'Knowledge', icon: BookOpen },
  { href: '/usage', label: 'Usage / Credits', icon: Coins },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { token, user, workspaces, activeWorkspace, loading, setActiveWorkspaceId, logout } =
    useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!token || !user) {
      router.replace('/login');
      return;
    }
    if ((!user.email_verified || !activeWorkspace) && pathname !== '/onboarding') {
      router.replace('/onboarding');
    }
  }, [loading, token, user, activeWorkspace, pathname, router]);

  if (loading || !token || !user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <LoadingState label="Verifying workspace session..." />
      </div>
    );
  }

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="border-b border-[#DDD6C8] bg-[#FFFFFF] px-5 py-4">
          <BrandLogo href="/dashboard" size="sm" showTagline />
        </div>

        {workspaces.length > 0 ? (
          <div className="border-b border-[#DDD6C8] bg-[#FAF4EA] px-4 py-3">
            <label
              htmlFor="workspace-select"
              className="block text-[11px] font-medium uppercase tracking-wider text-[#61766B]"
            >
              Active Workspace
            </label>
            <select
              id="workspace-select"
              value={activeWorkspace?.id ?? ''}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 text-sm font-medium text-[#173F32]"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
            {activeWorkspace ? (
              <div className="mt-2 flex items-center justify-between text-xs text-[#4E5E55]">
                <span>P0 Controlled Pilot</span>
                <Badge tone={activeWorkspace.status === 'active' ? 'success' : 'danger'}>
                  {activeWorkspace.status}
                </Badge>
              </div>
            ) : null}
          </div>
        ) : null}

        <nav className="space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-[#173F32] text-[#FFFFFF]'
                    : 'text-[#243B32] hover:bg-[#F3E6D2]/70',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          {user.is_platform_admin ? (
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              className={cn(
                'mt-3 flex items-center gap-3 rounded-lg border border-[#DDD6C8] px-3 py-2.5 text-sm font-medium transition-colors',
                pathname.startsWith('/admin')
                  ? 'bg-[#173F32] text-[#FFFFFF]'
                  : 'bg-[#F3E6D2]/60 text-[#173F32] hover:bg-[#F3E6D2]',
              )}
            >
              <Shield className="h-4 w-4 shrink-0" />
              <span>Platform Admin</span>
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="border-t border-[#DDD6C8] bg-[#FAF4EA] p-4">
        <p className="truncate text-xs font-medium text-[#173F32]">{user.full_name || user.email}</p>
        <p className="truncate text-[11px] text-[#61766B]">{user.email}</p>
        <Button
          variant="outline"
          size="sm"
          className="mt-3 w-full justify-start"
          onClick={() => {
            logout();
            router.push('/login');
          }}
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F5EF] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#DDD6C8] bg-[#FFFFFF] lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{navContent}</div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#DDD6C8] bg-[#FFFFFF] px-4 py-3 lg:hidden">
        <BrandLogo href="/dashboard" size="sm" />
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DDD6C8] text-[#173F32]"
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-72 border-r border-[#DDD6C8] bg-[#FFFFFF] overflow-y-auto">
            {navContent}
          </div>
          <button
            type="button"
            aria-label="Close navigation overlay"
            className="flex-1 bg-[#111111]/40"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      ) : null}

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
