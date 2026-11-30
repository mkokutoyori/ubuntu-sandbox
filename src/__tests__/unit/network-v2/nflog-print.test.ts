/**
 * print-nflog.c at tcpdump 4.99.4 (LINKTYPE_NFLOG, 239) read through `tcpdump -r`. Real capture of the tests tree: nflog.pcap read with -e (four DNS answers from a Linux netfilter
 * log, TLV header, resource ID and family printed), the fixture holds the file itself and the text of nflog-e.out. Records are built from the structures and format strings of
 * print-nflog.c for the cases the capture does not reach and say so in their names: the NFLOG header is big-endian, the TLVs are in host (little-endian) order, the family is
 * IPv4 (2) or IPv6 (10 on Linux), an unknown family prints the header (with the length of what follows when -e is absent) and a hexadecimal dump, a version other than 0
 * prints `version N (unknown)` only, a record shorter than the header or a TLV that is too small or cut ends with ` [|nflog]`. Measured with git stash on the sources: the real capture
 * and the nine hand-built cases all fall ("link-layer printer" refusal): ten of ten.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-nflog-vectors-4.99.4.json', import.meta.url), 'utf8')) as {
  hex: string; runs: { flags: string; texts: string[] }[];
};

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le32(value: number): number[] {
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
}

function le16(value: number): number[] {
  return [value & 255, (value >>> 8) & 255];
}

function savefile(linkType: number, records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(linkType)];
  for (const record of records) bytes.push(...le32(1_000_000), ...le32(0), ...le32(record.data.length), ...le32(record.originalLength ?? record.data.length), ...record.data);
  return Uint8Array.from(bytes);
}

function tlv(type: number, value: number[]): number[] {
  const size = 4 + value.length;
  const padded = [...value, ...new Array((4 - (size % 4)) % 4).fill(0)];
  return [...le16(size), ...le16(type), ...padded];
}

const ipv4Payload = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '').map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('NFLOG real capture of tcpdump 4.99.4', () => {
  it('prints the four records of nflog.pcap with -e like the real tool', async () => {
    const lines = await run(bytesOf(real.hex), '-e');
    expect(lines.filter((line) => !line.startsWith('reading from file'))).toEqual(real.runs[0].texts);
  });
});

describe('NFLOG records, built from print-nflog.c', () => {
  const packet = (family: number, resource: number, payload: number[], extra: number[] = []): number[] => [family, 0, 0, resource, ...extra, ...tlv(9, payload)];

  it('hand-built: without -e only the inner IPv4 datagram is printed', async () => {
    const lines = await run(savefile(239, [{ data: packet(2, 7, ipv4Payload) }]), '');
    expect(lines.at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e prefixes the version, the resource ID, the family and the whole record length', async () => {
    const data = packet(2, 7, ipv4Payload);
    const lines = await run(savefile(239, [{ data }]), '-e');
    expect(lines.at(-1)).toBe(`version 0, resource ID 7, family IPv4 (2), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: -q -e names the family alone', async () => {
    const data = packet(2, 7, ipv4Payload);
    const lines = await run(savefile(239, [{ data }]), '-q -e');
    expect(lines.at(-1)).toBe(`version 0, resource ID 7, IPv4, length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: TLVs that precede the payload are skipped', async () => {
    const data = packet(2, 7, ipv4Payload, [...tlv(1, [8, 0, 3, 0]), ...tlv(10, [0x61, 0x62, 0x63, 0])]);
    const lines = await run(savefile(239, [{ data }]), '');
    expect(lines.at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: an unknown family prints the header with the length of the payload plus four, then the data', async () => {
    const data = packet(3, 7, [0xaa, 0xbb, 0xcc, 0xdd]);
    const lines = await run(savefile(239, [{ data }]), '');
    expect(lines.slice(-2)).toEqual(['version 0, resource ID 7, family Unknown (3), length 8: ', '\t0x0000:  aabb ccdd                                ....']);
  });

  it('hand-built: with -e the unknown family keeps the whole record length', async () => {
    const data = packet(3, 7, [0xaa, 0xbb, 0xcc, 0xdd]);
    const lines = await run(savefile(239, [{ data }]), '-e');
    expect(lines.slice(-2)[0]).toBe('version 0, resource ID 7, family Unknown (3), length 12: ');
  });

  it('hand-built: a version other than 0 prints only the version', async () => {
    const lines = await run(savefile(239, [{ data: [2, 1, 0, 7, ...tlv(9, ipv4Payload)] }]), '-e');
    expect(lines.at(-1)).toBe('version 1 (unknown)');
  });

  it('hand-built: a record shorter than the NFLOG header is the truncation mark', async () => {
    const lines = await run(savefile(239, [{ data: [2, 0], originalLength: 40 }]), '-e');
    expect(lines.at(-1)).toBe(' [|nflog]');
  });

  it('hand-built: a TLV smaller than its own header is the truncation mark after the -e header', async () => {
    const lines = await run(savefile(239, [{ data: [2, 0, 0, 7, 0, 0, 1, 0, 0, 0, 0, 0] }]), '-e');
    expect(lines.at(-1)).toBe('version 0, resource ID 7, family IPv4 (2), length 12:  [|nflog]');
  });
});
