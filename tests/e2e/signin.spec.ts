import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test.describe('sign-in options', () => {
  test('no Google button while Google sign-in is off', async ({ page, context }) => {
    await mockSupabase(context, { google: false });
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0);
  });

  test('Google button on sign-in and join, once it is switched on', async ({ page, context }) => {
    await mockSupabase(context, { google: true });
    const errors = watchErrors(page);
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await page.getByRole('button', { name: 'New team member' }).click();
    await expect(page.getByRole('button', { name: 'Join with Google' })).toBeVisible();
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a Google error coming back is explained', async ({ page, context }) => {
    await mockSupabase(context, { google: true });
    await page.goto('/admin#error=server_error&error_description=Access+denied');
    await expect(page.getByText("Google sign-in didn't work: Access denied")).toBeVisible();
  });

  test('Your account lists sign-in methods and offers to link Google', async ({ page, context, isMobile }) => {
    await mockSupabase(context, { signedIn: true, google: true });
    const errors = watchErrors(page);
    await page.goto('/admin');
    if (isMobile) await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Your account' }).locator('visible=true').click();
    const dialog = page.getByRole('dialog', { name: 'Your account' });
    await expect(dialog.getByText('Email and password')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Link Google' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Change password' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
