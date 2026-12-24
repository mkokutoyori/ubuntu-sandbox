/**
 * print-ppp.c at tcpdump 4.99.4 for the three PPP link types (ppp_if_print for LINKTYPE_PPP 9 and PPP_PPPD 166, ppp_hdlc_if_print for PPP_SERIAL 50, which hands Cisco framing to
 * the Cisco HDLC printer), read through `tcpdump -r`. The PPP protocol printer itself was already carried by TcpdumpPpp.ts for PPP in Ethernet; these link types were not read. Real
 * captures of the tests tree: ppp-invalid-lengths.pcap (type 9) and mlppp-oobr.pcap (type 9, big-endian file) and heapoverflow-ppp_hdlc_if_print.pcap (type 50, big-endian file) read
 * with the flags of tests/TESTLIST, and icmp-cksum-oobr-4.pcapng (type 9, -vvv -e); the fixture holds the files and the texts of the .out files, whose timestamps are stripped.
 * Measured with git stash on the sources: all four fall (the link types were refused).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-ppp-link-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function expectedLines(out: string): string[] {
  const lines: string[] = [];
  for (const line of out.split('\n')) {
    const match = /^\s*\d+  (?:\d\d:\d\d:\d\d\.\d+ )?(.*)$/.exec(line);
    if (match !== null) lines.push(match[1]);
    else if (line !== '' && lines.length > 0) lines[lines.length - 1] += `\n${line}`;
    else if (line !== '') lines.push(line);
  }
  return lines.flatMap((line) => line.split('\n'));
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('PPP link types, real captures of tcpdump 4.99.4', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(expectedLines(entry.out));
    });
  }
});
