/**
 * print-ipoib.c at tcpdump 4.99.4 (IP over InfiniBand, LINKTYPE_IPOIB 242, RFC 4391) read through `tcpdump -r`. Real capture of the tests tree: ipoib.pcap read without and with -e (a big-endian
 * savefile of ICMP echo requests; the fixture holds the file and the texts of ipoib.out and ipoib-e.out). Records are built from the structures and format strings of print-ipoib.c for the cases
 * the capture does not reach and say so in their names. Kept from the C: the 44-byte header (two 20-byte hardware addresses, the EtherType at offset 40, two reserved bytes) is printed with -e as
 * `IPOIB, ethertype NAME (0xHHHH), length N: ` with the whole record length, -q drops the hexadecimal value, an EtherType that has no printer prints the header (without the IPOIB word when -e is
 * absent) and a hexadecimal dump, a record shorter than the header ends with ` [|ipoib]`. The two ARP packets of the capture (hardware length 20) go through the generic ARP printer of arp-print.test.ts. Measured with git stash on the sources: the two real runs and every hand-built case fall ("link-layer
 * printer" refusal).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-ipoib-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le32(value: number): number[] {
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
}

function le16(value: number): number[] {
  return [value & 255, (value >>> 8) & 255];
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(242)];
  for (const record of records) bytes.push(...le32(1_000_000), ...le32(0), ...le32(record.data.length), ...le32(record.originalLength ?? record.data.length), ...record.data);
  return Uint8Array.from(bytes);
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('IPoIB real capture of tcpdump 4.99.4', () => {
  for (const entry of real[0].runs) {
    it(`prints ipoib.pcap${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(real[0].hex), entry.flags)).toEqual(entry.texts);
    });
  }
});


const ipv4 = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const record = (etherType: number, payload: number[]): number[] => [...new Array(40).fill(0xaa), etherType >> 8, etherType & 255, 0, 0, ...payload];

describe('IPoIB records, built from print-ipoib.c', () => {
  it('hand-built: -e prints IPOIB, the EtherType and the whole record length before an IPv4 datagram', async () => {
    const data = record(0x0800, ipv4);
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`IPOIB, ethertype IPv4 (0x0800), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -q -e keeps the EtherType name and drops its hexadecimal value', async () => {
    const data = record(0x0800, ipv4);
    expect((await run(savefile([{ data }]), '-q -e')).at(-1)).toBe(`IPOIB, ethertype IPv4, length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: an EtherType without a printer prints the header without the IPOIB word, then the data', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '')).slice(-2)).toEqual(['', ', ethertype Unknown (0x2000), length 48: '].slice(1).concat(['\t0x0000:  0102 0304                                ....']));
  });

  it('hand-built: with -e the unknown EtherType keeps the IPOIB word', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '-e')).slice(-2)[0]).toBe('IPOIB, ethertype Unknown (0x2000), length 48: ');
  });

  it('hand-built: a record shorter than the 44-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: new Array(30).fill(0), originalLength: 100 }]), '')).at(-1)).toBe(' [|ipoib]');
  });
});
