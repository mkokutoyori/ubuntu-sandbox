/**
 * print-zeromq.c at tcpdump 4.99.4 (ZMTP/1.0: -T zmtp1 on TCP, and -T pgm_zmtp1 inside the ODATA and RDATA packets of native and UDP-encapsulated PGM) and the TCP dispatch of -T of
 * print-tcp.c. Real captures of the tests tree: zmtp1.pcap (16 segments, -v), pgm_zmtp1.pcap (14), epgm_zmtp1.pcap (15), the fuzzed zmtp1-inf-loop-1.pcapng (1) and dns_tcp_8053.pcap
 * read with -vv -T domain (11), whose TCP segments only reach the domain printer through that dispatch. Frames are built from the C for the cases the captures do not reach and say so
 * in their names. Kept from the C: a frame of declared length 0 prints and moves on by its header, a declared length past the capture is reported then truncated, and a datagram whose
 * frame offset is 0xFFFF is an intermediate part of length - 2. Measured with git stash on TcpdumpFormat.ts, TcpdumpPgm.ts and TcpdumpCli.ts: the real records and the wiring cases fall,
 * the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-zmtp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { hexAndAsciiLines } from '@/network/devices/linux/network/tcpdump/TcpdumpHex';
import { pgmText } from '@/network/devices/linux/network/tcpdump/TcpdumpPgm';
import { zmtp1Text } from '@/network/devices/linux/network/tcpdump/TcpdumpZmtp';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function tcpFrame(payload: number[], ports = [0x13c4, 0x0143]): number[] {
  const total = 40 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const tcp = [ports[0] >> 8, ports[0] & 255, ports[1] >> 8, ports[1] & 255, 0, 0, 0, 1, 0, 0, 0, 1, 0x50, 0x18, 0xff, 0xff, 0, 0, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...tcp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

function pgmOdata(data: number[], pgmLength = data.length): number[] {
  return [0x30, 0x39, 0x15, 0xb3, 0x04, 0x00, 0, 0, 1, 2, 3, 4, 5, 6, pgmLength >> 8, pgmLength & 255, ...word(7), ...word(5), ...data];
}

const context = (verbosity: number | undefined) => ({
  native: false, sourceIp: '10.0.0.1', destinationIp: '10.0.0.2', host: (value: string) => value, port: (value: number) => String(value), zmtpVerbosity: verbosity,
});

describe('ZMTP/1.0 real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has fifty-seven records', () => {
    expect(real.length).toBe(57);
  });

  it('prints every record like the real tool', () => {
    const states: Record<string, TcpdumpRenderState> = {};
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      states[vector.capture] ??= new TcpdumpRenderState();
      const actual = formatFrame(decoded, invocation.options, states[vector.capture]).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('ZMTP/1.0 frames, built from print-zeromq.c', () => {
  it('hand-built: an 8-bit frame prints its length and flags, and the body at -v', () => {
    expect(zmtp1Text([3, 0x01, 0x41, 0x42], 4, 0)).toBe(': ZMTP/1.0\n\t frame flags+body  (8-bit) length 3, flags 0x01');
    expect(zmtp1Text([3, 0x01, 0x41, 0x42], 4, 1)).toBe(
      `: ZMTP/1.0\n\t frame flags+body  (8-bit) length 3, flags 0x01 (-|-|-|-|-|-|-|MORE), first 2 byte(s) of body:${hexAndAsciiLines([0x41, 0x42], '\n\t ')}`,
    );
  });

  it('hand-built: reserved flag bits are called MBZ', () => {
    expect(zmtp1Text([1, 0xfe], 2, 1)).toBe(': ZMTP/1.0\n\t frame flags+body  (8-bit) length 1, flags 0xfe (MBZ|MBZ|MBZ|MBZ|MBZ|MBZ|MBZ|-)');
  });

  it('hand-built: a frame of length 0 is skipped by its header', () => {
    expect(zmtp1Text([0, 2, 0x01, 0x41], 4, 0)).toBe(': ZMTP/1.0\n\t frame flags+body  (8-bit) length 0\n\t frame flags+body  (8-bit) length 2, flags 0x01');
  });

  it('hand-built: a 64-bit length frame', () => {
    expect(zmtp1Text([0xff, 0, 0, 0, 0, 0, 0, 0, 2, 0x00, 0x41], 11, 0)).toBe(': ZMTP/1.0\n\t frame flags+body (64-bit) length 2, flags 0x00');
  });

  it('hand-built: a 64-bit length cut inside its header is truncated', () => {
    expect(zmtp1Text([0xff, 0, 0], 3, 0)).toBe(': ZMTP/1.0\n\t frame flags+body (64-bit) length [|zmtp1]');
  });

  it('hand-built: a declared length past the capture is reported then truncated', () => {
    expect(zmtp1Text([10, 0, 1, 2], 4, 0)).toBe(': ZMTP/1.0\n\t frame flags+body  (8-bit) length 10 (3 captured), flags 0x00 [|zmtp1]');
  });

  it('hand-built: a huge 64-bit length rolls over nothing and is truncated', () => {
    expect(zmtp1Text([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xf7, 0x00], 10, 0)).toBe(
      ': ZMTP/1.0\n\t frame flags+body (64-bit) length 18446744073709551607 (1 captured), flags 0x00 [|zmtp1]',
    );
  });

  it('hand-built: -v stops at 128 bytes of body and -vv prints the whole frame', () => {
    const body = Array.from({ length: 200 }, (_, index) => index & 0x7f);
    const frame = [0xff, 0, 0, 0, 0, 0, 0, 0, 201, 0x00, ...body];
    expect(zmtp1Text(frame, frame.length, 1)).toContain('first 128 byte(s) of body:');
    expect(zmtp1Text(frame, frame.length, 2)).toContain('first 200 byte(s) of body:');
  });

  it('hand-built: two frames of one segment are listed one after the other', () => {
    expect(zmtp1Text([2, 0, 0x41, 2, 1, 0x42], 6, 0)).toBe(
      ': ZMTP/1.0\n\t frame flags+body  (8-bit) length 2, flags 0x00\n\t frame flags+body  (8-bit) length 2, flags 0x01',
    );
  });
});

describe('ZMTP/1.0 datagrams in PGM, built from print-zeromq.c', () => {
  it('hand-built: a frame offset of 0 goes straight to the first frame', () => {
    expect(pgmText(pgmOdata([0, 0, 2, 0x01, 0x41]), 21, true, context(1))).toContain(
      'ODATA trail 5 seq 7 [21]\n\t frame offset 0x0000\n\t frame flags+body  (8-bit) length 2, flags 0x01 (-|-|-|-|-|-|-|MORE), first 1 byte(s) of body:',
    );
  });

  it('hand-built: a frame offset of 0xFFFF is an intermediate part of length - 2', () => {
    const output = pgmText(pgmOdata([0xff, 0xff, 0x41, 0x42, 0x43, 0x44]), 22, true, context(1));
    expect(output).toContain('\n\t frame offset 0xffff\n\t frame intermediate part, 4 bytes, first 4 byte(s):');
    expect(output).not.toContain('frame flags+body');
  });

  it('hand-built: an intermediate part then the first frame at the offset', () => {
    const output = pgmText(pgmOdata([0, 2, 0x41, 0x42, 2, 0, 0x43]), 23, true, context(0));
    expect(output).toContain('\n\t frame offset 0x0002\n\t frame intermediate part, 2 bytes\n\t frame flags+body  (8-bit) length 2, flags 0x00');
  });

  it('hand-built: an offset past the declared length is refused then truncated', () => {
    expect(pgmText(pgmOdata([0, 9, 1, 2], 4), 20, true, context(1)).endsWith('\n\t frame offset 0x0009 (exceeds datagram declared length) [|zmtp1]')).toBe(true);
  });

  it('hand-built: the datagram is ignored without -T pgm_zmtp1', () => {
    expect(pgmText(pgmOdata([0, 0, 2, 0x01, 0x41]), 21, true, context(undefined))).toBe(pgmText(pgmOdata([0, 0, 2, 0x01, 0x41]), 21, true, context(undefined)).split('\n')[0]);
  });
});

describe('-T through the TCP layer', () => {
  it('wiring: -T zmtp1 reads a segment on any port', () => {
    expect(render(tcpFrame([2, 0x01, 0x41]), ['-T', 'zmtp1'])).toBe(
      'IP 10.0.0.1.5060 > 10.0.0.2.323: Flags [P.], seq 1:4, ack 1, win 65535, length 3: ZMTP/1.0\n\t frame flags+body  (8-bit) length 2, flags 0x01',
    );
  });

  it('wiring: -T zmtp1 takes the place of the DNS printer on port 53', () => {
    expect(render(tcpFrame([2, 0x01, 0x41], [0x13c4, 53]), ['-T', 'zmtp1'])).toContain(': ZMTP/1.0\n\t frame flags+body  (8-bit) length 2');
  });

  it('wiring: -T resp reads a segment on any port', () => {
    expect(render(tcpFrame(Array.from('+OK\r\n').map((character) => character.charCodeAt(0))), ['-T', 'resp'])).toContain('RESP');
  });

  it('wiring: a -T without a TCP printer prints nothing after the length', () => {
    expect(render(tcpFrame([2, 0x01, 0x41]), ['-T', 'snmp']).endsWith('length 3')).toBe(true);
  });

  it('wiring: -T pgm_zmtp1 is accepted', () => {
    expect(parseInvocation(['-T', 'pgm_zmtp1']).kind).toBe('capture');
  });
});
