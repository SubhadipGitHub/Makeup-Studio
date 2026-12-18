import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test('a team member creates a private calendar link', async ({ context, page }) => {
  const calls = await mockSupabase(context, { signedIn: true });
  const errors = watchErrors(page);
  await page.goto('/admin/calendar');
  await page.getByRole('button', { name: 'Add to your calendar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to your calendar' });
  await expect(dialog.getByText('Client names, phone numbers and venues are left out')).toBeVisible();
  await expect(dialog.getByText('Whole studio', { exact: true })).toBeVisible(); // the existing link

  await dialog.getByLabel(/Every booking in the studio/).check();
  await dialog.getByRole('button', { name: 'Create calendar link' }).click();
  const link = dialog.getByLabel('Your calendar link');
  await expect(link).toHaveValue('https://e2e.supabase.test/functions/v1/calendar-feed?t=e2e_token_0123456789abcdefghijklmn');
  await expect(dialog.getByRole('link', { name: 'open it in Calendar' })).toHaveAttribute('href', /^webcal:\/\/e2e\.supabase\.test\//);
  await expect(dialog.getByText('This is the only time the link is shown')).toBeVisible();
  expect(calls.find((c) => c.fn === 'create_calendar_feed')?.body).toEqual({ p_scope: 'studio' });

  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: 'Remove' }).first().click();
  await expect.poll(() => calls.find((c) => c.fn === 'revoke_calendar_feed')?.body).toEqual({ p_id: 'f1' });
  expect(errors).toEqual([]);
});
