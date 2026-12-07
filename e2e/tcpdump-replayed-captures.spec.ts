import { test, expect, type Page } from '@playwright/test';

const MPLS_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x32\\x00\\x00\\x00\\x32\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x01\\x02\\x03\\x04\\x06\\x88\\x47\\x00\\x40\\x01\\x40\\x45\\x00\\x00\\x20\\x00\\x01\\x00\\x00\\x40\\x11\\x66\\xca\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00\\x00\\x61\\x62\\x63\\x64';
const BOOTP_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x16\\x01\\x00\\x00\\x16\\x01\\x00\\x00\\xff\\xff\\xff\\xff\\xff\\xff\\x00\\x01\\x02\\x03\\x04\\x05\\x08\\x00\\x45\\x00\\x01\\x08\\x00\\x01\\x00\\x00\\x40\\x11\\x79\\xe5\\x00\\x00\\x00\\x00\\xff\\xff\\xff\\xff\\x00\\x44\\x00\\x43\\x00\\xf4\\x5e\\x41\\x01\\x01\\x06\\x00\\x00\\x00\\x12\\x34\\x00\\x00\\x80\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00';
const CISCO_SERIAL_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x32\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x0f\\x00\\x08\\x00\\x45\\x00\\x00\\x20\\x00\\x01\\x00\\x00\\x40\\x11\\x66\\xca\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00\\x00\\x61\\x62\\x63\\x64';
const PIMV1_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x48\\x00\\x00\\x00\\x48\\x00\\x00\\x00\\x01\\x00\\x5e\\x00\\x00\\x0d\\x00\\x01\\x02\\x03\\x04\\x05\\x08\\x00\\x45\\xc0\\x00\\x3a\\x00\\x07\\x00\\x00\\x01\\x02\\xce\\xed\\x0a\\x00\\x00\\x01\\xe0\\x00\\x00\\x0d\\x14\\x03\\xe2\\x58\\x10\\x00\\x00\\x00\\x0a\\x00\\x00\\x09\\x00\\x00\\x00\\xd2\\x00\\x00\\x00\\x01\\xe0\\x01\\x01\\x01\\xff\\xff\\xff\\xff\\x00\\x01\\x00\\x00\\x01\\xc0\\x0a\\x02\\x02\\x02';
const UDP_CUT_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x3d\\x00\\x00\\x00\\x3d\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x01\\x02\\x03\\x04\\x06\\x86\\xdd\\x60\\x00\\x00\\x00\\x00\\x07\\x11\\x40\\x20\\x01\\x0d\\xb8\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x01\\x20\\x01\\x0d\\xb8\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00';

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

test.describe('tcpdump : captures replayed against the real tool in the terminal', () => {
  let pcId = '';

  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
    pcId = await addDevice(page, 'linux-pc', 200, 200);
    await openTerminal(page, pcId);
  });

  test('-x dumps the MPLS label stack ahead of the IP header', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/mpls.pcap', MPLS_PCAP);
    const text = await output(page, 'tcpdump -nn -x -r /tmp/mpls.pcap');
    expect(text).toContain('MPLS (label 1024, tc 0, [S], ttl 64) IP 10.0.0.1.1000 > 10.0.0.2.2000: UDP, length 4');
    expect(text).toContain('0x0000:  0040 0140 4500 0020 0001 0000 4011 66ca');
  });

  test('a BOOTP datagram without the magic cookie is still a BOOTP/DHCP line, cut where the capture ends', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/bootp.pcap', BOOTP_PCAP);
    const text = await output(page, 'tcpdump -nn -vv -r /tmp/bootp.pcap');
    expect(text).toContain('[udp sum ok] BOOTP/DHCP, Request from 00:01:02:03:04:05, length 236, xid 0x1234, Flags [Broadcast] (0x8000)');
    expect(text).toContain('Client-Ethernet-Address 00:01:02:03:04:05 [|bootp]');
  });

  test('a Cisco-framed record read as PPP_SERIAL prints with the Cisco HDLC header under -e', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/cisco-serial.pcap', CISCO_SERIAL_PCAP);
    const text = await output(page, 'tcpdump -nn -e -r /tmp/cisco-serial.pcap');
    expect(text).toContain('unicast, ethertype IPv4 (0x0800), length 36: 10.0.0.1.1000 > 10.0.0.2.2000: UDP, length 4');
  });

  test('IGMP type 0x14 is a PIM version 1 Join/Prune', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/pimv1.pcap', PIMV1_PCAP);
    const text = await output(page, 'tcpdump -nn -v -r /tmp/pimv1.pcap');
    expect(text).toContain('10.0.0.1 > 224.0.0.13: igmp pimv1 Join/Prune RPF 10.0.0.9 Hold 3m30sJoin (10.2.2.2/0, 224.1.1.1) Sparse WC RP');
  });

  test('an IPv6 UDP datagram of 7 bytes is truncated-udp', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/udp-cut.pcap', UDP_CUT_PCAP);
    const text = await output(page, 'tcpdump -nn -r /tmp/udp-cut.pcap');
    expect(text).toContain('IP6 2001:db8::1.1000 > 2001:db8::2.2000: truncated-udp 7');
  });
});
