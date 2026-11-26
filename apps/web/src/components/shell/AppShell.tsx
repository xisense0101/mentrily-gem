'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Command } from 'cmdk';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/ssr/BookOpenText';
import { CaretUpDownIcon } from '@phosphor-icons/react/dist/ssr/CaretUpDown';
import { CompassIcon } from '@phosphor-icons/react/dist/ssr/Compass';
import { CpuIcon } from '@phosphor-icons/react/dist/ssr/Cpu';
import { GraduationCapIcon } from '@phosphor-icons/react/dist/ssr/GraduationCap';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/ssr/SidebarSimple';
import { SignOutIcon } from '@phosphor-icons/react/dist/ssr/SignOut';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { StorefrontIcon } from '@phosphor-icons/react/dist/ssr/Storefront';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { signOutAction } from '@/app/sign-in/actions';
import { type WorkspaceNavContext } from '@/lib/workspace-context';
import { canAccessWorkspaceArea } from '@/lib/workspace-directory';
import { useInitialSidebarCollapsed } from '@/components/providers';

interface AppShellProps {
  workspace: WorkspaceNavContext;
  workspaces?: WorkspaceNavContext[];
  children: ReactNode;
}

export function AppShell({ workspace, workspaces, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const initialCollapsed = useInitialSidebarCollapsed();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [commandOpen, setCommandOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const availableWorkspaces = workspaces ?? [workspace];

  useEffect(() => {
    setHydrated(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setSwitcherOpen(false);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.body.setAttribute('data-sidebar-collapsed', next ? 'true' : 'false');
    document.cookie = `mentrily_sidebar=${next ? 'collapsed' : 'expanded'}; path=/; max-age=31536000; SameSite=Lax`;
  };

  const navItems = [
    { href: '/', label: 'Home & Whiteboard', icon: SquaresFourIcon },
    { href: `/w/${workspace.slug}`, label: 'Workspace Hub', icon: BookOpenTextIcon },
    ...(canAccessWorkspaceArea(workspace, 'builder')
      ? [{ href: `/w/${workspace.slug}/builder`, label: 'AI Course Builder', icon: SparkleIcon }]
      : []),
    { href: `/w/${workspace.slug}/labs`, label: 'Cyber & AI Labs', icon: TerminalWindowIcon },
    { href: `/w/${workspace.slug}/exam`, label: 'Proctoring & Code', icon: ShieldCheckIcon },
    { href: `/w/${workspace.slug}/live`, label: 'Video & Webinars', icon: VideoCameraIcon },
    { href: '/marketplace', label: 'Course Marketplace', icon: StorefrontIcon },
    ...(canAccessWorkspaceArea(workspace, 'admin')
      ? [{ href: `/w/${workspace.slug}/admin`, label: 'Admin & Connectors', icon: SlidersHorizontalIcon }]
      : []),
  ];

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-foreground/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        id="workspace-navigation"
        className={`fixed inset-y-0 left-0 z-40 flex h-screen w-[min(84vw,320px)] shrink-0 flex-col border-r border-border bg-surface px-4 py-5 shadow-xl transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 lg:shadow-none ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${
          collapsed ? 'lg:w-[76px] lg:px-2.5' : 'lg:w-[264px] lg:px-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <GraduationCapIcon weight="duotone" className="size-5" />
            </span>
            {(
              <span className={`font-display text-xl font-bold tracking-tight ${collapsed ? 'lg:hidden' : ''}`}>
                mentrily<span className="text-accent-warm">.</span>
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden size-11 place-items-center rounded-lg text-muted-ink hover:bg-surface-muted lg:grid"
          >
            <SidebarSimpleIcon weight="duotone" className="size-[18px]" />
          </button>
          <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="grid size-11 place-items-center rounded-lg text-muted-ink hover:bg-surface-muted lg:hidden">
            <SidebarSimpleIcon weight="duotone" className="size-5" />
          </button>
        </div>

        {/* Multi-Role URL-Sovereign Workspace Switcher */}
        <div ref={switcherRef} className="relative mt-5">
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-border bg-surface-muted/75 px-3 py-2.5 text-left transition hover:bg-surface-muted"
          >
            <div className="min-w-0">
              {!collapsed || mobileOpen ? (
                <>
                  <div className="truncate text-xs font-bold text-foreground">{workspace.name}</div>
                  <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                    {workspace.workspaceType} · {workspace.role}
                  </div>
                </>
              ) : (
                <CompassIcon weight="duotone" className="mx-auto size-5 text-primary" />
              )}
            </div>
            {(!collapsed || mobileOpen) && <CaretUpDownIcon weight="bold" className="size-3.5 shrink-0 text-muted-ink" />}
          </button>

          {switcherOpen && (
            <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-xl">
              {availableWorkspaces.map((ws) => (
                <button
                  key={ws.slug}
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setMobileOpen(false);
                    router.push(`/w/${ws.slug}`);
                  }}
                  className={`flex w-full flex-col rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-surface-muted ${
                    ws.slug === workspace.slug ? 'bg-accent-lavender font-bold text-primary' : ''
                  }`}
                >
                  <span>{ws.name}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-ink">
                    {ws.workspaceType}{ws.usedSeats === null ? '' : ` · ${ws.usedSeats}/${ws.maxSeats} seats`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <nav aria-label="Workspace navigation" className="mt-5 flex flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
          {navItems.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? label : undefined}
                className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[13.5px] transition ${
                  active
                    ? 'bg-accent-lavender font-bold text-primary shadow-xs'
                    : 'font-medium text-muted-ink hover:bg-surface-muted hover:text-foreground'
                } ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}
              >
                <Icon weight="duotone" className="size-[19px] shrink-0" />
                <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mb-3 flex flex-col gap-2 lg:hidden">
          <Link href={workspace.isPreview ? '/sign-in' : '/account'} onClick={() => setMobileOpen(false)} className="flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">
            {workspace.isPreview ? 'Sign in' : 'Your spaces'}
          </Link>
          {!workspace.isPreview && (
            <form action={signOutAction}>
              <button type="submit" className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground">
                <SignOutIcon weight="duotone" className="size-4" /> Sign out
              </button>
            </form>
          )}
        </div>
        {workspace.isPreview && (!collapsed || mobileOpen) && (
          <div className="mt-auto rounded-2xl border border-border bg-accent-peach/70 p-3.5 text-xs leading-relaxed">
            <div className="flex items-center gap-2 font-bold text-foreground">
              <CpuIcon weight="duotone" className="size-4 text-accent-warm" />
              <span>Workspace preview</span>
            </div>
            <p className="mt-1 text-muted-ink">
              Sample workspaces and service panels are here to explore. Live access depends on your account and connected services.
            </p>
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-3 border-b border-border bg-background/92 px-4 backdrop-blur-sm sm:px-6 lg:px-10">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} aria-controls="workspace-navigation" aria-expanded={mobileOpen} aria-label="Open navigation" data-ready={hydrated} className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-surface lg:hidden">
              <SidebarSimpleIcon weight="duotone" className="size-5" />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-sage px-3 py-1 text-[11px] font-bold text-foreground">
              <span className="size-1.5 rounded-full bg-primary" />
              <span className="hidden sm:inline">{workspace.isPreview ? 'Sample workspace · ' : 'Workspace · '}</span>{workspace.name}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-muted-ink transition hover:border-primary/40 hover:text-foreground"
            >
              <MagnifyingGlassIcon weight="duotone" className="size-4 text-primary" />
              <span className="hidden sm:inline">Quick Switch</span>
              <kbd className="hidden rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] md:inline">Ctrl+K</kbd>
            </button>
            <Link
              href={workspace.isPreview ? '/sign-in' : '/account'}
              className="hidden min-h-[44px] items-center rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 sm:flex"
            >
              {workspace.isPreview ? 'Sign in' : 'Your spaces'}
            </Link>
            {!workspace.isPreview && (
              <form action={signOutAction} className="hidden sm:block">
                <button
                  type="submit"
                  aria-label="Sign out"
                  title="Sign out"
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground transition hover:bg-surface-muted"
                >
                  <SignOutIcon weight="duotone" className="size-4 text-accent-warm" />
                  <span className="hidden md:inline">Sign out</span>
                </button>
              </form>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">{children}</main>
      </div>

      {commandOpen && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 grid place-items-start bg-black/35 px-4 pt-16 backdrop-blur-[2px] sm:pt-24"
          onClick={() => setCommandOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick switch"
            className="w-full max-w-lg rounded-2xl border border-border bg-surface p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command label="Mentrily Command Palette" className="w-full">
              <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
                <MagnifyingGlassIcon weight="duotone" className="size-4 text-primary" />
                <Command.Input
                  autoFocus
                  placeholder="Jump to workspace, AI builder, Cyber lab, or Admin..."
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
              <Command.List className="max-h-72 overflow-y-auto p-1.5 text-sm">
                <Command.Empty className="p-4 text-center text-xs text-muted-ink">No matching route.</Command.Empty>
                {availableWorkspaces.map((ws) => (
                  <Command.Item
                    key={ws.slug}
                    onSelect={() => {
                      setCommandOpen(false);
                      router.push(`/w/${ws.slug}`);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                  >
                    <span className="font-semibold">Switch workspace: {ws.name}</span>
                    <span className="text-muted-ink">{ws.workspaceType}</span>
                  </Command.Item>
                ))}
                {canAccessWorkspaceArea(workspace, 'builder') && (
                  <Command.Item
                    onSelect={() => {
                      setCommandOpen(false);
                      router.push(`/w/${workspace.slug}/builder`);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                  >
                    <span className="font-semibold">Open AI Course Builder (TipTap + React Flow)</span>
                    <span className="font-bold text-primary">Studio</span>
                  </Command.Item>
                )}
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/labs`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open Cyber, AI GPU &amp; WASM Lab Launcher</span>
                  <span className="font-bold text-primary">Labs</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/live`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open LiveKit HR Interviews &amp; 10k Webinars</span>
                  <span className="font-bold text-accent-warm">Live</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/exam`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open Proctoring & OnlineCompiler Playground</span>
                  <span className="font-bold text-accent-warm">Exam</span>
                </Command.Item>
              </Command.List>
            </Command>
          </div>
        </div>
      )}
    </div>
  );
}
