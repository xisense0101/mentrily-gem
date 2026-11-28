'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/ssr/CaretUp';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CreditCardIcon } from '@phosphor-icons/react/dist/ssr/CreditCard';
import { ReceiptIcon } from '@phosphor-icons/react/dist/ssr/Receipt';
import { ShoppingCartIcon } from '@phosphor-icons/react/dist/ssr/ShoppingCart';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { enrollMarketplaceCourseAction } from '@/app/marketplace/actions';
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { toast } from 'sonner';

const CART_STORAGE_KEY = 'mentrily_marketplace_cart_v1';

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

interface BuyerOrderItem {
  id: string;
  courseId: string;
  courseTitle: string | null;
  sellerOrganizationId: string;
  unitAmountCents: number;
  platformFeeCents: number;
  vendorNetCents: number;
}

interface BuyerOrderSummary {
  id: string;
  status: string;
  currency: string;
  totalCents: number;
  platformFeeCents: number;
  transferGroup: string;
  stripeSessionId: string | null;
  createdAt: string;
  paidAt: string | null;
  items: BuyerOrderItem[];
}

function formatMoney(cents: number, currency = 'usd'): string {
  const amount = (cents / 100).toFixed(2);
  return currency.toLowerCase() === 'usd' ? `$${amount}` : `${amount} ${currency.toUpperCase()}`;
}

