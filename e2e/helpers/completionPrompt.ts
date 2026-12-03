import type { Locator, Page } from '@playwright/test';

export const modal = (page: Page): Locator => page.locator('[data-testid="terminal-modal"]');
export const promptInput = (page: Page): Locator => modal(page).locator('input[type="text"]').last();
export const completionItems = (page: Page): Locator => modal(page).locator('[data-testid="completion-item"]');
export const completionPopup = (page: Page): Locator => modal(page).locator('[data-testid="completion-popup"]');

export async function setLine(page: Page, text: string): Promise<void> {
  const input = promptInput(page);
  await input.focus();
  await input.fill(text);
}

export async function typeIntoPrompt(page: Page, text: string): Promise<void> {
  await setLine(page, text.slice(0, -1));
  await promptInput(page).press(text.slice(-1));
}

export async function tab(page: Page): Promise<string> {
  const input = promptInput(page);
  await input.press('Tab');
  await page.waitForTimeout(300);
  return input.inputValue();
}
