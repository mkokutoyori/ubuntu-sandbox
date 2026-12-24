/**
 * The truncation paths of print.c and of the printers at tcpdump 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4): a record whose captured length is shorter than its wire length, cut at
 * the end of the link header, inside the IP or UDP header, at the end of it, halfway and one byte short. One packet of each distinct kind (ethertype, IP protocol, port pair) of the 457
 * captures of the tests tree, 367 kinds (links of type EN10MB, frames up to 400 bytes for the first set and up to 700 for the second), each cut at up to ten offsets, read by the real
 * tcpdump under no flag, -v, -x, -e, -vv, -q and -XX: 3815 comparisons over 545 captures of up to 6 records.
 * Measured before: 103 of the first 552 and 16 of the second 1083 comparisons differed under no flag, -v and -x, and 55 of 2180 under -e, -vv, -q and -XX (the UDP `[no cksum]` of a cut datagram, the 802.1Q-QinQ, 802.1Q-9100 and 802.1Q-9200 names of the outer tag, the CDP length under -e, the Large Community attribute that consumes its bytes, a RIP entry cut at -vv that still dumps the datagram). Closed here, each against the real output and the C source it ports: the IP version byte is read
 * before the header length is checked (`IP6, wrong link-layer encapsulation (invalid)` at 19 bytes); the options of an IPv4 header cut before their first byte print `options ( [|ip]` with no
 * closing parenthesis and the dump from the link header; an empty IPv4 header is read by GET_U_1; an 802.1Q tag cut inside its four bytes is ` [|vlan]` and consumes the record; LLC
 * `[|llc]` dumps its bytes whatever -x says; CDP counts the wire length, keeps the Device-ID and the version string it printed and ends in ` [|cdp]`; DTP and UDLD keep what they
 * printed before the cut value; VRRP prints `VRRP` before reading, and its authentication string up to the cut; DCCP prints no endpoints when its header is not whole and keeps `DCCP ` when
 * only the type-specific part is cut; VXLAN prints its flags before reading the VNI and VXLAN-GPE longjmps; NSH, PTP and slow protocols receive the wire length, PTP keeps the seconds it printed
 * before the nanoseconds; EIGRP wants its whole 20-byte header (ND_TCHECK_SIZE); NTP, syslog and SOME/IP print up to the cut and end in their marker; BCM-LI, TIPC, TFTP, PIM and Arista
 * dump from the link header or not according to the C read that failed; AHCP, AoE, LWRES, M3UA, RPKI-RTR, slow, UDLD, VQP, VTP and ZEP read through GET_* and so longjmp.
 * Discriminated with git stash on src/network, in two steps: 243 of the first 1636 cases (no flag, -v, -x) fell before the first change and 55 of the 2180 cases under -e, -vv, -q and -XX fell
 * before the second; the other cases pass either way (records whose printer already matched, kept as non-regression witnesses) and the explicit witness at the end.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { name: string; hex: string; outputs: Record<string, string> }
const captures = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-cut-records-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');
const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);

async function replay(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return lines(String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`)));
}

describe('records cut at fixed offsets, as a real tcpdump 4.99.4 prints them', () => {
  for (const capture of captures) {
    for (const [flags, expected] of Object.entries(capture.outputs)) {
      it(`reads ${capture.name}${flags === '' ? '' : ` with ${flags}`} like the real tool`, async () => {
        expect(await replay(bytesOf(capture.hex), flags)).toEqual(expected === '' ? [] : expected.split('\n'));
      });
    }
  }

  it('WITNESS: an uncut first frame of a capture prints its protocol line (the lab is sound)', async () => {
    const lines = await replay(bytesOf(captures[0].hex), '');
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('\n')).not.toContain('UNSUPPORTED');
  });
});
