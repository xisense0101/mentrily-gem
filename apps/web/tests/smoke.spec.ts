import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

function readEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const entries: Record<string, string> = {};
  for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    entries[line.slice(0, eqIdx).trim()] = line.slice(eqIdx + 1).trim();
  }
  return entries;
}

const ROOT_ENV = readEnvFile(resolve(process.cwd(), '../../.env'));
const WEB_ENV = readEnvFile(resolve(process.cwd(), '.env.local'));
const SUPABASE_URL = process.env.SUPABASE_URL ?? WEB_ENV.NEXT_PUBLIC_SUPABASE_URL ?? ROOT_ENV.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ROOT_ENV.SUPABASE_SERVICE_ROLE_KEY;

const PUBLIC_ROUTES = ['/', '/marketplace', '/sign-in', '/lab/web'] as const;
const WORKSPACE_ROUTES = ['builder', 'labs', 'exam', 'live', 'admin'] as const;

async function assertCleanLayout(page: import('@playwright/test').Page, route: string, errors: string[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
  expect(response?.status(), `Route ${route} failed`).toBeLessThan(400);
  await page.waitForTimeout(300);

  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(desktopOverflow, `Desktop overflow on ${route}`).toBeLessThanOrEqual(4);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(mobileOverflow, `Mobile overflow on ${route}`).toBeLessThanOrEqual(4);
  expect(errors, `Errors on ${route}: ${errors.join('; ')}`).toEqual([]);
}

test('public routes, marketplace card/cart icons, and mobile layout stay error-free', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  for (const route of PUBLIC_ROUTES) {
    await assertCleanLayout(page, route, errors);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/marketplace', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Multi-Vendor Cart Ready')).toBeVisible();
  await expect(page.getByText('Card & Instant Payout Splits')).toBeVisible();
  await expect(page.getByRole('button', { name: /Quote Card Split/ })).toBeVisible();
  const inCartButtons = page.getByRole('button', { name: /In Cart|Add to Cart/ });
  expect(await inCartButtons.count()).toBeGreaterThanOrEqual(2);

  await page.getByRole('button', { name: /Quote Card Split/ }).click();
  await expect(page.getByText('Gross Buyer Charge')).toBeVisible({ timeout: 10_000 });
});

test('authenticated Supabase user signs in, creates a workspace, authors a course, and cleans up', async ({ page }) => {
  test.skip(!SUPABASE_URL || !SERVICE_KEY, 'Requires Supabase URL + service role key in env');

  const email = `e2e-${Date.now()}-${randomUUID().slice(0, 6)}@mentrily.test`;
  const password = `Mentrily!${randomUUID()}`;
  const adminHeaders = {
    apikey: SERVICE_KEY!,
    Authorization: `Bearer ${SERVICE_KEY!}`,
    'Content-Type': 'application/json',
  };

  const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  expect(createRes.ok, 'Failed to create disposable test user').toBe(true);
  const createdUser = (await createRes.json()) as { id: string };
  const userId = createdUser.id;
  const slug = `e2e-space-${randomUUID().slice(0, 6)}`;

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  try {
    await page.goto('/sign-in?next=%2Faccount', { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel(/Password/).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'No workspaces yet' })).toBeVisible();

    await page.getByLabel('Workspace name').fill('E2E Cloud Academy');
    await page.getByLabel(/Custom URL slug/).fill(slug);
    await page.getByRole('button', { name: 'Create workspace' }).click();

    await expect(page).toHaveURL(new RegExp(`/w/${slug}$`), { timeout: 20_000 });
    await expect(page.getByText(/Welcome back,/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'E2E Cloud Academy' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Weekly' })).toBeVisible();
    await page.getByRole('tab', { name: 'Monthly' }).click();

    await assertCleanLayout(page, `/w/${slug}/builder`, errors);
    await page.getByLabel('Course title').fill('Zero Trust Packet Lab');
    await page.getByRole('button', { name: 'Create course draft' }).click();
    await expect(page.getByText(/Draft created\./)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Zero Trust Packet Lab')).toBeVisible({ timeout: 15_000 });

    // Open Course Overview, add module + lesson, jump into DnD Lesson Studio, add blocks, Preview & Publish
    await page.getByRole('link', { name: /Open Studio/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/courses/`), { timeout: 15_000 });

    await page.getByRole('button', { name: /Add Module/ }).first().click();
    await page.getByPlaceholder(/Module title/i).fill('Module 1: Packet Inspection');
    await page.getByRole('button', { name: 'Add Module' }).last().click();
    await expect(page.getByText('Module 1: Packet Inspection')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Add Lesson/ }).first().click();
    await page.getByPlaceholder(/Lesson title/i).fill('Lab 1.1: tcpdump Triage');
    await page.getByRole('button', { name: 'Add Lesson' }).last().click();
    await expect(page.getByText('Lab 1.1: tcpdump Triage')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: /Edit Lesson/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/courses/.+/lessons/`), { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Add Content' })).toBeVisible();

    await page.getByRole('button', { name: /^Text\b/ }).first().click();
    await page.getByRole('button', { name: /^Code\b/ }).first().click();
    await page.getByRole('button', { name: /^Quiz\b/ }).first().click();
    await expect(page.getByText('Saved')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByText('Submit')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=correctIndex')).toHaveCount(0);

    await page.getByRole('button', { name: 'Publish' }).click();
    await page.waitForTimeout(600);
    await page.getByRole('link', { name: 'Done' }).or(page.getByRole('button', { name: 'Done' })).first().click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/courses/[^/]+$`), { timeout: 15_000 });

    await page.getByLabel('Course visibility').selectOption('marketplace');
    await page.getByRole('button', { name: 'Save Distribution' }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Publish Course' }).click();
    await expect(page.getByText(/published/i).first()).toBeVisible({ timeout: 10_000 });

    // Verify published course surfaces dynamically in Marketplace and Learner View renders cleanly
    await page.goto('/marketplace', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Zero Trust Packet Lab' })).toBeVisible({ timeout: 15_000 });

    // Also verify seeded /demo/course-player renders slide-over outline, Question/Attempts tabs, and Test Cases drawer
    await assertCleanLayout(page, '/demo/course-player', errors);
    await page.getByRole('tab', { name: /Attempts/i }).click();
    await expect(page.getByText(/Attempts ·/)).toBeVisible();
    await page.getByRole('tab', { name: /Question/i }).click();
    await expect(page.getByRole('button', { name: 'Next' })).toBeVisible();

    for (const segment of WORKSPACE_ROUTES) {
      await assertCleanLayout(page, `/w/${slug}/${segment}`, errors);
    }

    // Verify hybrid Proctoring Room (Postgres session + Supabase Realtime / Go WS signal ingestion)
    await page.goto(`/w/${slug}/exam`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Start Live DB Session/ }).click();
    await expect(page.getByText(/Live Postgres proctoring session initialized/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Connect Live Proctor' }).click();
    await expect(page.getByText(/Transport: (supabase_realtime|go_ws_backup)/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Send Signal Event' }).click();
    await expect(page.getByText(/DB Warnings: 1/)).toBeVisible({ timeout: 15_000 });

    await assertCleanLayout(page, '/account', errors);
    await expect(page.getByRole('button', { name: 'Sign out' }).first()).toBeVisible();
  } finally {
    await fetch(`${SUPABASE_URL}/rest/v1/organizations?slug=eq.${slug}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
  }
});
