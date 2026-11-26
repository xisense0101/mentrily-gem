import { expect, test } from '@playwright/test';

test('sign-in page renders auth tabs and validates protected workspace redirect', async ({ page }) => {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible();

  const unconfiguredNotice = page.getByText('Sign-in is not configured for this local preview.');
  if (await unconfiguredNotice.isVisible()) {
    await expect(page.getByLabel('Email address')).toBeDisabled();
    await expect(page.getByLabel('Password')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    return;
  }

  await expect(page.getByLabel('Email address')).toBeEnabled();
  await expect(page.getByLabel(/Password/)).toBeEnabled();
  await expect(page.getByRole('tab', { name: 'Existing account' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();

  await page.getByRole('tab', { name: 'Create account' }).click();
  await expect(page.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();
  await expect(page.getByText('(min. 8 characters)')).toBeVisible();

  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount/);
});
