'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { CreditCardIcon } from '@phosphor-icons/react/dist/ssr/CreditCard';
import { ShoppingCartIcon } from '@phosphor-icons/react/dist/ssr/ShoppingCart';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { toast } from 'sonner';

export interface MarketplaceCourseItem {
  courseId: string;
  slug: string;
  title: string;
  category: string;
  priceCents: number;
  priceLabel: string;
  creator: string;
  vendorConnectAccountId: string;
  href?: string;
  thumbnailUrl?: string;
  illustration: EditorialIllustrationName;
  accent: 'primary' | 'warm' | 'ink';
  stack: string[];
  tint: string;
}

interface TransferQuote {
  transferGroup: string;
  totalChargeCents: number;
  totalPlatformFeeCents: number;
  transfers: Array<{
    vendorAccountId: string;
    grossCents: number;
    platformFeeCents: number;
    netTransferCents: number;
  }>;
}

export function MarketplaceSplitWorkbench({ listings }: { listings: MarketplaceCourseItem[] }) {
  const [cartIds, setCartIds] = useState<string[]>([listings[0]!.courseId, listings[1]!.courseId]);
  const [quote, setQuote] = useState<TransferQuote | null>(null);
  const [quoting, setQuoting] = useState(false);

  const toggleCartItem = (courseId: string) => {
    setCartIds((prev) => (prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]));
  };

  const calculateSplitQuote = async () => {
    const selectedPaid = listings.filter((item) => cartIds.includes(item.courseId) && item.priceCents > 0);
    if (selectedPaid.length === 0) {
      toast.info('Select at least one paid course to compute Stripe Connect splits.');
      return;
    }

    setQuoting(true);
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    try {
      const res = await fetch(`${apiBase}/v1/commerce/marketplace/quote-split`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transferGroup: `order_${Date.now()}`,
          platformFeeBps: 1500,
          items: selectedPaid.map((item) => ({
            courseId: item.courseId,
            vendorConnectAccountId: item.vendorConnectAccountId,
            unitAmountCents: item.priceCents,
            quantity: 1,
          })),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as TransferQuote;
      setQuote(json);
      toast.success('Computed exact multi-vendor Stripe Connect transfers.');
    } catch {
      toast.error('Start apps/api on :4000 to compute Stripe Connect split quotes.');
    } finally {
      setQuoting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-5 md:grid-cols-3">
        {listings.map((course) => {
          const inCart = cartIds.includes(course.courseId);
          return (
            <article key={course.slug} className={`mentori-pastel-card flex flex-col p-6 ${course.tint}`}>
              <div className="flex items-start justify-between gap-2">
                <EditorialIllustration name={course.illustration} accent={course.accent} className="h-24 w-auto" />
                <span className="rounded-full bg-surface/80 px-3 py-1 font-display text-xs font-bold text-foreground">
                  {course.priceLabel}
                </span>
              </div>

              <h2 className="mt-5 font-display text-xl font-bold leading-snug">{course.title}</h2>
              <p className="mt-1.5 text-xs text-muted-ink">{course.category}</p>
              <p className="mt-1 text-xs font-semibold text-foreground/80">By {course.creator}</p>

              <div className="mt-4 flex items-center gap-2">
                {course.stack.map((badge) => (
                  <AppIcon key={badge} icon={badge} className="size-6" />
                ))}
              </div>

              <div className="mt-auto flex gap-2 pt-5">
                <Link
                  href={course.href ?? '/w/creator-studio/builder'}
                  className="inline-flex flex-1 min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 text-xs font-bold text-surface transition hover:opacity-90"
                >
                  Inspect Syllabus <ArrowRightIcon weight="bold" className="size-3.5" />
                </Link>
                {course.priceCents > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleCartItem(course.courseId)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition ${
                      inCart ? 'bg-primary text-primary-foreground shadow-xs' : 'bg-white/85 text-foreground hover:bg-white'
                    }`}
                  >
                    <ShoppingCartIcon weight="duotone" className="size-3.5" />
                    {inCart ? 'In Cart' : 'Add to Cart'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Live Multi-Vendor Stripe Connect Split Checkout Estimator */}
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              <AppIcon icon="logos:stripe" className="h-3.5 w-7" /> Multi-Vendor Split Checkout Cart (15% Platform Fee)
            </span>
            <h2 className="mt-1 flex items-center gap-2 font-display text-2xl font-bold">
              <CreditCardIcon weight="duotone" className="size-6 text-primary" />
              <span>Compute Live Connect Transfers</span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground">
              <ShoppingCartIcon weight="duotone" className="size-4 text-primary" />
              <span>{cartIds.length} in cart</span>
            </span>
            <button
              type="button"
              disabled={quoting}
              onClick={calculateSplitQuote}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs"
            >
              <CreditCardIcon weight="duotone" className="size-4" />
              {quoting ? 'Calculating...' : `Quote Card Split (${cartIds.length} selected)`}
            </button>
          </div>
        </div>

        {quote && (
          <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
            <div className="rounded-xl bg-surface-muted p-3.5 text-xs">
              <div className="text-muted-ink">Gross Buyer Charge</div>
              <div className="mt-1 font-display text-xl font-bold">${(quote.totalChargeCents / 100).toFixed(2)}</div>
              <div className="font-mono text-[10px] text-muted-ink">Group: {quote.transferGroup}</div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3.5 text-xs">
              <div className="text-muted-ink">Platform Commission (15%)</div>
              <div className="mt-1 font-display text-xl font-bold text-primary">
                ${(quote.totalPlatformFeeCents / 100).toFixed(2)}
              </div>
            </div>
            <div className="space-y-1.5 rounded-xl bg-surface-muted p-3.5 text-xs">
              <div className="font-bold text-muted-ink">Creator Payout Transfers</div>
              {quote.transfers.map((tr) => (
                <div key={tr.vendorAccountId} className="flex items-center justify-between font-mono text-[11px]">
                  <span>{tr.vendorAccountId}</span>
                  <span className="font-bold text-emerald-700">${(tr.netTransferCents / 100).toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
