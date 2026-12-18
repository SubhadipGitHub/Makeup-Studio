import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test.describe('studio admin', () => {
  test.beforeEach(async ({ context }) => { await mockSupabase(context, { signedIn: true }); });

  test('signed-out visitors get the sign-in form', async ({ browser }) => {
    const ctx = await browser.newContext();
    await mockSupabase(ctx);
    const page = await ctx.newPage();
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
    await ctx.close();
  });

  test('dashboard shows today\'s work', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/admin');
    await expect(page.getByText('Your tasks due')).toBeVisible();
    await expect(page.getByText('Payments overdue')).toBeVisible();
    await expect(page.getByText('Trial session for reception look').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('booking page shows the journey, tasks, payments and supplies', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/admin/bookings/b1');
    await expect(page.getByRole('heading', { name: 'MMA-2612-TEST1' })).toBeVisible();
    for (const panel of ['Journey', 'Tasks', 'Payments', 'Supplies & costs']) {
      await expect(page.getByRole('heading', { name: new RegExp(`^${panel}`) }).first()).toBeVisible();
    }
    await expect(page.getByText('Second instalment')).toBeVisible();
    await expect(page.getByText('HD foundation').first()).toBeVisible();
    await page.getByRole('button', { name: 'Mark paid' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('closing a booking lists what is still open', async ({ page }) => {
    await page.goto('/admin/bookings/b2');
    await page.getByRole('button', { name: 'Close booking' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('has not been received');
    await expect(dialog.getByRole('button', { name: 'Close anyway' })).toBeVisible();
  });

  for (const [path, heading] of [['/admin/tasks', 'Tasks'], ['/admin/payments', 'Payments'], ['/admin/procurement', 'Shopping list']] as const) {
    test(`${heading} page loads`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
