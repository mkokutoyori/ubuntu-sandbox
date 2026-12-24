/**
 * print-bootp.c at tcpdump 4.99.4, rfc1048_print: with -vvv the PAD options are printed (`PAD (0), length 0`, `, occurs N` for a run of more than one), including the zero bytes that follow END
 * (the loop goes on after END at that verbosity); below -vvv they are skipped. Hand-built BOOTP/DHCP datagrams (pads before, between and after the options, none) and the texts a real tcpdump
 * 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4) printed with -vv and -vvv; timestamps are stripped as in the other oracle probes. Found by the differential replay (brcm-tag, eapon1 with -vvv).
 * Discriminated with git stash on src/network: 5 of the 9 cases fall (the -vvv ones); the -vv cases pass either way, the pads being skipped below -vvv.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-bootp-padding-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

describe('BOOTP padding options, as a real tcpdump 4.99.4 prints them', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});
