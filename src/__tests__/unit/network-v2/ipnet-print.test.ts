/**
 * print-ipnet.c at tcpdump 4.99.4 (Solaris ipnet, LINKTYPE_IPNET 226). The tests tree holds no capture of this link type, so every record is built from the structure and the format
 * strings of print-ipnet.c and says so in its name. Kept from the C: a 24-byte header (version, family, hook type, packet length, interface indexes, source and destination zones),
 * family 2 and 26 hand the datagram to the IPv4 and IPv6 printers, `-e` prints `zsrc > zdst, family IPv4 (2), length N: ` (`-q` keeps the bare name, or `Unknown Ethertype (0x%04x)`),
 * any other family prints that header once and dumps the data in hexadecimal and ASCII unless -x is given, a record cut inside the header ends with ` [|ipnet]`. Measured with git stash
 * on the sources: all the cases fall (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(226, 4)];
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
const record = (family: number, payload: number[]): number[] => [2, family, 0, 0, ...le(payload.length, 4), ...le(1, 4), ...le(1, 4), 0, 0, 0, 7, 0, 0, 0, 9, ...payload];

describe('Solaris ipnet records, built from print-ipnet.c', () => {
  it('hand-built: without -e an IPv4 datagram is printed without a link header', async () => {
    expect((await run(savefile([{ data: record(2, udp) }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e prints the zones, the family and the length off the wire before the datagram', async () => {
    const data = record(2, udp);
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`7 > 9, family IPv4 (2), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: -q -e keeps the bare family name', async () => {
    const data = record(2, udp);
    expect((await run(savefile([{ data }]), '-q -e')).at(-1)).toBe(`7 > 9, IPv4, length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: family 26 is IPv6', async () => {
    const data = record(26, udp6);
    const line = (await run(savefile([{ data }]), '-e')).at(-1)!;
    expect(line.startsWith(`7 > 9, family IPv6 (26), length ${data.length}: `)).toBe(true);
    expect(line).toContain('UDP');
  });

  it('hand-built: another family prints the header once and the data in hexadecimal and ASCII', async () => {
    const data = record(5, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '')).slice(-2)).toEqual([`7 > 9, family Unknown (5), length ${data.length}: `, '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: -q gives an unknown family the long name Unknown Ethertype', async () => {
    const data = record(5, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '-q')).slice(-2)[0]).toBe(`7 > 9, Unknown Ethertype (0x0005), length ${data.length}: `);
  });

  it('hand-built: a record shorter than the 24-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: new Array(10).fill(0), originalLength: 60 }]), '')).at(-1)).toBe(' [|ipnet]');
  });
});
