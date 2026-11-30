/**
 * print-arista.c at tcpdump 4.99.4 (Arista TapAgg timestamp header, EtherType 0xd28b) with the ARISTA branch of ether_common_print in print-ether.c, read through `tcpdump -r`. Real capture of
 * the tests tree: arista_ether.pcap read three ways (default, -e and -e -v; three records each, an IPv4 payload, one behind an 802.1Q tag and one behind an MPLS label), the fixture holds the file
 * and the texts of the three .out files. Records are built from the structures and format strings of print-arista.c for the cases the capture does not reach and say so in their names. Kept from
 * the C: the header (`ethertype Arista Vendor Specific Protocol (0xd28b), length N: SubType ...`) is printed even without -e, N is the length of the whole record, the 64-bit timestamp is printed as
 * a UTC date with nanoseconds and the 48-bit one as seconds.nanoseconds, then processing goes on with the type field that follows; an unknown subtype or timestamp format prints what was read so
 * far and the data in hexadecimal (the header is printed a second time with the addresses when -e is absent), a header cut inside the timestamp ends with ` [|arista]`. Measured with git stash on
 * the sources: all ten cases fall. The captures also carry an IPv4 protocol (63) that has no printer: print-ip-demux.c writes ` ip-proto-63 62` (the number, then the payload length) where this printer used to write `length 62`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-arista-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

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
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(1)];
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

describe('Arista real capture of tcpdump 4.99.4', () => {
  for (const entry of real[0].runs) {
    it(`prints arista_ether.pcap${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(real[0].hex), entry.flags)).toEqual(entry.texts.flatMap((text) => text.split('\n')));
    });
  }
});



const mac = [0, 0x11, 0x22, 0x33, 0x44, 0x55];
const peer = [0, 0, 0, 0, 0, 1];
const udp = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const record = (header: number[], payload: number[] = udp): number[] => [...peer, ...mac, 0xd2, 0x8b, ...header, 0x08, 0x00, ...payload];
const stamp64 = (timescale: number, seconds: number, nanoseconds: number): number[] => [0, 1, timescale, 0x10, ...word(seconds), ...word(nanoseconds)];

describe('Arista timestamp headers, built from print-arista.c', () => {
  it('hand-built: a 64-bit UTC timestamp is a date with nine digits of nanoseconds, printed even without -e', async () => {
    const lines = await run(savefile([{ data: record(stamp64(1, 1559162199, 944724424)) }]), '');
    expect(lines.at(-1)).toBe('ethertype Arista Vendor Specific Protocol (0xd28b), length 56: SubType Timestamp (0x0001), Timescale UTC (1), Format 64-bit (1), HwInfo R/R2 (0), Timestamp 2019-05-29 20:36:39.944724424: IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: a 48-bit timestamp is seconds, a dot and nine digits, with the nanosecond overflow carried', async () => {
    const header = [0, 1, 0, 0x20, 0, 5, ...word(2_500_000_000)];
    const lines = await run(savefile([{ data: record(header) }]), '');
    expect(lines.at(-1)).toContain('Format 48-bit (2), HwInfo R/R2 (0), Timestamp 7.500000000: IP 10.0.0.1.1234');
  });

  it('hand-built: -q drops the word ethertype and the hexadecimal value', async () => {
    const lines = await run(savefile([{ data: record(stamp64(0, 1, 2)) }]), '-q');
    expect(lines.at(-1)).toMatch(/^Arista Vendor Specific Protocol, length 56: SubType Timestamp/);
  });

  it('hand-built: with -e the addresses come first and the inner EtherType follows the timestamp', async () => {
    const lines = await run(savefile([{ data: record(stamp64(0, 1, 2)) }]), '-e');
    expect(lines.at(-1)).toBe('00:11:22:33:44:55 > 00:00:00:00:00:01, ethertype Arista Vendor Specific Protocol (0xd28b), length 56: SubType Timestamp (0x0001), Timescale TAI (0), Format 64-bit (1), HwInfo R/R2 (0), Timestamp 1970-01-01 00:00:01.000000002: ethertype IPv4 (0x0800), length 56: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: an unknown subtype prints it and dumps the data, repeating the header with the addresses when -e is absent', async () => {
    const lines = await run(savefile([{ data: record([0, 2, 1, 2, 3, 4]) }]), '');
    expect(lines.at(-4)).toBe('ethertype Arista Vendor Specific Protocol (0xd28b), length 50: SubType Unknown (0x0002), 00:11:22:33:44:55 > 00:00:00:00:00:01, ethertype Arista Vendor Specific Protocol (0xd28b), length 50: ');
    expect(lines.at(-3)).toBe('\t0x0000:  0002 0102 0304 0800 4500 001c 0001 0000  ........E.......');
  });

  it('hand-built: an unknown timestamp format prints the fields read so far and then the data', async () => {
    const lines = await run(savefile([{ data: record([0, 1, 0, 0x30, 9, 9, 9, 9]) }]), '-e');
    expect(lines.at(-4)).toMatch(/Format Unknown \(3\), HwInfo R\/R2 \(0\), Timestamp $/);
  });

  it('hand-built: a header cut inside the timestamp ends with the truncation mark', async () => {
    const data = [...peer, ...mac, 0xd2, 0x8b, 0, 1, 0, 0x10, 1, 2];
    expect((await run(savefile([{ data, originalLength: 80 }]), '')).at(-1)).toBe('ethertype Arista Vendor Specific Protocol (0xd28b), length 80: SubType Timestamp (0x0001), Timescale TAI (0), Format 64-bit (1), HwInfo R/R2 (0), Timestamp  [|arista]');
  });
});
