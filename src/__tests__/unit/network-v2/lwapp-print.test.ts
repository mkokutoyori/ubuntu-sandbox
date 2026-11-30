/**
 * print-lwapp.c at tcpdump 4.99.4 (Light Weight Access Point Protocol, UDP ports 12222 for data and 12223 for control, RFC 5412) read through `tcpdump -r`. The tests tree holds no capture
 * of LWAPP, so every datagram is built from the structures and format strings of print-lwapp.c and says so in its name. Kept from the C: a datagram to port 12223 is a control frame that
 * starts with the six-byte AP identity, one from port 12223 a control frame without it, any other use of port 12222 a data frame; a version other than 0 is not supported; without -v only
 * the version, the frame kind, the flags (bit tokens, `none` when empty) and the datagram length; with -v the radio and fragment identifiers and the length of the transport header (two
 * spaces after `Radio-id` and `Frag-id` in data frames, one in control frames), the AP identity, each message with its name, sequence number, length and session, `Msg goes past end of
 * PDU` when the declared length overruns, and the payload of a data frame in hexadecimal; a read past the capture ends in ` [|lwapp_control]` or ` [|lwapp_data]`. Measured with git stash
 * on the sources: all the cases fall (ports 12222 and 12223 were not decoded).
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
const datagram = (sourcePort: number, destinationPort: number, payload: number[]): number[] => {
  const udpLength = 8 + payload.length;
  return [
    2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x08, 0x00,
    0x45, 0, ...be(20 + udpLength, 2), 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2,
    ...be(sourcePort, 2), ...be(destinationPort, 2), ...be(udpLength, 2), 0, 0, ...payload,
  ];
};
const transport = (version: number, fragment: number, length: number): number[] => [version, fragment, ...be(length, 2), 0, 0];
const message = (type: number, sequence: number, data: number[]): number[] => [type, sequence, ...be(data.length, 2), 0xde, 0xad, 0xbe, 0xef, ...data];
const PREFIX_DATA = 'IP 10.0.0.1.1234 > 10.0.0.2.12222: ';
const IDENTITY = [0, 1, 2, 3, 4, 5];
const afterIpLine = (lines: string[]): string[] => lines.slice(1).map((line) => line.replace(/^ {4}/, ''));
const DATA_FLOW = '10.0.0.1.1234 > 10.0.0.2.12222: ';
const CONTROL_FLOW = '10.0.0.1.1234 > 10.0.0.2.12223: ';

describe('LWAPP datagrams, built from print-lwapp.c', () => {
  it('hand-built: a data frame without -v prints the version, the kind, the flags and the datagram length', async () => {
    const payload = [...transport(0x00, 0, 10), 1, 2, 3, 4];
    expect((await run(savefile([{ data: datagram(1234, 12222, payload) }]), '')).at(-1)).toBe(`${PREFIX_DATA}LWAPPv0, Data frame, Flags [none], length 10`);
  });

  it('hand-built: a data frame with -v names the radio, the flags, the fragment and dumps the payload', async () => {
    const payload = [...transport(0x0b, 7, 10), 1, 2, 3, 4];
    expect(afterIpLine(await run(savefile([{ data: datagram(1234, 12222, payload) }]), '-v'))).toEqual([
      `${DATA_FLOW}LWAPPv0, Data frame, Radio-id  1, Flags [Last Fragment Bit, Fragment Bit], Frag-id  7, length 10`, '\t0x0000:  0102 0304',
    ]);
  });

  it('hand-built: a transport length under the header size is reported', async () => {
    const payload = [...transport(0x00, 0, 3)];
    expect((await run(savefile([{ data: datagram(1234, 12222, payload) }]), '-v')).at(-1)).toBe(`    ${DATA_FLOW}LWAPPv0, Data frame, Radio-id  0, Flags [none], length 3 < transport header length`);
  });

  it('hand-built: a control frame to port 12223 starts with the AP identity and lists its messages', async () => {
    const payload = [...IDENTITY, ...transport(0x04, 0, 10), ...message(1, 9, [0xaa, 0xbb])];
    expect(afterIpLine(await run(savefile([{ data: datagram(1234, 12223, payload) }]), '-v'))).toEqual([
      `${CONTROL_FLOW}LWAPPv0, Control frame, Radio-id 0, Flags [Control Bit], Frag-id 0, length 10`, '\tAP identity: 00:01:02:03:04:05', '\t  Msg type: Discovery req (1), Seqnum: 9, Msg len: 2, Session: 0xdeadbeef',
    ]);
  });

  it('hand-built: a control frame from port 12223 has no AP identity, and an unknown type is named Unknown', async () => {
    const payload = [...transport(0x04, 0, 8), ...message(99, 1, [])];
    const lines = await run(savefile([{ data: datagram(12223, 1234, payload) }]), '-v');
    expect(lines.at(-1)).toBe('\t  Msg type: Unknown (99), Seqnum: 1, Msg len: 0, Session: 0xdeadbeef');
    expect(lines.join('\n')).not.toContain('AP identity');
  });

  it('hand-built: a message longer than the PDU is reported and stops the walk', async () => {
    const payload = [...transport(0x04, 0, 9), ...message(1, 1, [0xaa, 0xbb, 0xcc])];
    expect((await run(savefile([{ data: datagram(12223, 1234, payload) }]), '-v')).at(-1)).toBe('\t  Msg goes past end of PDU');
  });

  it('hand-built: a version other than 0 is not supported', async () => {
    expect((await run(savefile([{ data: datagram(1234, 12222, [0x40, 0, 0, 8, 0, 0, 1, 2]) }]), '')).at(-1)).toBe(`${PREFIX_DATA}LWAPP version 1 packet not supported`);
  });

  it('hand-built: a control frame cut before its transport header is cut', async () => {
    expect((await run(savefile([{ data: datagram(1234, 12223, [0, 1, 2]) }]), '')).at(-1)).toContain('[|lwapp_control]');
  });
});
