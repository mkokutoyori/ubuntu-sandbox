/**
 * LINKTYPE_PPP_ETHER (51, printed `PPP_ETHER (PPPoE)`): the record is a PPPoE header and its payload with no Ethernet header, printed by the PPPoE printer, so with `-e` the line carries
 * no MAC header, only the PPPoE one (`PPPoE  [ses 0x1] IP (0x0021), length 34:`); a record shorter than the 6-byte PPPoE header prints ` (length N < 6) (invalid)`.
 * The fixture holds hand-built captures (PADI, a session IP/UDP datagram, an LCP Configure-Request, a PADT, a 3-byte record) and the texts a real tcpdump 4.99.4 (Ubuntu
 * 4.99.4-3ubuntu4, libpcap 1.10.4) printed for them with the flags of each entry; timestamps are stripped as in the other oracle probes.
 * -x, -xx and -X dump from what pppoe_if_print consumed (the PPPoE header, plus the PPP header of a session packet), -xx from the start of the record; the three cases fell before that was done.
 * Discriminated with git stash on src/network: every case falls (the link type was refused as "no printer").
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-ppp-ether-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

describe('PPP over Ethernet link type, as a real tcpdump 4.99.4 prints it', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});
