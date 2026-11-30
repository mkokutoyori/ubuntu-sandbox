/**
 * print-ap1394.c at tcpdump 4.99.4 (Apple IP over IEEE 1394, LINKTYPE_APPLE_IP_OVER_IEEE1394 138). The tests tree holds no capture of this link type, so every record is built from the
 * structure and the format strings of print-ap1394.c and says so in its name. Kept from the C: an 18-byte header (two EUI-64 addresses, destination first, then the EtherType), the header
 * text `src > dst, ethertype <name> (0x%04x), length N: ` printed first under -e and otherwise only when the EtherType has no printer (addresses as eight colon-separated octets),
 * `-q` replaces the type by its bare name or `Unknown Ethertype (0x%04x)`, the data of an unknown EtherType follows in hexadecimal and ASCII unless -x is given, a record cut inside
 * the header ends with ` [|ap1394]`. Measured with git stash on the sources: all the cases fall (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(138, 4)];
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
const destination = [0, 1, 2, 3, 4, 5, 6, 7];
const source = [0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17];
const ADDRESSES = '10:11:12:13:14:15:16:17 > 00:01:02:03:04:05:06:07';
const record = (etherType: number, payload: number[]): number[] => [...destination, ...source, etherType >> 8, etherType & 255, ...payload];

describe('Apple IEEE 1394 records, built from print-ap1394.c', () => {
  it('hand-built: without -e an IPv4 datagram is printed without a link header', async () => {
    expect((await run(savefile([{ data: record(0x0800, udp) }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e prints the two EUI-64 addresses, the EtherType and the length off the wire', async () => {
    const data = record(0x0800, udp);
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`${ADDRESSES}, ethertype IPv4 (0x0800), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: -q -e keeps the bare name', async () => {
    const data = record(0x0800, udp);
    expect((await run(savefile([{ data }]), '-q -e')).at(-1)).toBe(`${ADDRESSES}, IPv4, length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: an EtherType without a printer prints the header, then the data in hexadecimal and ASCII', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '')).slice(-2)).toEqual([`${ADDRESSES}, ethertype Unknown (0x2000), length ${data.length}: `, '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: -q gives an unknown EtherType the long name', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '-q')).slice(-2)[0]).toBe(`${ADDRESSES}, Unknown Ethertype (0x2000), length ${data.length}: `);
  });

  it('hand-built: with -e the header of an unknown EtherType is printed once', async () => {
    const lines = await run(savefile([{ data: record(0x2000, [1, 2, 3, 4]) }]), '-e');
    expect(lines.filter((line) => line.includes('ethertype Unknown'))).toHaveLength(1);
  });

  it('hand-built: a record shorter than the 18-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: new Array(10).fill(0), originalLength: 60 }]), '')).at(-1)).toBe(' [|ap1394]');
  });
});
