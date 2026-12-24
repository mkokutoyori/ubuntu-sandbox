/**
 * print-ipfc.c, print-ppi.c and print-pktap.c at tcpdump 4.99.4 (DLT_IP_OVER_FC 122, DLT_PPI 192, DLT_PKTAP 258), read through `tcpdump -r`. The tests tree of 4.99.4 holds no capture
 * of these link types (the pktap-heap-overflow entry of tests/TESTLIST is commented out), so every record is built from the C and says so in its name. Kept from the C: the 16-byte IPFC
 * Network_Header whose low 48 bits are the MAC addresses and the LLC that follows, the PPI header length window (8 to 65532, `[length N < 8 or > 65532] (invalid)`), the PKTAP size checks
 * (`packet too short`, `pkt_len too small`, `pkt_len too big`), `no data` for a record type 0, the header line of -e (`V.0 DLT EN10MB (1) len 8, length 42: `, name only under -q) printed
 * before the inner printer under -e and before the hex dump when the inner link type has no printer.
 * Measured with git stash on src/network: the 11 cases that print and the 3 NULL-family cases fall (the changes of the two commits measured separately) (the link types and the families were refused as "has no ... printer"); the witness (a link type tcpdump prints and the simulator
 * does not) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(link: number, data: number[], originalLength = data.length): Uint8Array {
  return Uint8Array.from([...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4), ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(originalLength, 4), ...data]);
}

async function runRaw(file: Uint8Array, flags: string): Promise<string> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
}

async function first(link: number, data: number[], flags = ''): Promise<string> {
  const output = await runRaw(savefile(link, data), flags);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''))[0];
}

const ipv4 = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const ethernet = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ipv4];
const UDP = 'IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';
const UDP_E = '10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';
const snapIpv4 = [0xaa, 0xaa, 0x03, 0, 0, 0, 0x08, 0x00, ...ipv4];
const fcHeader = [0x10, 0, 0, 0, 0, 0, 0, 2, 0x10, 0, 0, 0, 0, 0, 0, 1];
const ppi = (dlt: number, extra = 0): number[] => [0, 0, ...le(8 + extra, 2), ...le(dlt, 4), ...new Array<number>(extra).fill(0)];
const pktap = (dlt: number, rectype = 1, headerLength = 108): number[] => [...le(headerLength, 4), ...le(rectype, 4), ...le(dlt, 4), ...new Array<number>(Math.max(0, headerLength - 12)).fill(0)];

describe('IP-over-Fibre Channel, PPI and PKTAP link types', () => {
  it('hand-built: IP-over-FC reads the MAC addresses of the Network_Header and prints the LLC payload', async () => {
    expect(await first(122, [...fcHeader, ...snapIpv4])).toBe(UDP);
  });

  it('hand-built: IP-over-FC under -e prints the addresses and the length of the record', async () => {
    const line = await first(122, [...fcHeader, ...snapIpv4], '-e');
    expect(line.startsWith('00:00:00:00:00:01 > 00:00:00:00:00:02, length 52: ')).toBe(true);
    expect(line).toContain('10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: IP-over-FC with fewer than 16 bytes is truncated', async () => {
    expect(await first(122, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe(' [|ipfc]');
  });

  it('hand-built: PPI hands the packet to the printer of its link type', async () => {
    expect(await first(192, [...ppi(1), ...ethernet])).toBe(UDP);
    expect(await first(192, [...ppi(1, 4), ...ethernet])).toBe(UDP);
  });

  it('hand-built: PPI under -e prints its header before the inner Ethernet header', async () => {
    const line = await first(192, [...ppi(1), ...ethernet], '-e');
    expect(line.startsWith('V.0 DLT EN10MB (1) len 8, length 50: ')).toBe(true);
    expect(line).toContain('ethertype IPv4 (0x0800), length 42: ');
  });

  it('hand-built: PPI with a length outside 8 to 65532 is invalid, with a short header truncated', async () => {
    expect(await first(192, [0, 0, 4, 0, 1, 0, 0, 0, 1, 2])).toBe(' [length 4 < 8 or > 65532] (invalid)');
    expect(await first(192, [0, 0, 8, 0])).toBe(' [|ppi]');
    expect(await first(192, [0, 0, 32, 0, 1, 0, 0, 0, 1, 2])).toBe(' [|ppi]');
  });

  it('hand-built: PPI of an unknown link type prints its header, then the bytes', async () => {
    const output = await runRaw(savefile(192, [...ppi(99999), 0xde, 0xad, 0xbe, 0xef]), '');
    expect(output).toMatch(/V\.0 DLT UNKNOWN \(99999\) len 8, length 12: \n\t0x0000: {2}dead beef/);
  });

  it('hand-built: PKTAP strips its 108-byte header and prints the inner packet', async () => {
    expect(await first(258, [...pktap(1), ...ethernet])).toBe(UDP);
  });

  it('hand-built: PKTAP under -e prints DLT name and sizes, and a record type 0 has no data', async () => {
    const line = await first(258, [...pktap(1), ...ethernet], '-e');
    expect(line.startsWith('DLT EN10MB (1) len 108, length 150: ')).toBe(true);
    expect(await first(258, [...pktap(1, 0), ...ethernet])).toBe('no data');
  });

  it('hand-built: PKTAP size checks name what is wrong', async () => {
    expect(await first(258, [1, 2, 3, 4])).toBe(' (packet too short, 4 < 108) (invalid)');
    expect(await first(258, [...pktap(1, 1, 20), ...new Array<number>(100).fill(0)])).toBe(' (pkt_len too small, 20 < 108) (invalid)');
    expect(await first(258, [...le(500, 4), ...le(1, 4), ...le(1, 4), ...new Array<number>(110).fill(0)])).toBe(' (pkt_len too big, 500 > 122) (invalid)');
  });

  it('hand-built: PKTAP of an unknown link type prints its header, then the bytes', async () => {
    const output = await runRaw(savefile(258, [...pktap(99999), 1, 2, 3, 4]), '');
    expect(output).toMatch(/DLT UNKNOWN \(99999\) len 108, length 112: \n\t0x0000: {2}0102 0304/);
  });

  it('witness: 802.11, once refused here, is printed like every link type of the C printer table', async () => {
    const output = await runRaw(savefile(105, [1, 2, 3, 4]), '');
    expect(output).not.toContain('this simulator has no');
    expect(output).toContain('[|802.11]');
  });
});

describe('NULL and LOOP records of the AppleTalk and IPX families (print-null.c)', () => {
  const family = (value: number, body: number[]): number[] => [...le(value, 4), ...body];
  const ddpEcho = [0x00, 0x11, 0, 0, 0, 1, 0, 2, 5, 6, 4, 4, 4, 1, 2, 3, 4];

  it('hand-built: AF_APPLETALK reaches the AppleTalk printer', async () => {
    expect(await first(0, family(16, ddpEcho))).toBe('AT 2.6.4 > 1.5.4:  at-echo 4');
  });

  it('hand-built: -e prints the family header before the AppleTalk line', async () => {
    expect(await first(0, family(16, ddpEcho), '-e')).toBe('AF Appletalk (16), length 21: 2.6.4 > 1.5.4:  at-echo 4');
  });

  it('hand-built: AF_IPX reaches the IPX printer', async () => {
    const ipx = new Array<number>(30).fill(0);
    ipx[0] = 0xff; ipx[1] = 0xff; ipx[3] = 30; ipx[5] = 4;
    expect(await first(0, family(23, ipx))).toBe('IPX 00000000.00:00:00:00:00:00.0000 > 00000000.00:00:00:00:00:00.0000: ipx-#0 0');
  });
});
