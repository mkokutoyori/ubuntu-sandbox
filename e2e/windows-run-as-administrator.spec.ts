import { test, expect } from '@playwright/test';
import { join } from 'path';
import { openLabThroughImportButton } from './helpers/bookLab';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

const CABINET = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/00-cabinet.json');

test('the shield of a Windows PC opens an administrator terminal once the credentials are given', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, CABINET);
  await page.getByText('PC-COMPTA', { exact: true }).first().click();
  await page.getByRole('button', { name: /(administrator terminal on|terminal administrateur sur) PC-COMPTA/i }).click();
  await expect(page.getByText(/Do you want to allow this app to make changes to your device\?/)).toBeVisible();
  await page.keyboard.type('Administrator');
  await page.keyboard.press('Enter');
  const password = page.locator('input[type=password]');
  await expect(password).toBeFocused();
  await page.keyboard.type('Arpege2020', { delay: 50 });
  await expect(password).toHaveValue('Arpege2020');
  await page.keyboard.press('Enter');
  await expect(page.getByText('C:\\Windows\\System32>').last()).toBeVisible();
  await page.keyboard.type('whoami /groups | findstr Mandatory');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/High Mandatory Level/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('administrator-terminal.png') });
  expect(opened.pageErrors).toEqual([]);
});