export function MarketplaceSplitWorkbench({ listings }: { listings: MarketplaceCourseItem[] }) {
  const router = useRouter();
  const [cartIds, setCartIds] = useState<string[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [quote, setQuote] = useState<TransferQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [enrollingId, setEnrollingId] = useState<string | null>(null);

  const [ordersOpen, setOrdersOpen] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [orders, setOrders] = useState<BuyerOrderSummary[]>([]);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ordersRequiresSignIn, setOrdersRequiresSignIn] = useState(false);

  const validPaidIds = useMemo(
    () => new Set(listings.filter((item) => item.priceCents > 0).map((item) => item.courseId)),
    [listings],
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setCartIds(
            parsed.filter((id): id is string => typeof id === 'string' && validPaidIds.has(id)),
          );
          setCartHydrated(true);
          return;
        }
      }
      const defaultSelected = listings
        .filter((item) => item.priceCents > 0 && Boolean(item.href))
        .slice(0, 2)
        .map((item) => item.courseId);
      setCartIds(
        defaultSelected.length > 0
          ? defaultSelected
          : listings.filter((item) => item.priceCents > 0).slice(0, 2).map((item) => item.courseId),
      );
    } catch {
      setCartIds([]);
    } finally {
      setCartHydrated(true);
    }
  }, [listings, validPaidIds]);

  useEffect(() => {
    if (!cartHydrated) return;
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartIds, cartHydrated]);

  const toggleCartItem = (courseId: string) => {
    setCartIds((prev) => (prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]));
  };

  const selectedPaid = useMemo(
    () => listings.filter((item) => cartIds.includes(item.courseId) && item.priceCents > 0),
    [listings, cartIds],
  );

  const selectedCheckoutItems = useMemo(
    () => selectedPaid.filter((item) => Boolean(item.href)),
    [selectedPaid],
  );

  const selectedTotalCents = useMemo(
    () => selectedPaid.reduce((sum, item) => sum + item.priceCents, 0),
    [selectedPaid],
  );

  const calculateSplitQuote = async () => {
    if (selectedPaid.length === 0) {
      toast.info('Select at least one paid course to compute Stripe Connect splits.');
      return;
    }

    setQuoting(true);
    try {
      const res = await authorizedApiFetch('/v1/commerce/marketplace/quote-split', {
        method: 'POST',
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

  const handleCheckoutNow = async () => {
    if (selectedPaid.length === 0) {
      toast.info('Add at least one paid course to your cart first.');
      return;
    }
    if (selectedCheckoutItems.length === 0) {
      toast.info('Sample showcase cards cannot be purchased. Publish a live marketplace course to check out.');
      return;
    }

    setCheckingOut(true);
    try {
      const origin = window.location.origin;
      const res = await authorizedApiFetch('/v1/commerce/marketplace/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseIds: selectedCheckoutItems.map((item) => item.courseId),
          confirmSandbox: true,
          successUrl: `${origin}/marketplace?checkout=success`,
          cancelUrl: `${origin}/marketplace?checkout=cancelled`,
        }),
      });
      if (res.status === 401) {
        toast.info('Please sign in to complete your marketplace purchase.');
        router.push('/sign-in?next=/marketplace');
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string | null;
        status?: string;
        enrolledCourseIds?: string[];
        message?: string;
      };
      if (!res.ok) {
        toast.error(json.message ?? `Checkout failed (HTTP ${res.status}).`);
        return;
      }

      if (json.checkoutUrl) {
        window.location.assign(json.checkoutUrl);
        return;
      }

      const purchasedSet = new Set(json.enrolledCourseIds ?? selectedCheckoutItems.map((i) => i.courseId));
      setCartIds((prev) => prev.filter((id) => !purchasedSet.has(id)));
      toast.success('Purchase confirmed! Your courses are now unlocked.');
      if (ordersOpen) {
        void loadBuyerOrders();
      } else {
        setOrdersLoaded(false);
      }
      router.refresh();
    } catch {
      toast.error('Start apps/api on :4000 to process marketplace checkout.');
    } finally {
      setCheckingOut(false);
    }
  };

  const loadBuyerOrders = async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    setOrdersRequiresSignIn(false);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (!data.session?.access_token) {
          setOrdersRequiresSignIn(true);
          setOrders([]);
          setOrdersLoaded(true);
          return;
        }
      }

      const res = await authorizedApiFetch('/v1/commerce/orders');
      if (res.status === 401) {
        setOrdersRequiresSignIn(true);
        setOrders([]);
        setOrdersLoaded(true);
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        orders?: BuyerOrderSummary[];
        message?: string;
      };
      if (!res.ok) {
        setOrdersError(json.message ?? `Failed to load orders (HTTP ${res.status}).`);
        return;
      }
      setOrders(Array.isArray(json.orders) ? json.orders : []);
      setOrdersLoaded(true);
    } catch {
      setOrdersError('Start apps/api on :4000 to load your order history and receipts.');
    } finally {
      setOrdersLoading(false);
    }
  };

  const toggleOrdersPanel = () => {
    const nextOpen = !ordersOpen;
    setOrdersOpen(nextOpen);
    if (nextOpen && !ordersLoaded && !ordersLoading) {
      void loadBuyerOrders();
    }
  };

  const handleEnrollFree = async (course: MarketplaceCourseItem) => {
    if (!course.href) {
      toast.info('Sample showcase cards are read-only previews.');
      return;
    }
    setEnrollingId(course.courseId);
    const res = await enrollMarketplaceCourseAction(course.courseId);
    setEnrollingId(null);

    if (!res.ok) {
      if (res.errorCode === 'unauthorized') {
        toast.info('Sign in to enroll in this free course.');
        router.push('/sign-in?next=/marketplace');
        return;
      }
      toast.error(res.error ?? 'Could not enroll in course.');
      return;
    }

    toast.success(res.success ?? 'Enrolled in course!');
    router.push(course.href);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-5 md:grid-cols-3">
        {listings.map((course) => {
          const inCart = cartIds.includes(course.courseId);
          const isSampleOnly = !course.href;
          return (
            <article key={course.slug} className={`mentori-pastel-card flex flex-col p-6 ${course.tint}`}>
              <div className="flex items-start justify-between gap-2">
                {course.thumbnailUrl ? (
                  <img
                    src={course.thumbnailUrl}
                    alt={course.title}
                    className="h-24 w-36 rounded-xl border border-border object-cover shadow-xs"
                  />
                ) : (
                  <EditorialIllustration name={course.illustration} accent={course.accent} className="h-24 w-auto" />
                )}
                <div className="flex flex-col items-end gap-1.5">
                  <span className="rounded-full bg-surface/85 px-3 py-1 font-display text-xs font-bold text-foreground">
                    {course.priceLabel}
                  </span>
                  {isSampleOnly && (
                    <span className="rounded-full bg-surface/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                      Sample Track
                    </span>
                  )}
                </div>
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
                {course.href ? (
                  <Link
                    href={course.href}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 text-xs font-bold text-surface transition hover:opacity-90"
                  >
                    Inspect Syllabus <ArrowRightIcon weight="bold" className="size-3.5" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="inline-flex min-h-[40px] flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-foreground/25 px-3 text-xs font-bold text-foreground/65"
                  >
                    Sample Preview Only
                  </button>
                )}

                {course.priceCents > 0 ? (
                  <button
                    type="button"
                    onClick={() => toggleCartItem(course.courseId)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition ${
                      inCart ? 'bg-primary text-primary-foreground shadow-xs' : 'bg-white/85 text-foreground hover:bg-white'
                    }`}
                  >
                    <ShoppingCartIcon weight="duotone" className="size-3.5" />
                    {inCart ? 'In Cart' : 'Add to Cart'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSampleOnly || enrollingId === course.courseId}
                    onClick={() => void handleEnrollFree(course)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircleIcon weight="duotone" className="size-3.5" />
                    {enrollingId === course.courseId ? 'Enrolling...' : 'Enroll Free'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Live Multi-Vendor Stripe Connect Split Checkout Cart */}
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              <AppIcon icon="logos:stripe" className="h-3.5 w-7" /> Multi-Vendor Split Checkout Cart (15% Platform Fee)
            </span>
            <h2 className="mt-1 flex items-center gap-2 font-display text-2xl font-bold">
              <CreditCardIcon weight="duotone" className="size-6 text-primary" />
              <span>Checkout &amp; Compute Connect Transfers</span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground">
              <ShoppingCartIcon weight="duotone" className="size-4 text-primary" />
              <span>
                {selectedPaid.length} in cart · ${(selectedTotalCents / 100).toFixed(2)}
              </span>
            </span>
            <button
              type="button"
              disabled={quoting}
              onClick={calculateSplitQuote}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground transition hover:bg-surface-muted disabled:opacity-50"
            >
              {quoting ? 'Calculating...' : `Quote Card Split (${selectedPaid.length})`}
            </button>
            <button
              type="button"
              disabled={checkingOut || selectedPaid.length === 0}
              onClick={() => void handleCheckoutNow()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
            >
              <CreditCardIcon weight="duotone" className="size-4" />
              {checkingOut ? 'Starting Checkout...' : 'Checkout Now'}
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

      {/* Collapsible Buyer Order History & Receipts */}
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-expanded={ordersOpen}
            onClick={toggleOrdersPanel}
            className="flex items-center gap-2.5 text-left"
          >
            <ReceiptIcon weight="duotone" className="size-5 text-primary" />
            <div>
              <h2 className="font-display text-xl font-bold">My Orders &amp; Receipts</h2>
              <p className="text-xs text-muted-ink">
                View completed course purchases, payment statuses, and line-item receipts.
              </p>
            </div>
            {ordersOpen ? (
              <CaretUpIcon weight="bold" className="ml-1 size-4 text-muted-ink" />
            ) : (
              <CaretDownIcon weight="bold" className="ml-1 size-4 text-muted-ink" />
            )}
          </button>

          <div className="flex items-center gap-2">
            {ordersOpen && (
              <button
                type="button"
                disabled={ordersLoading}
                onClick={() => void loadBuyerOrders()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground transition hover:bg-surface-muted disabled:opacity-50"
              >
                <ArrowClockwiseIcon className="size-3.5" />
                {ordersLoading ? 'Refreshing...' : 'Refresh'}
              </button>
            )}
            <button
              type="button"
              onClick={toggleOrdersPanel}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground transition hover:bg-surface-muted"
            >
              {ordersOpen ? 'Hide Receipts' : 'View Orders'}
            </button>
          </div>
        </div>

        {ordersOpen && (
          <div className="mt-4 border-t border-border pt-4">
            {ordersLoading ? (
              <div className="rounded-xl bg-surface-muted p-4 text-xs text-muted-ink">
                Loading your marketplace orders...
              </div>
            ) : ordersRequiresSignIn ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-muted p-4 text-xs">
                <span className="text-muted-ink">
                  Sign in to view your marketplace receipts and unlocked course orders.
                </span>
                <Link
                  href="/sign-in?next=/marketplace"
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-primary px-3.5 font-bold text-primary-foreground"
                >
                  Sign In <ArrowRightIcon weight="bold" className="size-3.5" />
                </Link>
              </div>
            ) : ordersError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
                {ordersError}
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-xl bg-surface-muted p-4 text-xs text-muted-ink">
                No marketplace orders recorded yet. Complete a checkout above to generate a receipt.
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-xl border border-border bg-surface p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-foreground">
                          Order #{order.id.slice(0, 8)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            order.status === 'paid'
                              ? 'bg-emerald-500/15 text-emerald-700'
                              : order.status === 'failed'
                                ? 'bg-rose-500/15 text-rose-700'
                                : 'bg-amber-500/15 text-amber-800'
                          }`}
                        >
                          {order.status}
                        </span>
                        <span className="font-mono text-[10px] text-muted-ink">
                          Group: {order.transferGroup}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-muted-ink">
                          {(order.paidAt ?? order.createdAt).slice(0, 19).replace('T', ' ')}
                        </span>
                        <span className="font-display text-sm font-bold text-foreground">
                          {formatMoney(order.totalCents, order.currency)}
                        </span>
                      </div>
                    </div>

                    {order.items.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-border/70 pt-2.5">
                        {order.items.map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {item.courseTitle ?? item.courseId}
                            </span>
                            <span className="font-mono text-[11px] text-muted-ink">
                              {formatMoney(item.unitAmountCents, order.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
