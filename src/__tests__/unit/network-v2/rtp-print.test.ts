/**
 * rtp_print, rtcp_print and vat_print of print-udp.c at tcpdump 4.99.4, reached by `-T rtp`, `-T rtcp` and `-T vat` (forced decoding of a UDP payload). The tests tree holds two captures that
 * reach rtp_print (rtp-seg-fault-1 and -2, replayed by pcapng-read.test.ts); the cases here are built from the C and say so in their names. Kept from the C: the RTP version is read
 * from the top two bits (1 is the draft v1), a datagram under 8 bytes or a v2 one under 12 is `udp/rtp, length N < 8|12`, the line `udp/rtp <data> c<payload type> <+ for an option or extension><* for the
 * marker> <sequence> <timestamp>` and under -v the SSRC, the option and extension walks that end in ` !opt` or ` !ext`; RTCP prints one entry per packet of the compound datagram (`sr`, `rr`,
 * `sdes`, `bye`, `type-0x..`) with the NTP time of a sender report to two decimals, `[len]` when the length disagrees with the report count, and each report block (`l`, `s`, `j`, `@last+delay`);
 * VAT tells `udp/vt` from `udp/vat` by the mask 0xf060. Measured with git stash on the sources: all the cases fall (-T rtp, -T rtcp and -T vat were refused).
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
  return [
    2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x08, 0x00,
    0x45, 0, ...be(20 + udpLength, 2), 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2,
    ...be(1234, 2), ...be(5678, 2), ...be(udpLength, 2), 0, 0, ...payload,
  ];
};
const FLOW = 'IP 10.0.0.1.1234 > 10.0.0.2.5678: ';
const VERBOSE_FLOW = '10.0.0.1.1234 > 10.0.0.2.5678: ';
const one = async (payload: number[], flags: string): Promise<string> => (await run(savefile([{ data: datagram(payload) }]), flags)).at(-1)!.trim();

describe('RTP, RTCP and VAT forced by -T, built from print-udp.c', () => {
  it('hand-built: an RTP version 2 packet with the marker bit', async () => {
    expect(await one([...be(0x80881234, 4), ...be(160, 4), ...be(0xdeadbeef, 4), 1, 2, 3, 4], '-T rtp')).toBe(`${FLOW}udp/rtp 4 c8 * 4660 160`);
  });

  it('hand-built: -v adds the SSRC', async () => {
    expect(await one([...be(0x80081234, 4), ...be(160, 4), ...be(0xdeadbeef, 4), 1, 2, 3, 4], '-v -T rtp')).toBe(`${VERBOSE_FLOW}udp/rtp 4 c8  4660 160 3735928559`);
  });

  it('hand-built: an extension with -v is walked, a too long one is reported', async () => {
    const extension = [...be(0x90081234, 4), ...be(160, 4), ...be(1, 4), ...be(0x00000001, 4), ...be(0, 4), 9, 9, 9, 9];
    expect(await one(extension, '-v -T rtp')).toBe(`${VERBOSE_FLOW}udp/rtp 12 c8 + 4660 160 1`);
    const tooLong = [...be(0x90081234, 4), ...be(160, 4), ...be(1, 4), ...be(0x0000ffff, 4)];
    expect(await one(tooLong, '-v -T rtp')).toBe(`${VERBOSE_FLOW}udp/rtp 4 c8 + 4660 160 1 !ext`);
  });

  it('hand-built: version 1 is read from the top bits', async () => {
    expect(await one([...be(0x40081234, 4), ...be(160, 4), 1, 2, 3, 4], '-T rtp')).toBe(`${FLOW}udp/rtpv1 4 c8  4660 160`);
  });

  it('hand-built: datagrams that are too short for their version', async () => {
    expect(await one([1, 2, 3], '-T rtp')).toBe(`${FLOW}udp/rtp, length 3 < 8`);
    expect(await one([...be(0x80081234, 4), ...be(160, 4), 1], '-T rtp')).toBe(`${FLOW}udp/rtp, length 9 < 12`);
  });

  it('hand-built: an RTCP sender report prints its NTP time to two decimals', async () => {
    const report = [0x80, 200, ...be(6, 2), ...be(0xdeadbeef, 4), ...be(3600, 4), ...be(0x80000000, 4), ...be(1000, 4), ...be(10, 4), ...be(2000, 4)];
    expect(await one(report, '-T rtcp')).toBe(`${FLOW} sr @3600.50 1000 10p 2000b`);
    expect(await one(report, '-v -T rtcp')).toBe(`${VERBOSE_FLOW} sr 3735928559 @3600.50 1000 10p 2000b`);
  });

  it('hand-built: a receiver report prints its report block', async () => {
    const report = [0x81, 201, ...be(7, 2), ...be(0xdeadbeef, 4), ...be(1, 4), ...be(0x01000005, 4), ...be(100, 4), ...be(3, 4), ...be(65536, 4), ...be(32768, 4)];
    expect(await one(report, '-T rtcp')).toBe(`${FLOW} rr 5l 100s 3j @1.00+0.50`);
  });

  it('hand-built: a length that disagrees with the count is shown in brackets, an unknown type by its number', async () => {
    expect(await one([0x80, 201, ...be(3, 2), ...be(0, 4)], '-T rtcp')).toBe(`${FLOW} rr [16]`);
    expect(await one([0x80, 0xcc, ...be(1, 2), ...be(0, 4)], '-T rtcp')).toBe(`${FLOW} type-0xcc 8`);
  });

  it('hand-built: a compound datagram prints one entry per packet and a cut report ends with the mark', async () => {
    const sdes = [0x80, 202, ...be(1, 2), ...be(0, 4)];
    const bye = [0x80, 203, ...be(1, 2), ...be(0, 4)];
    expect(await one([...sdes, ...bye], '-T rtcp')).toBe(`${FLOW} sdes 8 bye 8`);
    expect(await one([0x80, 200, ...be(6, 2), ...be(0, 4), 1, 2], '-T rtcp')).toBe(`${FLOW} sr [|rtcp]`);
  });

  it('hand-built: VAT tells vt from vat by the mask 0xf060', async () => {
    expect(await one([0x00, 0x00, 0x00, 0x07, ...be(100, 4), 1, 2, 3, 4], '-T vat')).toBe(`${FLOW}udp/vat 4 c7 100`);
    expect(await one([0x00, 0x40, 0x00, 0x07, ...be(100, 4)], '-T vat')).toBe(`${FLOW}udp/vt 8 64 / 0`);
    expect(await one([0x00], '-T vat')).toBe(`${FLOW}udp/va/vat, length 1 < 2`);
  });
});
