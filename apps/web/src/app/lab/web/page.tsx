import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { CpuIcon } from '@phosphor-icons/react/dist/ssr/Cpu';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { WebSandboxWorkbench } from '@/components/labs/WebSandboxWorkbench';

export default function IsolatedWebSandboxPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-6 px-6 py-10">
      <section className="glass-card grid gap-6 p-7 md:grid-cols-[1.25fr_0.75fr] md:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
            <CpuIcon weight="duotone" className="size-4" /> Isolated Browser WASM Route (/lab/web)
          </span>
          <h1 className="mt-3 font-display text-3xl font-bold">WebContainers Cross-Origin Sandbox</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-ink">
            Dedicated route isolated with{' '}
            <code className="font-mono text-xs">Cross-Origin-Opener-Policy: same-origin</code> and{' '}
            <code className="font-mono text-xs">Cross-Origin-Embedder-Policy: require-corp</code> so browser DOM and
            Node.js sandboxes run without breaking external embeds elsewhere.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <AppIcon icon="skill-icons:nodejs-light" className="size-7" />
            <AppIcon icon="skill-icons:react-light" className="size-7" />
            <AppIcon icon="skill-icons:nextjs-light" className="size-7" />
            <Link
              href="/account"
              className="ml-auto inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
            >
              Open Your Workspaces
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </Link>
          </div>
        </div>
        <div className="flex flex-col items-center justify-center gap-2 p-3 text-center">
          <EditorialIllustration name="pair-programming" accent="primary" className="h-36 w-auto" />
          <div className="font-mono text-[11px] font-bold text-primary">COOP + COEP Active</div>
        </div>
      </section>

      <WebSandboxWorkbench />
    </main>
  );
}
