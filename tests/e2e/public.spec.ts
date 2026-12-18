import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test.describe('public site', () => {
  test('home page shows the studio and a way to book', async ({ page, context }) => {
    await mockSupabase(context);
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.getByRole('link', { name: /book your date/i }).first()).toBeVisible();
    await expect(page.locator('footer')).toContainText('Kolkata');
    expect(errors).toEqual([]);
  });

  test('looks page lists the visible look categories', async ({ page, context }) => {
    await mockSupabase(context);
    const errors = watchErrors(page);
    await page.goto('/looks');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Reception look').first()).toBeVisible();
    await expect(page.getByText('Saree draping').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('prices stay hidden while the price switch is off', async ({ page, context }) => {
    await mockSupabase(context);
    await page.goto('/packages');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('₹');
  });

  test('the shop is hidden while its switch is off', async ({ page, context }) => {
    await mockSupabase(context);
    await page.goto('/');
    await expect(page.getByRole('link', { name: /^shop$/i })).toHaveCount(0);
  });

  test('enquiry form checks the fields, then sends and shows the reference', async ({ page, context }) => {
    const calls = await mockSupabase(context);
    const errors = watchErrors(page);
    await page.goto('/book');
    const send = page.getByRole('button', { name: /send enquiry/i });
    await send.click();
    expect(calls.filter((c) => c.fn === 'submit_enquiry')).toHaveLength(0);

    await page.fill('#ef-name', 'Test Person');
    await page.fill('#ef-phone', '9830012345');
    await page.fill('input[aria-label="Event date 1"]', new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
    await page.check('#ef-consent');
    if (await page.locator('#ef-adult').count()) await page.check('#ef-adult');
    await send.click();

    await expect(page).toHaveURL(/\/book\/sent/);
    await expect(page.getByText('MMA-2612-E2ETS').first()).toBeVisible();
    const sent = calls.find((c) => c.fn === 'submit_enquiry')?.body as { p: Record<string, unknown> };
    expect(sent.p).toMatchObject({ name: 'Test Person', phone: '9830012345', consent: true });
    expect(errors).toEqual([]);
  });
});
