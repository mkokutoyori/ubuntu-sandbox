import { test, expect, type Page } from '@playwright/test';

export const CFM_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x2d\\x00\\x00\\x00\\x2d\\x00\\x00\\x00\\x00\\x0c\\xfb\\x49\\x96\\x7e\\xc0\\xc1\\xc0\\xa0\\x9b\\x9d\\x89\\x02\\x20\\x05\\x80\\x11\\xde\\xad\\xbe\\xef\\x40\\x00\\x01\\x02\\x03\\x04\\x05\\x06\\x07\\x08\\x09\\x0a\\x0b\\x04\\x00\\x02\\x41\\x42\\x00\\x00\\x00\\x00\\x00';
export const MACSEC_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x4e\\x00\\x00\\x00\\x4e\\x00\\x00\\x00\\x00\\x0c\\xfb\\x49\\x96\\x7e\\xc0\\xc1\\xc0\\xa0\\x9b\\x9d\\x88\\xe5\\x20\\x00\\x00\\x00\\x00\\x09\\x2e\\xb7\\x3f\\x39\\x95\\xc3\\x00\\x01\\x08\\x00\\x45\\x00\\x00\\x20\\x00\\x01\\x00\\x00\\x40\\x11\\x00\\x00\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x1b\\x58\\x1a\\x0a\\x00\\x0c\\x00\\x00\\x41\\x42\\x43\\x44\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11\\x11';
export const ZMTP_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x41\\x00\\x00\\x00\\x41\\x00\\x00\\x00\\x00\\x0c\\xfb\\x49\\x96\\x7e\\xc0\\xc1\\xc0\\xa0\\x9b\\x9d\\x08\\x00\\x45\\x00\\x00\\x2f\\x00\\x01\\x00\\x00\\x40\\x06\\x00\\x00\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x13\\xc4\\x01\\x43\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x50\\x18\\xff\\xff\\x00\\x00\\x00\\x00\\x02\\x01\\x41\\x03\\x00\\x42\\x43\\x00\\x00\\x00\\x00';

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as Record<string, unknown>).__networkStore, { timeout: 45_000 });
}

async function addDevice(page: Page, type: string, x: number, y: number): Promise<string> {
  return page.evaluate(({ type, x, y }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { addDevice(t: string, x: number, y: number): { id: string } } };
    return store.getState().addDevice(type, x, y).id;
  }, { type, x, y });
}

async function openTerminal(page: Page, id: string): Promise<void> {
  await page.locator(`[data-device-id="${id}"]`).first().dblclick({ timeout: 8_000 });
  await page.locator('[data-testid="terminal-modal"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(800);
}

async function typeCmd(page: Page, command: string, settleMs = 400): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.waitFor({ state: 'attached', timeout: 15_000 });
  await input.focus();
  await input.fill(command);
  await input.press('Enter');
  await page.waitForTimeout(settleMs);
}

async function output(page: Page, command: string, settleMs = 600): Promise<string> {
  await typeCmd(page, 'clear');
  await typeCmd(page, command, settleMs);
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}

async function writeCapture(page: Page, id: string, file: string, escaped: string): Promise<void> {
  await page.evaluate(async ({ id, file, escaped }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
    const device = store.getState().deviceInstances.get(id) as Record<string, unknown>;
    const execute = device.executeCommand as (command: string) => Promise<string> | string;
    await Promise.resolve(execute.call(device, `printf '${escaped}' > ${file}`));
  }, { id, file, escaped });
}

test.describe('tcpdump : CFM, MACsec and ZMTP read from a capture file in the terminal', () => {
  let pcId = '';

  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
    pcId = await addDevice(page, 'linux-pc', 200, 200);
    await openTerminal(page, pcId);
  });

  test('a Linktrace Message is decoded by the 802.1ag printer', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/cfm.cap', CFM_PCAP);
    const text = await output(page, 'tcpdump -nn -v -r /tmp/cfm.cap');
    expect(text).toContain('CFMv0 Linktrace Message, MD Level 1, length 31');
    expect(text).toContain('Transaction-ID 0xdeadbeef, ttl 64');
    expect(text).toContain('Original-MAC 00:01:02:03:04:05, Target-MAC 06:07:08:09:0a:0b');
    expect(text).toContain('Data TLV (0x04), length 2');
    expect(text).toContain('End TLV (0x00)');
  });

  test('an integrity-only MACsec frame shows its security tag with -e and the inner datagram', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/macsec.cap', MACSEC_PCAP);
    const text = await output(page, 'tcpdump -nn -e -r /tmp/macsec.cap');
    expect(text).toContain('ethertype 802.1AE MACsec (0x88e5)');
    expect(text).toContain('an 0, pn 9, flags I, sci 2eb73f3995c30001, ethertype IPv4 (0x0800), 10.0.0.1.7000 > 10.0.0.2.6666: UDP, length 4');
    const plain = await output(page, 'tcpdump -nn -r /tmp/macsec.cap');
    expect(plain).toContain('IP 10.0.0.1.7000 > 10.0.0.2.6666: UDP, length 4');
    expect(plain).not.toContain('802.1AE');
  });

  test('-T zmtp1 reads the frames of a TCP segment on any port', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/zmtp.cap', ZMTP_PCAP);
    const text = await output(page, 'tcpdump -nn -T zmtp1 -v -r /tmp/zmtp.cap');
    expect(text).toContain(': ZMTP/1.0');
    expect(text).toContain('frame flags+body  (8-bit) length 2, flags 0x01 (-|-|-|-|-|-|-|MORE), first 1 byte(s) of body:');
    expect(text).toContain('frame flags+body  (8-bit) length 3, flags 0x00');
    const plain = await output(page, 'tcpdump -nn -r /tmp/zmtp.cap');
    expect(plain).not.toContain('ZMTP');
  });

  test('-T resp and -T pgm_zmtp1 are accepted, -T vat is still refused', async ({ page }) => {
    expect(await output(page, 'tcpdump -T vat -c 1')).toContain('this simulator has no vat printer');
    expect(await output(page, 'tcpdump -T resp -c 1 -r /tmp/none.cap')).not.toContain('has no resp printer');
    expect(await output(page, 'tcpdump -T pgm_zmtp1 -c 1 -r /tmp/none.cap')).not.toContain('has no pgm_zmtp1 printer');
  });
});
