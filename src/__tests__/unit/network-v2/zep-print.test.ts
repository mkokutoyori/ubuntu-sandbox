/**
 * print-zep.c at tcpdump 4.99.4 (ZigBee Encapsulation Protocol, UDP port 17754), which hands its inner frame to the IEEE 802.15.4 printer. The tests tree holds no capture of ZEP, so every
 * datagram is built from the header layouts of print-zep.c and says so in its name. Kept from the C: `ZEP` then `v<version> `, the version 1 header of 16 bytes, the version 2 ACK of 8
 * bytes and the version 2 data header of 32 bytes (type, channel, device, CRC or LQI, the NTP timestamp with its fraction in parts per billion, the sequence number, the inner length), the
 * inner frame on a new line after a tab and printed by the 802.15.4 printer, the bytes after a frame the 802.15.4 printer accepted skipped, and the rest dumped otherwise; a preamble other
 * than `EX` or a header shorter than its version needs is ` (invalid)`. The date printed after a non-zero timestamp is in the machine's time zone and is not exercised here. Measured with git
 * stash on the sources: all the cases fall (port 17754 was not decoded).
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


const be = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * (width - 1 - index))) & 255);
const datagram = (payload: number[]): number[] => {
  const udpLength = 8 + payload.length;
  const total = 20 + udpLength;
  return [
    2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x08, 0x00,
    0x45, 0, ...be(total, 2), 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2,
    ...be(1234, 2), ...be(17754, 2), ...be(udpLength, 2), 0, 0, ...payload,
  ];
};
const inner = [0x41, 0x88, 0x07, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01];
const header2 = (fraction: number, innerLength: number): number[] => [
  0x45, 0x58, 2, 1, 11, 0, 1, 0, 255, 0, 0, 0, 0, ...be(fraction, 4), 0, 0, 0, 1, ...new Array(10).fill(0), innerLength,
];
const PREFIX = 'IP 10.0.0.1.1234 > 10.0.0.2.17754: ';

describe('ZEP datagrams, built from print-zep.c', () => {
  it('hand-built: a version 2 data header and its inner 802.15.4 frame', async () => {
    const lines = await run(savefile([{ data: datagram([...header2(0, inner.length), ...inner]) }]), '');
    expect(lines).toEqual([`${PREFIX}ZEPv2 Type 1, Channel ID 11, Device ID 0x0001, LQI 255, 0.000000000, seq# = 1, inner len = 9`, '\tIEEE 802.15.4 Data packet v0 1234:abcd < -:0102 ']);
  });

  it('hand-built: the fraction of the timestamp is in parts per billion', async () => {
    const lines = await run(savefile([{ data: datagram([...header2(0x80000000, 0)]) }]), '');
    expect(lines.at(-1)).toBe(`${PREFIX}ZEPv2 Type 1, Channel ID 11, Device ID 0x0001, LQI 255, 0.500000000, seq# = 1, inner len = 0`);
  });

  it('hand-built: bytes after an inner frame the printer accepted are skipped, otherwise they are dumped', async () => {
    const accepted = await run(savefile([{ data: datagram([...header2(0, inner.length), ...inner, 0xee, 0xff]) }]), '');
    expect(accepted).toHaveLength(2);
    const refused = await run(savefile([{ data: datagram([...header2(0, 2), 0x04, 0x00, 0x01, 0x02]) }]), '');
    expect(refused.at(-1)).toContain('0x0000:  0400 0102');
  });

  it('hand-built: a version 2 ACK carries only a sequence number', async () => {
    expect((await run(savefile([{ data: datagram([0x45, 0x58, 2, 2, 0, 0, 0, 7]) }]), '')).at(-1)).toBe(`${PREFIX}ZEPv2 ACK, seq# = 7`);
  });

  it('hand-built: a version 1 header prints CRC when the mode byte is set and the LQI otherwise', async () => {
    const v1 = (mode: number): number[] => [0x45, 0x58, 1, 5, 0, 2, mode, 77, ...new Array(7).fill(0), 0];
    expect((await run(savefile([{ data: datagram(v1(1)) }]), '')).at(-1)).toBe(`${PREFIX}ZEPv1 Channel ID 5, Device ID 0x0002, CRC, inner len = 0`);
    expect((await run(savefile([{ data: datagram(v1(0)) }]), '')).at(-1)).toBe(`${PREFIX}ZEPv1 Channel ID 5, Device ID 0x0002, LQI 77, inner len = 0`);
  });

  it('hand-built: a wrong preamble or a short header is invalid', async () => {
    expect((await run(savefile([{ data: datagram([0x41, 0x42, 2, 1]) }]), '')).at(-1)).toBe(`${PREFIX}ZEP [Preamble Code: AB] (invalid)`);
    expect((await run(savefile([{ data: datagram([0x45, 0x58, 1, 5]) }]), '')).at(-1)).toBe(`${PREFIX}ZEPv1  (invalid)`);
    expect((await run(savefile([{ data: datagram([0x45, 0x58, 2, 1, 11]) }]), '')).at(-1)).toBe(`${PREFIX}ZEPv2  (invalid)`);
  });
});
