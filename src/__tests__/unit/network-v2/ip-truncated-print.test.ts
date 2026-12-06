/**
 * print-ip.c and print-ip6.c at tcpdump 4.99.4, the lengths a header writes against the length of the packet on the wire: `truncated-ip - N bytes missing!` (IPv4 total length beyond the
 * wire), `bad-hlen N` (IHL under 5), `bad-len N` (total length under the header), ` [|ip]` (fewer bytes than a header) and `truncated-ip6 - N bytes missing!` (IPv6 payload length beyond the wire).
 * The fixture holds hand-built captures (Ethernet and RAW) and the texts that a real tcpdump 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4) printed for them with `-n` and the flags of each entry;
 * timestamps are stripped as in the other oracle probes.
 * Discriminated with git stash on src/network: 8 of the 18 cases fall (bad-hlen, bad-len and the IPv6 truncations); the 10 that pass either way are the witnesses of the IPv4 truncation already printed,
 * the short header, RAW, the complete IPv4 and IPv6 packets, TCP over complete IPv6, and the two IPv4 UDP checksums that a real tcpdump leaves unchecked (truncated and fragmented).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-truncated-ip-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

describe('lengths written by IP headers against the wire, as a real tcpdump 4.99.4 prints them', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});
