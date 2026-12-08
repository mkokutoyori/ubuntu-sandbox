import { test, expect, type Page } from '@playwright/test';

const MPLS_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x32\\x00\\x00\\x00\\x32\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x01\\x02\\x03\\x04\\x06\\x88\\x47\\x00\\x40\\x01\\x40\\x45\\x00\\x00\\x20\\x00\\x01\\x00\\x00\\x40\\x11\\x66\\xca\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00\\x00\\x61\\x62\\x63\\x64';
const BOOTP_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x16\\x01\\x00\\x00\\x16\\x01\\x00\\x00\\xff\\xff\\xff\\xff\\xff\\xff\\x00\\x01\\x02\\x03\\x04\\x05\\x08\\x00\\x45\\x00\\x01\\x08\\x00\\x01\\x00\\x00\\x40\\x11\\x79\\xe5\\x00\\x00\\x00\\x00\\xff\\xff\\xff\\xff\\x00\\x44\\x00\\x43\\x00\\xf4\\x5e\\x41\\x01\\x01\\x06\\x00\\x00\\x00\\x12\\x34\\x00\\x00\\x80\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00';
const CISCO_SERIAL_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x32\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x0f\\x00\\x08\\x00\\x45\\x00\\x00\\x20\\x00\\x01\\x00\\x00\\x40\\x11\\x66\\xca\\x0a\\x00\\x00\\x01\\x0a\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00\\x00\\x61\\x62\\x63\\x64';
const PIMV1_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x48\\x00\\x00\\x00\\x48\\x00\\x00\\x00\\x01\\x00\\x5e\\x00\\x00\\x0d\\x00\\x01\\x02\\x03\\x04\\x05\\x08\\x00\\x45\\xc0\\x00\\x3a\\x00\\x07\\x00\\x00\\x01\\x02\\xce\\xed\\x0a\\x00\\x00\\x01\\xe0\\x00\\x00\\x0d\\x14\\x03\\xe2\\x58\\x10\\x00\\x00\\x00\\x0a\\x00\\x00\\x09\\x00\\x00\\x00\\xd2\\x00\\x00\\x00\\x01\\xe0\\x01\\x01\\x01\\xff\\xff\\xff\\xff\\x00\\x01\\x00\\x00\\x01\\xc0\\x0a\\x02\\x02\\x02';
const UDP_CUT_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x01\\x00\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x3d\\x00\\x00\\x00\\x3d\\x00\\x00\\x00\\x00\\x01\\x02\\x03\\x04\\x05\\x00\\x01\\x02\\x03\\x04\\x06\\x86\\xdd\\x60\\x00\\x00\\x00\\x00\\x07\\x11\\x40\\x20\\x01\\x0d\\xb8\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x01\\x20\\x01\\x0d\\xb8\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x02\\x03\\xe8\\x07\\xd0\\x00\\x0c\\x00';

const MPLS_CUT_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x16\\x00\\x00\\x00\\x01\\x00\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x16\\x00\\x00\\x00\\x00\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x88\\x48\\x30\\x30\\x30\\x30\\x30\\x30\\xbb\\x30';
const TCP_CUT_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x40\\x00\\x00\\x00\\xe5\\x00\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x40\\x00\\x00\\x00\\x00\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x40\\x00\\x00\\x00\\x00\\x00\\x04\\x00\\x6c\\x30\\x30\\x30\\x30\\x30\\x06\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x28\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x7f\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x00\\x30\\x30\\x30';
const UNSUPPORTED_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x90\\x01\\x00\\xa0\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x17\\x00\\x00\\x00\\x17\\x00\\x00\\x00\\x49\\x0c\\x62\\x09\\x69\\x23\\x34\\xe8\\xef\\xd3\\xa7\\xbf\\x4e\\xc0\\xfd\\x3b\\x43\\xe0\\x0b\\x2b\\x2b\\x2b\\x2b';
const SLIP_CUT_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x10\\x00\\x00\\x00\\x08\\x00\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x10\\x00\\x00\\x00\\x00\\x00\\x04\\x00\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30\\x30';

