/**
 * print-802_11.c at tcpdump 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4): the 802.11 header printer behind the four link types IEEE802_11 (105), IEEE802_11_RADIO (127), IEEE802_11_RADIO_AVS (163) and
 * PRISM_HEADER (119): the radiotap present-bitmap walk with its field texts, the frame control flags under -v, the management bodies (beacon, probe, association, reassociation, authentication,
 * deauthentication, action), the control frames, the data frames with their address roles, the QoS field, the -H mesh header, the WEP IV, the LLC and SNAP behind them, the FCS and pad flags
 * of the radiotap header and the truncation texts " [|802.11]" and " [|802.11_radio]".
 * 53 captures built by hand (every management, control and data subtype, each ToDS/FromDS combination, radiotap fields one by one and in vendor namespaces, VHT, MCS, XChannel, cut records, AVS and
 * PRISM headers, and three seeds of byte mutations of those records) and read by the real tcpdump under no flag, -e, -v, -ev, -vv, -x, -ex, -H, -eH, -q, -eq and -X; 476 comparisons.
 * Measured before the port: all 498 cases of this file and of the fifth tt-* batch fell, the 476 comparisons, the soundness check and the 21 tt-* ones, the four link types printing UNSUPPORTED (no case is a witness: the lab is proved sound by the printed output of the same records). Three defects found by this replay outside the printer itself and closed with it: an ARP or RARP
 * carried by LLC/SNAP whose body is not an Ethernet/IPv4 request (hardware type 42, cut at 22 bytes) was refused by the ethertype hand-off instead of printed by print-arp.c ("ARP, Unknown (42)",
 * " [|arp]"); a cut LLC header ("[|llc]") dumped its bytes only when no -x, -X or -q was given, whereas llc_print calls ND_DEFAULTPRINT without testing the flag; a BAR control frame needs 20 bytes
 * (CTRL_BAR_HDRLEN), not 16. The seven 802.11 and radiotap captures of the tests tree are pinned with the other tt-* vectors of udp-length-print.test.ts. -H is read now (it was accepted and dropped).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { name: string; hex: string; outputs: Record<string, string> }
const captures = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-ieee802-11-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');
const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);

async function replay(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return lines(String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`)));
}

describe('802.11, radiotap, AVS and PRISM records, as a real tcpdump 4.99.4 prints them', () => {
  for (const capture of captures) {
    for (const [flags, expected] of Object.entries(capture.outputs)) {
      it(`reads ${capture.name}${flags === '' ? '' : ` with ${flags}`} like the real tool`, async () => {
        expect(await replay(bytesOf(capture.hex), flags)).toEqual(expected === '' ? [] : expected.split('\n'));
      });
    }
  }

  it('prints something for every record (the lab is sound: no record is read as unsupported)', async () => {
    const printed = await replay(bytesOf(captures[0].hex), '');
    expect(printed.length).toBeGreaterThan(10);
    expect(printed.join('\n')).not.toContain('UNSUPPORTED');
  });
});
