import { test, expect } from '@playwright/test';

test.describe('Jev Dashboard E2E', () => {
  test('app loads with title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Jev/i);
  });

  test('API health endpoint responds', async ({ page }) => {
    const response = await page.request.get('/health');
    expect(response.ok()).toBeTruthy();
  });

  test('chat input is visible', async ({ page }) => {
    await page.goto('/');
    const chatInput = page.locator('textarea[placeholder*="Type your message"], textarea').first();
    await expect(chatInput).toBeVisible();
  });

  test('project panel is rendered', async ({ page }) => {
    await page.goto('/');
    const body = await page.content();
    expect(body).toContain('Jev Open Source Dashboard');
  });

  test('attach buttons are visible', async ({ page }) => {
    await page.goto('/');
    const attachBtn = page.locator('button[title*="Attach"]').first();
    await expect(attachBtn).toBeVisible();
  });

  test('command palette opens on Cmd+K', async ({ page }) => {
    await page.goto('/');
    // Wait for the app to hydrate before sending the shortcut
    await page.waitForSelector('textarea[placeholder*="Type your message"], textarea', { timeout: 10000 });
    await page.keyboard.press('Control+k');
    const palette = page.locator('input[placeholder="Type a command…"]').first();
    await expect(palette).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).not.toBeVisible();
  });

  test('settings panel exposes a live OpenRouter BYOK field (P7.12)', async ({ page }) => {
    // Regression guard: P7.12 shipped the BYOK UI in src/components/, but
    // App.tsx still imported the legacy placeholder copy — users saw a dead
    // "coming in v1.1" row while the real input sat orphaned.
    await page.goto('/');
    await page.waitForSelector('textarea[placeholder*="Type your message"], textarea', { timeout: 10000 });
    await page.locator('button[title="Settings"]').first().click();
    const keyInput = page.getByLabel('OpenRouter API key');
    await expect(keyInput).toBeVisible();
    await expect(keyInput).toBeEnabled();
    await expect(page.getByText(/coming in v1\.1/i)).toHaveCount(0);
  });

  test('sidebar "+ New" creates a chat without a blocking prompt()', async ({ page }) => {
    // Regression guard: handleCreate used window.prompt() for the title — a
    // native modal that froze the tab (and any automation) on every click.
    await page.goto('/');
    await page.waitForSelector('textarea[placeholder*="Type your message"], textarea', { timeout: 10000 });
    let dialogAppeared = false;
    page.on('dialog', async d => { dialogAppeared = true; await d.dismiss(); });
    await page.locator('button[title="Toggle chat history"]').first().click();
    await page.getByRole('button', { name: '+ New' }).click();
    await expect(page.getByText('Chat cleared! What would you like to work on?')).toBeVisible({ timeout: 5000 });
    expect(dialogAppeared).toBe(false);
  });
});
