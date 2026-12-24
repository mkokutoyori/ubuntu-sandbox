/**
 * print-decnet.c at tcpdump 4.99.4 (decnet_print, the printer ethertype_print gives to EtherType 0x6003), read through
 * `tcpdump -r`. The tests tree of 4.99.4 holds no DECnet capture, so every record is built from the C and says so in its
 * name; the expectations are read off the printf calls of the file (the quirks kept on purpose: "src %sblksize" in the
 * init message has no space, the length checks of a control message count the pktlen that excludes the two length bytes).
 * Verification and test messages are only reachable with a pktlen of at least 6 (the C refuses a shorter pktlen first).
 * Measured with git stash on the sources: the 16 cases that print fall (EtherType 0x6003 printed nothing); the witness
 * (an IPv4 frame in the same file) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(1, 4)];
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

const ETHERNET = [0xaa, 0x00, 0x04, 0x00, 0x05, 0x04, 0xaa, 0x00, 0x04, 0x00, 0x07, 0x08, 0x60, 0x03];

function packet(payload: number[]): number[] {
  return [...ETHERNET, ...le(payload.length, 2), ...payload];
}

function shortData(nsp: number[], flags = 0x02, visits = 0): number[] {
  return [flags, 0x05, 0x04, 0x07, 0x08, visits, ...nsp];
}

const DATA = [0x60, 0xa1, 0x00, 0xb2, 0x00];
const printed = async (payload: number[], flags = ''): Promise<string> => (await run(savefile([{ data: packet(payload) }]), flags))[0];

describe('DECnet Phase IV (print-decnet.c)', () => {
  it('hand-built: a short data message names the nodes as area.node and the link numbers', async () => {
    expect(await printed(shortData([...DATA, 5, 0]))).toBe('2.7 > 1.5 13 data 178>161 seg 5 ');
  });

  it('hand-built: -v adds the hop count (visits + 1) and the route flags', async () => {
    expect(await printed(shortData([...DATA, 5, 0], 0x02 | 0x08 | 0x20, 2), '-v')).toBe('2.7 > 1.5 13 RQR IE 3 hops data 178>161 seg 5 ');
  });

  it('hand-built: an acknowledgement and an other-channel acknowledgement come before the segment number', async () => {
    expect(await printed(shortData([...DATA, 3, 0x80, 4, 0]))).toBe('2.7 > 1.5 15 data 178>161 ack 3 seg 4 ');
    expect(await printed(shortData([...DATA, 3, 0x90, 2, 0xa0, 9, 0]))).toBe('2.7 > 1.5 17 data 178>161 nak 3 oack 2 seg 9 ');
  });

  it('hand-built: an interrupt message uses ackdat and nakdat', async () => {
    expect(await printed(shortData([0x30, 0xa1, 0, 0xb2, 0, 3, 0x80, 2, 0xb0, 6, 0]))).toBe('2.7 > 1.5 17 intr ack 3 nakdat 2 seg 6 ');
  });

  it('hand-built: a link service message prints the flow control', async () => {
    expect(await printed(shortData([0x10, 0xa1, 0, 0xb2, 0, 7, 0, 0, 0, 0, 0, 0x02, 3]))).toBe('2.7 > 1.5 19 link-service 178>161 seg 7 dat seg count 3 send-data ');
    expect(await printed(shortData([0x10, 0xa1, 0, 0xb2, 0, 7, 0, 0, 0, 0, 0, 0x03, 3]))).toBe('2.7 > 1.5 19 link-service 178>161 seg 7 dat seg count 3 reserved-fcmod? 3');
    expect(await printed(shortData([0x10, 0xa1, 0, 0xb2, 0, 7, 0, 0, 0, 0, 0, 0x04, 1]))).toBe('2.7 > 1.5 19 link-service 178>161 seg 7 intr req count 1 ');
  });

  it('hand-built: data-ack, ils-ack and conn-ack', async () => {
    expect(await printed(shortData([0x04, 0xa1, 0, 0xb2, 0, 1, 0x80, 0, 0]))).toBe('2.7 > 1.5 15 data-ack 178>161 ack 1 ');
    expect(await printed(shortData([0x14, 0xa1, 0, 0xb2, 0, 1, 0x90, 0, 0]))).toBe('2.7 > 1.5 15 ils-ack 178>161 nak 1 ');
    expect(await printed(shortData([0x24, 0xa1, 0, 0xb2, 0]))).toBe('2.7 > 1.5 11 conn-ack 161');
  });

  it('hand-built: connect initiate, retransmitted connect initiate and connect confirm', async () => {
    expect(await printed(shortData([0x18, 0, 0, 1, 0, 0x05, 0x02, 0xda, 0x05]))).toBe('2.7 > 1.5 15 conn-initiate 1>0 seg ver 4.0 segsize 1498 ');
    expect(await printed(shortData([0x68, 0, 0, 1, 0, 0x09, 0x01, 0xda, 0x05]))).toBe('2.7 > 1.5 15 retrans-conn-initiate 1>0 msg ver 3.1 segsize 1498 ');
    expect(await printed(shortData([0x28, 5, 0, 1, 0, 0x01, 0x03, 0xda, 0x05, 4]))).toBe('2.7 > 1.5 16 conn-confirm 1>5 ver 4.1 segsize 1498 optlen 4 ');
  });

  it('hand-built: disconnect initiate and confirm name the reason, or number it', async () => {
    expect(await printed(shortData([0x38, 2, 0, 1, 0, 38, 0, 0]))).toBe('2.7 > 1.5 14 disconn-initiate 1>2 no response from object ');
    expect(await printed(shortData([0x38, 2, 0, 1, 0, 99, 0, 6]))).toBe('2.7 > 1.5 14 disconn-initiate 1>2 reason-99 optlen 6 ');
    expect(await printed(shortData([0x48, 2, 0, 1, 0, 42, 0]))).toBe('2.7 > 1.5 13 disconn-confirm 1>2 disconnect complete ');
  });

  it('hand-built: reserved NSP types are named with the flags in hexadecimal', async () => {
    expect(await printed(shortData([0x0c, 2, 0, 1, 0]))).toBe('2.7 > 1.5 11 reserved-type? c 1 > 2');
    expect(await printed(shortData([0x50, 2, 0, 1, 0]))).toBe('2.7 > 1.5 11 reserved-subtype? 50 1 > 2');
  });

  it('hand-built: a long header carries the node addresses and the raw visit count', async () => {
    const long = [0x06, 0, 0, 0xaa, 0, 4, 0, 0x05, 0x04, 0, 0, 0xaa, 0, 4, 0, 0x07, 0x08, 0, 5, 0, 0];
    expect(await printed([...long, ...DATA, 5, 0], '-v')).toBe('2.7 > 1.5 28 5 hops data 178>161 seg 5 ');
  });

  it('hand-built: the router hello and the endnode hello', async () => {
    const hello = [0x0b, 2, 0, 0, 0xaa, 0, 4, 0, 0x05, 0x04, 0x03, 0xda, 0x05, 64, 0, 10, 0, 0];
    expect(await printed(hello)).toBe('router-hello endnode vers 2 eco 0 ueco 0 src 1.5 blksize 1498 pri 64 hello 10');
    const endnode = [0x0d, 2, 0, 0, 0xaa, 0, 4, 0, 0x05, 0x04, 0x63, 0xda, 0x05, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0xaa, 0, 4, 0, 0x01, 0x04, 15, 0, 0, 0o252];
    expect(await printed(endnode)).toBe('endnode-hello endnode nomcast blo vers 2 eco 0 ueco 0 src 1.5 blksize 1498 rtr 1.1 hello 15 data 252');
  });

  it('hand-built: the init, verification and test messages', async () => {
    expect(await printed([0x01, 0x05, 0x04, 0x02, 0xda, 0x05, 2, 0, 0, 15, 0, 0])).toBe('init l1rout src 1.5blksize 1498 vers 2 eco 0 ueco 0 hello 15');
    expect(await printed([0x03, 0x05, 0x04, 0o17, 0, 0])).toBe('verification src 1.5 fcnval 17');
    expect(await printed([0x05, 0x05, 0x04, 0o252, 0, 0])).toBe('test src 1.5 data 252');
  });

  it('hand-built: the routing messages print the id and area ranges, and stop at the checksum', async () => {
    expect(await printed([0x07, 0x05, 0x04, 0, 2, 0, 10, 0, 0x05, 0x0c, 0, 0])).toBe('lev-1-routing src 1.5 {ids 10-12 cost 5 hops 3} ');
    expect(await printed([0x09, 0x05, 0x04, 0, 1, 0, 3, 0, 0x07, 0x04, 0, 0])).toBe('lev-2-routing src 1.5 {areas 3-4 cost 7 hops 1} ');
  });

  it('hand-built: a future version is dumped and a pad is skipped, -v naming it', async () => {
    const future = (await run(savefile([{ data: packet([0x42, 1, 2, 3, 4, 5]).map((byte, index) => (index === 14 ? 6 : byte)) }]), '')).join('\n');
    expect(future).toContain('future-version-decnet');
    expect(future).toContain('0x0000:');
    expect(await printed([0x83, 0xaa, 0xaa, ...shortData([...DATA, 5, 0])].map((byte, index) => (index === 0 ? 0x83 : byte)), '-v')).toBe('[pad:3] 2.7 > 1.5 16 1 hops data 178>161 seg 5 ');
  });

  it('hand-built: lengths that do not hold together are invalid', async () => {
    expect((await run(savefile([{ data: [...ETHERNET, 1, 2, 3] }]), ''))[0]).toBe(' (length 3 < 6) (invalid)');
    expect((await run(savefile([{ data: [...ETHERNET, 0xff, 0, 2, 5, 4, 7, 8, 0] }]), ''))[0]).toBe(' (pktlen 255 > 8) (invalid)');
    expect((await run(savefile([{ data: [...ETHERNET, 3, 0, 2, 5, 4, 7, 8, 0] }]), ''))[0]).toBe(' (pktlen 3 < 6) (invalid)');
    expect(await printed(shortData([1, 2]))).toBe('2.7 > 1.5 8  (nsplen 2 < 5) (invalid)');
  });

  it('hand-built: a record cut inside the NSP header is flagged truncated', async () => {
    const full = packet(shortData([...DATA, 5, 0]));
    const output = await run(savefile([{ data: full.slice(0, 14 + 2 + 6 + 5 + 1), originalLength: full.length }]), '');
    expect(output[0]).toBe('2.7 > 1.5 13 data 178>161  [|decnet]');
  });

  it('witness: an IPv4 frame in the same file still prints as IP', async () => {
    const ipv4 = [...ETHERNET.slice(0, 12), 0x08, 0x00, 0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
    expect((await run(savefile([{ data: ipv4 }]), ''))[0]).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });
});
