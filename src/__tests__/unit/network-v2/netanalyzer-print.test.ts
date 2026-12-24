/**
 * LINKTYPE_NETANALYZER (240, a 4-byte Hilscher pseudo-header before the Ethernet frame) and LINKTYPE_NETANALYZER_TRANSPARENT (241, the same plus a 7-byte preamble and a 1-byte SFD), print-ether.c
 * at tcpdump 4.99.4: the Ethernet frame behind the skipped bytes is printed as usual (with -e the length is the wire length minus them); a record shorter than the skipped bytes prints
 * ` [|netanalyzer]` or ` [|netanalyzer_transparent]`, and so does one that ends right after them. The fixture holds hand-built captures and the texts a real tcpdump 4.99.4 (Ubuntu
 * 4.99.4-3ubuntu4, libpcap 1.10.4) printed for them with the flags of each entry; timestamps are stripped as in the other oracle probes.
 * Discriminated with git stash on src/network: every case falls (the link types were refused as "no printer").
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-netanalyzer-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

describe('Hilscher netANALYZER link types, as a real tcpdump 4.99.4 prints them', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});
