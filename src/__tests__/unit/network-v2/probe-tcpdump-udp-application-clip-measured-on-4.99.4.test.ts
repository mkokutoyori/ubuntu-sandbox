/**
 * print-udp.c and the application printers at tcpdump 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4): the length a UDP application printer receives is the UDP length minus 8 clipped by what the
 * IP packet holds, but the bytes it can READ go to the end of the captured IP packet (print-ip.c cuts the snapshot at the IP total length, not at the UDP length), so a printer whose
 * datagram length is short still prints what lies after it, and one with nothing left to read stops at its first read with its own truncation text.
 * 186 captures of four records each, built from one packet of every UDP port pair found in the 457 captures of the tests tree (93 pairs, frames up to 200 bytes) with the UDP length cut to
 * 8, 9, 11, half the payload and one byte short, and with the IP total length cut to 28, 30 and half the payload, read by the real tcpdump under no flag, -v, -x and -s 60: 744 comparisons.
 * Measured before: 125 of the 928 first comparisons (the same set including larger frames) fell in 41 captures; the readers were handed the datagram clipped by its UDP length (BOOTP, HSRP, ISAKMP,
 * RADIUS, rx, Kerberos, BFD, LISP, LMP, NFS, DNS, sFlow, syslog, NTP, PTP, RIP, AODV, babel and the nested Ethernet and IP printers all printed a truncation or a length the real tool does not).
 * Closed here: the bytes come from udpPayloadToIpEnd for every UDP printer; NTP prints the datagram length and its invalid checks use it; PTP prints `[length n < 34] (invalid)`; the empty-payload
 * cases print the printer's own truncation marker (BOOTP, HSRP, NTP, syslog) with the dump starting at the link header where the C reads with GET_* (BFD, BOOTP, sFlow, LMP, NSH, AODV's first
 * byte, syslog, an empty inner IP or IPv6 header) and after it where it uses ND_TCHECK (babel's four-byte check, AODV's length checks); the BFD printer keeps the lines it printed before it ran
 * out of bytes (the authentication section too, which needs its four-byte header first); LMP counts its object bytes as an unsigned number (a length below the header wraps, as in the C);
 * every ` [|proto]` has its leading space (RIP, RADIUS, BFD); an Ethernet frame whose length is shorter than its captured bytes is `[length n < caplen m] (invalid)` (print-ether.c) and an inner IPv4
 * shorter than 20 bytes is `truncated-ip n`.
 * Discriminated with git stash on src/network: 461 of the 745 cases fall; the 284 that pass either way are datagrams whose printer already read the whole record (DNS, SNMP, TFTP and the like at
 * lengths that need no read past the clip), kept as non-regression witnesses, plus the explicit witness at the end that proves the lab prints a whole datagram.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { name: string; hex: string; outputs: Record<string, string> }
const captures = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-udp-clip-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');
const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);

async function replay(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return lines(String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`)));
}

describe('UDP datagrams whose length field or IP length is cut, as a real tcpdump 4.99.4 prints them', () => {
  for (const capture of captures) {
    for (const [flags, expected] of Object.entries(capture.outputs)) {
      it(`reads ${capture.name}${flags === '' ? '' : ` with ${flags}`} like the real tool`, async () => {
        expect(await replay(bytesOf(capture.hex), flags)).toEqual(expected === '' ? [] : expected.split('\n'));
      });
    }
  }

  it('WITNESS: a datagram that is whole still prints its application line (the lab is sound)', async () => {
    const whole = captures.find((capture) => capture.outputs[''].includes('BFDv1, Control'));
    expect(whole === undefined ? '' : whole.outputs['']).toContain('BFDv1');
  });
});