const RADIOTAP_PCAP = '\\xd4\\xc3\\xb2\\xa1\\x02\\x00\\x04\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\xff\\xff\\x00\\x00\\x7f\\x00\\x00\\x00\\xe8\\x03\\x00\\x00\\x00\\x00\\x00\\x00\\x4f\\x00\\x00\\x00\\x4f\\x00\\x00\\x00\\x00\\x00\\x16\\x00\\x0f\\x00\\x00\\x00\\x0f\\x27\\x00\\x00\\x00\\x00\\x00\\x00\\x10\\x16\\x85\\x09\\x80\\x04\\x80\\x00\\x3a\\x01\\xff\\xff\\xff\\xff\\xff\\xff\\x00\\x11\\x22\\x33\\x44\\x02\\x00\\x11\\x22\\x33\\x44\\x03\\x30\\x12\\x05\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x64\\x00\\x31\\x04\\x00\\x06\\x6d\\x79\\x2d\\x6e\\x65\\x74\\x01\\x04\\x82\\x84\\x8b\\x96\\x03\\x01\\x06\\xde\\xad\\xbe\\xef\\xe9\\x03\\x00\\x00\\x00\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x24\\x00\\x00\\x00\\x00\\x00\\x16\\x00\\x0f\\x00\\x00\\x00\\x0f\\x27\\x00\\x00\\x00\\x00\\x00\\x00\\x10\\x16\\x85\\x09\\x80\\x04\\xd4\\x00\\x3a\\x01\\x00\\x11\\x22\\x33\\x44\\x01\\xde\\xad\\xbe\\xef';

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

  test("an Ethernet MPLS record cut inside the label stack is printed label by label and ends in [|mpls]", async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/mpls-cut.pcap', MPLS_CUT_PCAP);
    const text = await output(page, 'tcpdump -nn -r /tmp/mpls-cut.pcap');
    expect(text).toContain("MPLS (label 197379, tc 0, ttl 48) (label 197387, tc 5, [S], ttl 48) [|mpls]");
  });

  test("a TCP header longer than the capture prints its fields, the caplen message and [|tcp]", async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/tcp-cut.pcap', TCP_CUT_PCAP);
    const text = await output(page, 'tcpdump -nn -r /tmp/tcp-cut.pcap');
    expect(text).toContain("unknown ip 3");
    expect(text).toContain("IP6 3030:3030:3030:3030:3030:3030:3030:3030.10288 > 3030:3030:3030:3030:3030:3030:3030:3030.12336: Flags [.U], seq 808464432:808476740, ack 808464432, win 12336, urg 12336, options [eol], length 12308 [remaining caplen(24) < header length(28)] [|tcp]");
  });

  test("an unnamed link type of the assigned range prints UNSUPPORTED with the ASCII dump, then the -x dump", async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/unsupported.pcap', UNSUPPORTED_PCAP);
    const text = await output(page, 'tcpdump -nn -x -r /tmp/unsupported.pcap');
    expect(text).toContain("UNSUPPORTED");
    expect(text).toContain("0x0000:  490c 6209 6923 34e8 efd3 a7bf 4ec0 fd3b  I.b.i#4.....N..;");
    expect(text).toContain("0x0010:  43e0 0b2b 2b2b 2b                        C..++++");
  });

  test("a SLIP record with nothing behind its header is [|slip] and is dumped whole under -x", async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/slip-cut.pcap', SLIP_CUT_PCAP);
    const text = await output(page, 'tcpdump -nn -x -r /tmp/slip-cut.pcap');
    expect(text).toContain("[|slip]");
    expect(text).toContain("0x0000:  3030 3030 3030 3030 3030 3030 3030 3030");
  });

  test('802.11 behind a radiotap header: the radiotap fields, the beacon with its elements, the acknowledgment, and the header under -e', async ({ page }) => {
    await writeCapture(page, pcId, '/tmp/radiotap.pcap', RADIOTAP_PCAP);
    const text = await output(page, 'tcpdump -nn -r /tmp/radiotap.pcap');
    expect(text).toContain('link-type IEEE802_11_RADIO (802.11 plus radiotap header)');
    expect(text).toContain('9999us tsft 11.0 Mb/s 2437 MHz 11g Beacon (my-net) [1.0* 2.0* 5.5* 11.0* Mbit] ESS CH: 6, PRIVACY');
    expect(text).toContain('9999us tsft 11.0 Mb/s 2437 MHz 11g Acknowledgment RA:00:11:22:33:44:01');
    const linkLevel = await output(page, 'tcpdump -nn -e -r /tmp/radiotap.pcap');
    expect(linkLevel).toContain('11g BSSID:00:11:22:33:44:03 DA:ff:ff:ff:ff:ff:ff SA:00:11:22:33:44:02 Beacon (my-net)');
    expect(linkLevel).toContain('11g RA:00:11:22:33:44:01 Acknowledgment');
  });
});
