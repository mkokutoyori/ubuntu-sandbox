/**
 * print-realtek.c at tcpdump 4.99.4 (Realtek protocols, EtherType 0x8899), read through `tcpdump -r`. The tests tree holds no capture of these protocols, so every record is built from the
 * structures and format strings of print-realtek.c and says so in its name. Kept from the C: the Ethernet addresses are printed first as `src > dst, ` (a second time under -e), then the
 * protocol byte decides: RRCP (query or reply, hello, get or set with the little-endian address and data, the big-endian authentication key, the uplink details of a hello reply with the
 * odd ` ,chip_id=` spacing, the cookie halves swapped), REP, RLDP (0x03 and 0x23), the three DSA tags by their high nibble, `unknown type` otherwise; a record without the protocol byte is
 * ` [|rtl]` and one cut inside an RRCP packet ` [|rrcp]`. Measured with git stash on the sources: all the cases fall (EtherType 0x8899 was not decoded).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';


function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link = 1): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4)];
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


const frame = (payload: number[]): number[] => [0, 1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 0x88, 0x99, ...payload];
const PREFIX = '00:06:07:08:09:0a > 00:01:02:03:04:05, ';

describe('Realtek records, built from print-realtek.c', () => {
  it('hand-built: a hello reply carries the uplink port, the uplink MAC, the vendor and the chip', async () => {
    const data = frame([0x01, 0x80, 0x23, 0x79, 2, 3, 0, 0x11, 0x22, 0x33, 0x44, 0x55, 0x83, 0x06, 0x00, 0x11, 0x22, 0x33]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe(`${PREFIX}RRCP reply: hello, auth=0x2379 downlink_port=2, uplink_port=3, uplink_mac=00:11:22:33:44:55, vendor_id=00112233 ,chip_id=8306 `);
  });

  it('hand-built: a get query has a little-endian address and data and its two cookie halves swapped', async () => {
    const data = frame([0x01, 0x01, 0x23, 0x79, 0x02, 0x01, 0x78, 0x56, 0x34, 0x12, 0x11, 0x22, 0x33, 0x44, 0xaa, 0xbb, 0xcc, 0xdd]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe(`${PREFIX}RRCP query: get addr=0x0102, data=0x12345678, auth=0x2379, cookie=0xaabbccdd11223344 `);
  });

  it('hand-built: an unknown RRCP opcode keeps its number', async () => {
    const data = frame([0x01, 0x05, 0x23, 0x79]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe(`${PREFIX}RRCP query: unknown opcode (0x05), auth=0x2379`);
  });

  it('hand-built: REP, RLDP in its two forms and the DSA tags are named by the protocol byte', async () => {
    const texts: [number, string][] = [
      [0x02, 'REP'], [0x03, 'RLDP'], [0x23, 'RLDP'], [0x04, 'Realtek 8-byte DSA tag'], [0x9a, 'Realtek RTL8306 4-byte DSA tag'],
      [0xa5, 'Realtek RTL8366RB 4-byte DSA tag'], [0x55, 'Realtek unknown type 0x55'],
    ];
    for (const [protocol, text] of texts) expect((await run(savefile([{ data: frame([protocol, 0, 0, 0]) }]), '')).at(-1)).toBe(`${PREFIX}${text}`);
  });

  it('hand-built: -e prints the addresses a second time, as the C does', async () => {
    const lines = await run(savefile([{ data: frame([0x02, 0, 0, 0]) }]), '-e');
    expect(lines.at(-1)).toBe(`00:06:07:08:09:0a > 00:01:02:03:04:05, ethertype Realtek protocols (0x8899), length 18: ${PREFIX}REP`);
  });

  it('hand-built: a record without the protocol byte and one cut inside RRCP are cut', async () => {
    expect((await run(savefile([{ data: frame([]) }]), '')).at(-1)).toBe(`${PREFIX} [|rtl]`);
    expect((await run(savefile([{ data: frame([0x01, 0x01, 0x23]) }]), '')).at(-1)).toBe(`${PREFIX}RRCP query: get [|rrcp]`);
  });
});
