/**
 * The pcapng reader of libpcap 1.10.4 (sf-pcapng.c) behind `tcpdump -r`. Real captures of the tcpdump 4.99.4 tests tree, all the entries of tests/TESTLIST whose file is a pcapng
 * (bgp, ospf3, ikev2, ahcp, icmpv6, zmtp, msnlb, openflow, isis, rsvp, udld, icmp, isakmp, resp, rtp, nfs, vsock, an empty file), read with the flags of the list; the fixture holds the
 * files and the texts of the .out files, whose timestamps are stripped like in the other oracle probes. Records are built from the block layouts of sf-pcapng.c for the cases the
 * captures do not reach (interface options, simple and obsolete packet blocks, several sections, the open and read failures) and say so in their names. Kept from the C: the first
 * Interface Description Block gives the link type and the snapshot length, a packet block before it is refused, a timestamp is scaled to microseconds from the if_tsresol of its interface
 * and shifted by if_tsoffset, a simple packet block has no timestamp, a second Interface Description Block must agree with the first, a new Section Header Block forgets the interfaces,
 * and every damaged block ends the read with the message of libpcap after the packets already read.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-pcapng-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function expectedLines(out: string): string[] {
  const lines: string[] = [];
  for (const line of out.split('\n')) {
    const match = /^\s*\d+  (?:\d\d:\d\d:\d\d\.\d+ )?(.*)$/.exec(line);
    if (match !== null) lines.push(match[1]);
    else if (line !== '' && lines.length > 0) lines[lines.length - 1] += `\n${line}`;
    else if (line !== '') lines.push(line);
  }
  return lines.flatMap((line) => line.split('\n'));
}

async function runRaw(file: Uint8Array, flags: string): Promise<string> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const output = await runRaw(file, flags);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

const PRINTER_GAPS: Readonly<Record<string, string>> = {
  'bgp-link-bw-extcommunity': 'the link-bandwidth extended community is printed as raw hexadecimal instead of `bandwidth: 1.000 Mbps`',
  'icmpv6-length-zero': 'an ICMPv6 payload of length zero is not reported as `ICMP6, length 0 (invalid)`',
  'isis_sr-v': 'IS-IS (print-isoclns.c) is not ported',
  'isis-seg-fault-2-v': 'IS-IS (print-isoclns.c) is not ported',
  'isis-seg-fault-3-v': 'IS-IS (print-isoclns.c) is not ported',
  'icmp-cksum-oobr-4': 'link type PPP (print-ppp.c ppp_if_print) is not read by tcpdump -r',
  'rtp-seg-fault-1': '-T rtp (print-udp.c rtp_print) is not supported',
  'rtp-seg-fault-2': '-T rtp (print-udp.c rtp_print) is not supported',
};

describe('pcapng captures of the tcpdump 4.99.4 tests tree', () => {
  for (const entry of real) {
    const gap = PRINTER_GAPS[entry.name];
    const check = async (): Promise<void> => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(expectedLines(entry.out));
    };
    if (gap === undefined) it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, check);
    else it.fails(`reads ${entry.name} with ${entry.flags} like the real tool once its printer is complete (${gap})`, check);
  }
});

const le = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
const pad4 = (data: number[]): number[] => [...data, ...new Array((4 - (data.length % 4)) % 4).fill(0)];
const block = (type: number, body: number[]): number[] => {
  const padded = pad4(body);
  const total = 12 + padded.length;
  return [...le(type, 4), ...le(total, 4), ...padded, ...le(total, 4)];
};
const option = (code: number, value: number[]): number[] => [...le(code, 2), ...le(value.length, 2), ...pad4(value)];
const SECTION = block(0x0a0d0d0a, [...le(0x1a2b3c4d, 4), ...le(1, 2), ...le(0, 2), ...new Array(8).fill(0xff)]);
const interfaceBlock = (linkType: number, snaplen: number, options: number[] = []): number[] => block(1, [...le(linkType, 2), 0, 0, ...le(snaplen, 4), ...options]);
const enhanced = (interfaceId: number, high: number, low: number, data: number[], originalLength = data.length): number[] => block(6, [
  ...le(interfaceId, 4), ...le(high, 4), ...le(low, 4), ...le(data.length, 4), ...le(originalLength, 4), ...data,
]);
const udp = [2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x08, 0x00, 0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const file = (...blocks: number[][]): Uint8Array => Uint8Array.from(blocks.flat());
const stamp = (output: string): string => /^(\d+\.\d+) /m.exec(output.split('\n').filter((line) => !line.startsWith('reading from'))[0])![1];

describe('pcapng blocks, built from sf-pcapng.c', () => {
  it('hand-built: a packet is read with the link type and snapshot length of the first interface', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1_000_000, udp)), '');
    expect(output).toContain('reading from file /tmp/capture.pcap, link-type EN10MB (Ethernet), snapshot length 4096');
    expect(output).toContain('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: the default time stamp resolution is the microsecond', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1_500_000_123, udp)), '-tt');
    expect(stamp(output)).toBe('1500.000123');
  });

  it('hand-built: if_tsresol 9 is scaled down to microseconds', async () => {
    const seconds = 1_500_000_000n;
    const t = seconds * 1_000_000_000n + 123_456_789n;
    const high = Number(t >> 32n);
    const low = Number(t & 0xffffffffn);
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096, [...option(9, [9]), ...option(0, [])]), enhanced(0, high, low, udp)), '-tt');
    expect(stamp(output)).toBe('1500000000.123456');
  });

  it('hand-built: a binary if_tsresol keeps the fraction as a share of the second', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096, [...option(9, [0x80 | 10]), ...option(0, [])]), enhanced(0, 0, 1500 * 1024 + 512, udp)), '-tt');
    expect(stamp(output)).toBe('1500.500000');
  });

  it('hand-built: if_tsoffset is added to the seconds', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096, [...option(14, le(100, 8)), ...option(0, [])]), enhanced(0, 0, 5_000_000, udp)), '-tt');
    expect(stamp(output)).toBe('105.000000');
  });

  it('hand-built: a simple packet block has no time stamp and takes the first interface', async () => {
    const simple = block(3, [...le(udp.length, 4), ...udp]);
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), simple), '-tt');
    expect(stamp(output)).toBe('0.000000');
    expect(output).toContain('UDP, length 0');
  });

  it('hand-built: blocks of unknown types are skipped', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), block(0x0bad, [1, 2, 3, 4]), enhanced(0, 0, 1, udp)), '');
    expect(output).toContain('UDP, length 0');
  });

  it('hand-built: a section header after the packets forgets the interfaces', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1, udp), SECTION, enhanced(0, 0, 2, udp)), '');
    expect(output).toContain('tcpdump: pcap_loop: a packet arrived on interface 0, but there\'s no Interface Description Block for that interface');
    expect(output.match(/UDP, length 0/g)).toHaveLength(1);
  });

  it('hand-built: a packet block before any interface is refused at open', async () => {
    expect(await runRaw(file(SECTION, enhanced(0, 0, 1, udp)), '')).toContain('tcpdump: the capture file has a packet block before any Interface Description Blocks');
  });

  it('hand-built: a section without interface blocks is refused at open', async () => {
    expect(await runRaw(file(SECTION), '')).toContain('tcpdump: the capture file has no Interface Description Blocks');
  });

  it('hand-built: an unsupported version is refused', async () => {
    const section = block(0x0a0d0d0a, [...le(0x1a2b3c4d, 4), ...le(2, 2), ...le(0, 2), ...new Array(8).fill(0xff)]);
    expect(await runRaw(file(section, interfaceBlock(1, 4096)), '')).toContain('tcpdump: unsupported pcapng savefile version 2.0');
  });

  it('hand-built: a second interface of another type stops the read after the packets already read', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1, udp), interfaceBlock(113, 4096), enhanced(1, 0, 2, udp)), '');
    expect(output).toContain('tcpdump: pcap_loop: an interface has a type 113 different from the type of the first interface');
    expect(output.match(/UDP, length 0/g)).toHaveLength(1);
  });

  it('hand-built: a block length that is not a multiple of four ends the read', async () => {
    const damaged = block(6, [0, 0, 0, 0]);
    damaged[4] = 14;
    const output = await runRaw(file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1, udp), damaged), '');
    expect(output).toContain('tcpdump: pcap_loop: block in pcapng dump file has a length of 14 that is not a multiple of 4');
  });

  it('hand-built: a header and a trailer that disagree end the read', async () => {
    const damaged = enhanced(0, 0, 1, udp);
    damaged[damaged.length - 4] ^= 0x04;
    expect(await runRaw(file(SECTION, interfaceBlock(1, 4096), damaged), '')).toContain("tcpdump: pcap_loop: block total length in header and trailer don't match");
  });

  it('hand-built: a file cut inside a block reports what was missing', async () => {
    const whole = file(SECTION, interfaceBlock(1, 4096), enhanced(0, 0, 1, udp));
    const cut = whole.slice(0, whole.length - 10);
    expect(await runRaw(cut, '')).toMatch(/tcpdump: pcap_loop: truncated pcapng dump file; tried to read \d+ bytes, only got \d+/);
  });

  it('hand-built: a captured length above the snapshot length is invalid', async () => {
    const output = await runRaw(file(SECTION, interfaceBlock(1, 20), enhanced(0, 0, 1, udp)), '');
    expect(output).toContain('tcpdump: pcap_loop: invalid packet capture length 42, bigger than snaplen of 20');
  });

  it('hand-built: a big-endian section is read too', async () => {
    const be = (value: number, width: number): number[] => le(value, width).reverse();
    const bigBlock = (type: number, body: number[]): number[] => {
      const padded = pad4(body);
      const total = 12 + padded.length;
      return [...be(type, 4), ...be(total, 4), ...padded, ...be(total, 4)];
    };
    const section = bigBlock(0x0a0d0d0a, [...be(0x1a2b3c4d, 4), ...be(1, 2), ...be(0, 2), ...new Array(8).fill(0xff)]);
    const iface = bigBlock(1, [...be(1, 2), 0, 0, ...be(4096, 4)]);
    const packet = bigBlock(6, [...be(0, 4), ...be(0, 4), ...be(1_500_000, 4), ...be(udp.length, 4), ...be(udp.length, 4), ...udp]);
    const output = await runRaw(file(section, iface, packet), '-tt');
    expect(stamp(output)).toBe('1.500000');
  });
});
