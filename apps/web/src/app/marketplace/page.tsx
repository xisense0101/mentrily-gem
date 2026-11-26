import { CreditCardIcon } from '@phosphor-icons/react/dist/ssr/CreditCard';
import { ShoppingCartIcon } from '@phosphor-icons/react/dist/ssr/ShoppingCart';
import { AppShell } from '@/components/shell/AppShell';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import {
  MarketplaceSplitWorkbench,
  type MarketplaceCourseItem,
} from '@/components/marketplace/MarketplaceSplitWorkbench';
import { loadLiveMarketplaceListings } from '@/lib/courses/marketplace.server';
import { DEFAULT_WORKSPACES } from '@/lib/workspace-context';

const SAMPLE_LISTINGS: MarketplaceCourseItem[] = [
  {
    courseId: 'aaaaaaaa-1111-4000-8000-000000000001',
    slug: 'zero-trust-cyber-defense',
    title: 'Zero-Trust Cloud & Packet Defense',
    category: 'Cybersecurity · E2B Firecracker Labs',
    priceCents: 14900,
    priceLabel: '$149',
    creator: 'University Alpha Security Lab',
    vendorConnectAccountId: 'acct_uni_alpha_1',
    illustration: 'server-cluster',
    accent: 'warm',
    stack: ['skill-icons:linux-light', 'skill-icons:docker'],
    tint: 'bg-accent-peach/80',
  },
  {
    courseId: 'aaaaaaaa-1111-4000-8000-000000000002',
    slug: 'applied-llm-finetuning',
    title: 'Production Fine-Tuning & Evals with Modal GPUs',
    category: 'AI / ML · Modal GPU + JupyterLite',
    priceCents: 19900,
    priceLabel: '$199',
    creator: 'Mentrily Research Collective',
    vendorConnectAccountId: 'acct_mentrily_ai_2',
    illustration: 'educator',
    accent: 'primary',
    stack: ['skill-icons:pytorch-light', 'skill-icons:python-light'],
    tint: 'bg-accent-lavender/80',
  },
  {
    courseId: 'aaaaaaaa-1111-4000-8000-000000000003',
    slug: 'algorithms-system-design',
    title: 'Polyglot Coding Interviews with Live Test Suites',
    category: 'Software · OnlineCompiler + LiveKit',
    priceCents: 0,
    priceLabel: 'Free Cohort Preview',
    creator: 'Acme Engineering Team',
    vendorConnectAccountId: 'acct_acme_3',
    illustration: 'code-review',
    accent: 'ink',
    stack: ['skill-icons:golang', 'skill-icons:postgresql-light'],
    tint: 'bg-accent-sage/85',
  },
];

export const dynamic = 'force-dynamic';

export default async function MarketplacePage() {
  const listings = await loadLiveMarketplaceListings(SAMPLE_LISTINGS);

  return (
    <AppShell workspace={DEFAULT_WORKSPACES[0]!}>
      <div className="space-y-6">
        <section className="glass-card grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              <CreditCardIcon weight="duotone" className="size-3.5" />
              <AppIcon icon="logos:stripe" className="h-3.5 w-8" />
              Course Marketplace · Multi-Vendor Card Splits + Tax
            </span>
            <h1 className="mt-3 font-display text-4xl font-bold tracking-[-0.03em]">
              Explore Courses &amp; Interactive Ranges
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-ink">
              Publish interactive Cyber, AI, and engineering tracks across multi-tenant campuses with exact integer-cent
              Stripe Connect card checkout splits and automatic tax compliance.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-foreground/80">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-surface-muted px-3 py-1.5">
                <ShoppingCartIcon weight="duotone" className="size-4 text-primary" /> Multi-Vendor Cart Ready
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-surface-muted px-3 py-1.5">
                <CreditCardIcon weight="duotone" className="size-4 text-accent-warm" /> Card &amp; Instant Payout Splits
              </span>
            </div>
          </div>
          <EditorialIllustration name="bookshelves" accent="warm" className="h-40 w-auto shrink-0" />
        </section>

        <MarketplaceSplitWorkbench listings={listings} />
      </div>
    </AppShell>
  );
}
