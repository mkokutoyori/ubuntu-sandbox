/**
 * print-sctp.c at tcpdump 4.99.4 (IP protocol 132). The tests tree has one SCTP capture, isup.pcap (six DATA chunks carrying M3UA, with its default and -vv outputs, the second from
 * printf_z.tests), read in the last block; every other case is built from the structures and format strings of print-sctp.c and says so. The printer writes its own address head
 * ("a.1000 > b.2000: sctp", ports always numeric), then one numbered group per chunk: " (1) " before the first, ", (2) " before the next ones, and a new line per chunk at -vv. M3UA at -vv goes
 * to m3ua_print() (TcpdumpM3ua.ts, reached through the context); the ForCES payloads (ports 6704 to 6706, PPID 21 to 23) go to forces_print(), not ported yet (TODO.md): they print nothing until it is.
 * Measured with git stash on TcpdumpFormat.ts (the SCTP wiring was committed before, so only the M3UA wiring leaves): the six -vv cases of the real capture fall, everything else passes either way.
 */
import { describe, expect, it } from 'vitest';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { sctpText } from '@/network/devices/linux/network/tcpdump/TcpdumpSctp';
import isupVectors from '../../support/oracle/tcpdump-sctp-isup-vectors-4.99.4.json';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function half(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function chunk(type: number, flags: number, body: number[], declaredLength?: number): number[] {
  const length = declaredLength ?? 4 + body.length;
  const padding = (4 - (length % 4)) % 4;
  return [type, flags, ...half(length), ...body, ...Array(padding).fill(0)];
}

function packet(chunks: number[][], source = 1000, destination = 2000): number[] {
  return [...half(source), ...half(destination), ...word(0xdeadbeef), ...word(0), ...chunks.flat()];
}

const init = chunk(1, 0, [...word(17), ...word(65535), ...half(10), ...half(65535), ...word(1)]);

function context(suppressDefaultPrint = false) {
  return { source: '10.0.0.1', destination: '10.0.0.2', host: (address: string) => address, suppressDefaultPrint };
}

function print(bytes: number[], verbose = 0, suppress = false): string {
  return sctpText(bytes, bytes.length, verbose, context(suppress));
}

function frameOf(payload: number[]): number[] {
  const total = 20 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 132, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const HEAD = '10.0.0.1.1000 > 10.0.0.2.2000: sctp';

describe('SCTP, from print-sctp.c', () => {
  it('hand-built: an INIT chunk prints its tag, window, streams and first TSN', () => {
    expect(print(packet([init]))).toBe(`${HEAD} (1) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] `);
  });

  it('hand-built: an INIT ACK prints the same fields under its own name', () => {
    const ack = chunk(2, 0, [...word(18), ...word(1), ...half(2), ...half(3), ...word(4)]);
    expect(print(packet([ack]))).toBe(`${HEAD} (1) [INIT ACK] [init tag: 18] [rwnd: 1] [OS: 2] [MIS: 3] [init TSN: 4] `);
  });

  it('hand-built: a SACK prints its gap blocks and duplicate TSNs, then a DATA chunk follows after a comma', () => {
    const sack = chunk(3, 0, [...word(100), ...word(4096), ...half(1), ...half(1), ...half(2), ...half(3), ...word(99)]);
    const data = chunk(0, 3, [...word(101), ...half(1), ...half(0), ...word(3), 1, 2, 3, 4]);
    expect(print(packet([sack, data]))).toBe(
      `${HEAD} (1) [SACK] [cum ack 100] [a_rwnd 4096] [#gap acks 1] [#dup tsns 1] `
      + '\n\t\t[gap ack block #1: start = 102, end = 103] \n\t\t[dup TSN #1: 99] '
      + ', (2) [DATA] (B)(E) [TSN: 101] [SID: 1] [SSEQ 0] [PPID M3UA] ',
    );
  });

  it('hand-built: the flags of a DATA chunk print in the order unordered, beginning, end', () => {
    const data = (flags: number): number[] => chunk(0, flags, [...word(1), ...half(0), ...half(0), ...word(0x2a), 9]);
    expect(print(packet([data(0x07)]))).toContain('[DATA] (U)(B)(E) [TSN: 1]');
    expect(print(packet([data(0x02)]))).toContain('[DATA] (B) [TSN: 1]');
    expect(print(packet([data(0x00)]))).toContain('[DATA] [TSN: 1] [SID: 0] [SSEQ 0] [PPID 0x2a] ');
  });

  it('hand-built: at -vv each chunk starts on its own line and a plain payload is dumped', () => {
    const data = chunk(0, 3, [...word(1), ...half(0), ...half(0), ...word(0x2a), 0x41, 0x42, 0x43, 0x44]);
    expect(print(packet([init, data]), 2)).toBe(
      `${HEAD}\n\t1) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] `
      + '\n\t2) [DATA] (B)(E) [TSN: 1] [SID: 0] [SSEQ 0] [PPID 0x2a] [Payload:\n\t0x0000:  4142 4344                                ABCD]',
    );
  });

  it('hand-built: with the default print suppressed (-x, -X, -q) the payload is only announced', () => {
    const data = chunk(0, 3, [...word(1), ...half(0), ...half(0), ...word(0x2a), 0x41, 0x42, 0x43, 0x44]);
    expect(print(packet([data]), 2, true)).toContain('[PPID 0x2a] [Payload]');
  });

  it('hand-built: the ports of ForCES are named after the word sctp', () => {
    expect(print(packet([init], 6704, 2000))).toContain('10.0.0.1.6704 > 10.0.0.2.2000: sctp[ForCES HP] (1) [INIT]');
    expect(print(packet([init], 1000, 6706))).toContain('sctp[ForCES LP] (1) [INIT]');
  });

  it('hand-built: a chunk type without a name prints its number in hexadecimal and is skipped', () => {
    expect(print(packet([chunk(0x77, 0, [1, 2, 3, 4]), init]))).toBe(
      `${HEAD} (1) [Unknown chunk type: 0x77] , (2) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] `,
    );
  });

  it('hand-built: a chunk whose length is not a multiple of four is followed by its padding', () => {
    expect(print(packet([chunk(4, 0, [1]), chunk(5, 0, [])]))).toBe(`${HEAD} (1) [HB REQ] , (2) [HB ACK] `);
  });

  it('hand-built: a chunk shorter than its own descriptor stops the walk', () => {
    expect(print(packet([chunk(4, 0, [], 2)]))).toBe(`${HEAD} (1) [Bad chunk length 2, < size of chunk descriptor]`);
  });

  it('hand-built: bytes left after the last chunk but shorter than a descriptor are reported', () => {
    expect(print([...packet([init]), 1, 2, 3])).toBe(`${HEAD} (1) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] , (2) [chunk descriptor cut off at end of packet]`);
  });

  it('hand-built: an INIT chunk too short for its fields ends the print with its bogus length', () => {
    expect(print(packet([chunk(1, 0, [1, 2, 3, 4])]))).toBe(`${HEAD} (1) [INIT] bogus chunk length 8]`);
  });

  it('hand-built: a DATA chunk without payload ends the print with its bogus length', () => {
    expect(print(packet([chunk(0, 3, [...word(1), ...half(0), ...half(0), ...word(0)])]))).toBe(`${HEAD} (1) [DATA] (B)(E) [TSN: 1] [SID: 0] [SSEQ 0] [PPID 0x0] bogus chunk length 16]`);
  });

  it('hand-built: a packet shorter than the common header says how many bytes are missing', () => {
    expect(print([1, 2, 3, 4, 5, 6, 7, 8])).toBe('truncated-sctp - 4 bytes missing!');
  });

  it('hand-built: a chunk cut by the end of the capture is truncated before its group is numbered', () => {
    const bytes = packet([init]);
    expect(sctpText(bytes.slice(0, 20), bytes.length, 0, context())).toBe(`${HEAD} [|sctp]`);
  });
});

describe('SCTP through the IP layer', () => {
  it('wiring: protocol 132 prints the printer own address head', () => {
    expect(render(frameOf(packet([init])), [])).toBe(`IP ${HEAD} (1) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] `);
  });

  it('wiring: with -v the IP header comes first and the chunks follow on the address line', () => {
    const lines = render(frameOf(packet([init])), ['-v']).split('\n');
    expect(lines[0]).toContain('proto SCTP (132), length 52');
    expect(lines[1]).toBe(`    ${HEAD} (1) [INIT] [init tag: 17] [rwnd: 65535] [OS: 10] [MIS: 65535] [init TSN: 1] `);
  });

  it('wiring: over IPv6 next header 132 the same text follows the IPv6 addresses', () => {
    const payload = packet([init]);
    const ip6 = [0x60, 0, 0, 0, payload.length >> 8, payload.length & 255, 132, 64, ...Array(15).fill(0), 1, ...Array(15).fill(0), 2];
    const frame = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x86, 0xdd, ...ip6, ...payload];
    expect(render(frame, [])).toContain('::1.1000 > ::2.2000: sctp (1) [INIT] [init tag: 17]');
  });
});

describe('SCTP and M3UA, real capture isup.pcap of tcpdump 4.99.4', () => {
  const real = isupVectors as { hex: string; wireLength?: number; texts: { default: string; vv: string } }[];

  function renderReal(index: number, flags: string[]): string {
    const frame = (real[index].hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', ...flags]);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), real[index].wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
  }

  it('has six SCTP DATA datagrams', () => {
    expect(real.length).toBe(6);
  });

  for (const index of [0, 1, 2, 3, 4, 5]) {
    it(`prints datagram ${index + 1} like the real tool without options`, () => {
      expect(renderReal(index, [])).toBe(real[index].texts.default);
    });

    it(`prints datagram ${index + 1} like the real tool at -vv, with the M3UA message`, () => {
      expect(renderReal(index, ['-vv'])).toBe(real[index].texts.vv);
    });
  }
});
