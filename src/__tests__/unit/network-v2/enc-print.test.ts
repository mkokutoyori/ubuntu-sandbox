/**
 * print-enc.c at tcpdump 4.99.4 (OpenBSD enc, LINKTYPE_ENC 109). The tests tree holds no capture of this link type, so every record is built from the structure and the format strings of
 * print-enc.c and says so in its name. Kept from the C: a 12-byte header (address family, SPI always big-endian, flags), the family and the flags are byte-swapped together when any of the
 * upper 16 bits of the family is set, `(unprotected): ` for no flag and `(authentic,confidential): ` otherwise (a flag the C does not name leaves the opening parenthesis alone), then
 * `SPI 0x%08x: ` before the IPv4 or IPv6 datagram, even with -e (which only removes the `IP ` label of the datagram); any other family prints that text and nothing more; a record cut inside the header ends with ` [|enc]`. Measured with
 * git stash on the sources: all the cases fall (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(109, 4)];
  for (const record of records) bytes.push(...le(1, 4), ...le(0, 4), ...le(record.data.length, 4), ...le(record.originalLength ?? record.data.length, 4), ...record.data);
  return Uint8Array.from(bytes);
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

const udp = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const udp6 = [0x60, 0, 0, 0, 0, 8, 17, 64, ...new Array(15).fill(0), 1, ...new Array(15).fill(0), 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const be = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const record = (family: number, spi: number, flags: number, payload: number[]): number[] => [...be(family), ...be(spi), ...be(flags), ...payload];
const IP = 'IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';

describe('OpenBSD enc records, built from print-enc.c', () => {
  it('hand-built: no flag is unprotected and the SPI has eight hexadecimal digits', async () => {
    expect((await run(savefile([{ data: record(2, 0x1234, 0, udp) }]), '')).at(-1)).toBe(`(unprotected): SPI 0x00001234: ${IP}`);
  });

  it('hand-built: the authentication flag alone closes the parenthesis', async () => {
    expect((await run(savefile([{ data: record(2, 0xabcdef01, 0x0800, udp) }]), '')).at(-1)).toBe(`(authentic): SPI 0xabcdef01: ${IP}`);
  });

  it('hand-built: both flags are separated by a comma', async () => {
    expect((await run(savefile([{ data: record(2, 1, 0x0c00, udp) }]), '')).at(-1)).toBe(`(authentic,confidential): SPI 0x00000001: ${IP}`);
  });

  it('hand-built: a flag the printer does not name leaves the parenthesis open', async () => {
    expect((await run(savefile([{ data: record(2, 1, 0x0001, udp) }]), '')).at(-1)).toBe(`(SPI 0x00000001: ${IP}`);
  });

  it('hand-built: -e only drops the IP label of the datagram, as ip_print does when a link header was asked for', async () => {
    expect((await run(savefile([{ data: record(2, 1, 0x0400, udp) }]), '-e')).at(-1)).toBe('(confidential): SPI 0x00000001: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: a family stored little-endian is byte-swapped with the flags, the SPI stays big-endian', async () => {
    const swappedHeader = [2, 0, 0, 0, 0, 0, 0x12, 0x34, 0, 0x08, 0, 0];
    expect((await run(savefile([{ data: [...swappedHeader, ...udp] }]), '')).at(-1)).toBe(`(authentic): SPI 0x00001234: ${IP}`);
  });

  it('hand-built: families 24, 28 and 30 are IPv6', async () => {
    for (const family of [24, 28, 30]) {
      const line = (await run(savefile([{ data: record(family, 1, 0, udp6) }]), '')).at(-1)!;
      expect(line.startsWith('(unprotected): SPI 0x00000001: IP6 ')).toBe(true);
    }
  });

  it('hand-built: another family prints the text of the header and nothing else', async () => {
    expect((await run(savefile([{ data: record(99, 7, 0, [1, 2, 3, 4]) }]), '')).at(-1)).toBe('(unprotected): SPI 0x00000007: ');
  });

  it('hand-built: a record shorter than the 12-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: [0, 0, 0, 2, 0, 0], originalLength: 60 }]), '')).at(-1)).toBe(' [|enc]');
  });
});
