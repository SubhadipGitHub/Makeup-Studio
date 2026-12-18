import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test.describe('online payments', () => {
  test('no payment link buttons while online payments are off', async ({ context, page }) => {
    await mockSupabase(context, { signedIn: true });
    await page.goto('/admin/payments');
    await expect(page.getByText('Second instalment')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Payment link' })).toHaveCount(0);
  });

  test('a payment link is created and sent on WhatsApp', async ({ context, page }) => {
    const calls = await mockSupabase(context, { signedIn: true, onlinePayments: true });
    const errors = watchErrors(page);
    await page.goto('/admin/bookings/b1');
    const instalment = page.locator('li.pay', { hasText: 'Second instalment' });
    await instalment.getByRole('button', { name: 'Payment link' }).click();
    const dialog = page.getByRole('dialog', { name: 'Payment link: Second instalment' });
    await expect(dialog.getByLabel('Link for the client')).toHaveValue('https://rzp.io/i/e2eLink');
    const send = dialog.getByRole('link', { name: 'Send on WhatsApp' });
    await expect(send).toHaveAttribute('href', /wa\.me\/919830000012\?text=.*rzp\.io%2Fi%2Fe2eLink/);
    expect(calls.find((c) => c.fn === 'payment-link')?.body).toEqual({ payment_id: 'p2', action: 'create' });
    await dialog.getByRole('button', { name: 'Close' }).click();

    // A link that's out can't be marked paid or waived until it's cancelled
    const balance = page.locator('li.pay', { hasText: 'Balance' });
    await expect(balance.getByText(/Payment link sent/)).toBeVisible();
    await expect(balance.getByRole('button', { name: 'Mark paid' })).toHaveCount(0);
    await expect(balance.getByRole('button', { name: 'Waive' })).toHaveCount(0);
    await balance.getByRole('button', { name: 'Payment link' }).click();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel link' }).click();
    await expect.poll(() => calls.filter((c) => c.fn === 'payment-link').map((c) => c.body)).toContainEqual({ payment_id: 'p3', action: 'cancel' });

    // A payment received online shows how, and can't be undone here
    const advance = page.locator('li.pay', { hasText: 'Advance' });
    await expect(advance.getByText(/online · UPI · pay_E2EADVANCE/)).toBeVisible();
    await expect(advance.getByRole('button', { name: 'Undo payment' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
