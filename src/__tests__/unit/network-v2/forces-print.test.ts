/**
 * print-forces.c at tcpdump 4.99.4 (ForCES, RFC 5810) reached through the SCTP printer on ports 6704 to 6706 and payload protocols 21 to 23, plus two lines of print-ip.c. Real captures of the
 * tests tree: forces1.pcap read at the default verbosity, -v -v -v and -v -v -v -v (20 packets each), and kday1.pcap (-v, a fuzzed frame whose EtherType says IPv4 and whose payload says
 * IPv6: "IP6, wrong link-layer encapsulation (invalid)"), 61 records. forces2.pcap is commented out in the tests list and is not used. The extractor of this tree keeps the blank line the
 * printer writes after a message that ends with a newline (it used to drop trailing blank lines, which hid it). Messages are built from the structures and format strings of print-forces.c
 * for the cases the captures do not reach and say so in their names. Kept from the C: an invalid, unknown or illegally sized message prints its reason and then the whole datagram in hexadecimal,
 * and a truncation reached through GET_ stops at once while one reached through ND_TCHECK returns -1 and still dumps. Measured with git stash on TcpdumpFormat.ts: the 61 real records fall,
 * the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-forces-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { forcesText } from '@/network/devices/linux/network/tcpdump/TcpdumpForces';
import { hexPrintLines } from '@/network/devices/linux/network/tcpdump/TcpdumpHex';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function message(type: number, body: number[] = [], flags = 0, declared = (24 + body.length) / 4): number[] {
  return [0x10, type, declared >> 8, declared & 255, ...word(0x40000001), ...word(2), 0, 0, 0, 0, 0, 0, 0, 9, ...word(flags), ...body];
}

describe('ForCES real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 61 records', () => {
    expect(real.length).toBe(61);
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

describe('ForCES messages, built from print-forces.c', () => {
  it('hand-built: a heartbeat prints its name only without -v', () => {
    const bytes = message(0x0f);
    expect(forcesText(bytes, bytes.length, 0)).toBe('\n\tForCES HeartBeat ');
  });

  it('hand-built: -v adds the version, the lengths, the nodes and the correlator', () => {
    const bytes = message(0x0f);
    expect(forcesText(bytes, bytes.length, 1)).toBe(
      '\n\tForCES HeartBeat \n\tForCES Version 1 len 24B flags 0x00000000 \n\tSrcID 0x40000001(CE) DstID 0x2(FE) Correlator 0x9',
    );
  });

  it('hand-built: -vv spells the flag fields', () => {
    const bytes = message(0x0f, [], 0xf8400000);
    expect(forcesText(bytes, bytes.length, 2)).toContain(
      '\n\tForCES flags:\n\t  AlwaysACK(0x3), prio=7, execute-all-or-none(0x1),\n\t  Standalone(0x0), StartofTransaction(0x0)\n\t  Extra flags: rsv(b5-7) 0x0 rsv(b13-31) 0x0\n',
    );
  });

  it('hand-built: node numbers are classed as the C does', () => {
    const header = (source: number): number[] => [0x10, 0x0f, 0, 6, ...word(source), ...word(0xfffffffe), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(forcesText(header(0x20), 24, 1)).toContain('SrcID 0x20(FE) DstID 0xfffffffe(AllFEsBroadcast)');
    expect(forcesText(header(0xffffffff), 24, 1)).toContain('SrcID 0xffffffff(AllBroadcast)');
    expect(forcesText(header(0x90000000), 24, 1)).toContain('SrcID 0x90000000(ForCESreserved)');
    expect(forcesText(header(0xc0000001), 24, 1)).toContain('SrcID 0xc0000001(AllMulticast)');
  });

  it('hand-built: an invalid message type is dumped in hexadecimal', () => {
    const bytes = message(0x07);
    expect(forcesText(bytes, bytes.length, 0)).toBe(`Invalid ForCES message type 7\n${hexPrintLines(bytes, '\n\t[')}\n\t]`);
  });

  it('hand-built: a valid but unnamed message type is unknown', () => {
    const bytes = message(0x12);
    expect(forcesText(bytes, bytes.length, 0)).toBe(`\n\tUnknown ForCES message type=0x12${hexPrintLines(bytes, '\n\t[')}\n\t]`);
  });

  it('hand-built: a declared length different from the datagram is illegal', () => {
    const bytes = [...message(0x0f), 1, 2, 3, 4];
    expect(forcesText(bytes, bytes.length, 0)).toBe(
      `\n\tForCES HeartBeat Illegal ForCES pkt len - min 24, total recvd 28, advertised 24 ${hexPrintLines(bytes, '\n\t[')}\n\t]`,
    );
  });

  it('hand-built: a teardown without its top level TLV is reported', () => {
    const bytes = message(0x02);
    expect(forcesText(bytes, bytes.length, 0)).toBe(`\n\tForCES Association TearDown \tTop level TLV Data missing!\n${hexPrintLines(bytes, '\n\t[')}\n\t]`);
  });

  it('hand-built: an association setup with no TLV is complete', () => {
    const bytes = message(0x01);
    expect(forcesText(bytes, bytes.length, 0)).toBe('\n\tForCES Association Setup ');
  });

  it('hand-built: a heartbeat that carries a TLV is illegal', () => {
    const bytes = message(0x0f, [0x10, 0x00, 0x00, 0x08, 0, 0, 0, 0]);
    expect(forcesText(bytes, bytes.length, 0)).toBe(`\n\tForCES HeartBeat <0x1>Illegal Top level TLV!\n${hexPrintLines(bytes, '\n\t[')}\n\t]`);
  });

  it('hand-built: an association response prints its result code at -vvv', () => {
    const bytes = message(0x11, [0x00, 0x10, 0x00, 0x08, 0, 0, 0, 2]);
    expect(forcesText(bytes, bytes.length, 3)).toContain('ASResult TLV, length 8 (data length 4 Bytes)\n         permission denied (2)\n         ');
  });

  it('hand-built: a result code out of range is refused', () => {
    const bytes = message(0x11, [0x00, 0x10, 0x00, 0x08, 0, 0, 0, 9]);
    expect(forcesText(bytes, bytes.length, 0)).toContain('illegal ASRresult result code: 9!\n');
  });

  it('hand-built: a datagram shorter than the header is truncated', () => {
    expect(forcesText([0x10, 0x0f], 24, 0)).toBe(' [|forces]');
  });

  it('hand-built: -vvvv ends with the raw message', () => {
    const bytes = message(0x0f);
    expect(forcesText(bytes, bytes.length, 4).endsWith(`\n\t  Raw ForCES message\n\t [${hexPrintLines(bytes, '\n\t ')}\n\t ]`)).toBe(true);
  });
});
