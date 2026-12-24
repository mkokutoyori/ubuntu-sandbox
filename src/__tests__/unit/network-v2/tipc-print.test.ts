/**
 * print-tipc.c at tcpdump 4.99.4 (Transparent Inter-Process Communication, EtherType 0x88ca). Real captures of the tests tree: huge-tipc-messages.pcap (thirteen data messages, some of 66000
 * bytes: only their first 96 captured bytes are kept in the fixture, with the wire length) and the first record of rsvp-rsvp_obj_print-oobr.pcap (-v, a fuzzed internal message cut by the capture).
 * The other message families are built from the structures and format strings of print-tipc.c and say so in their names. The C swaps the names of message types 1 and 3 (MCAST_MSG for
 * direct, DIRECT_MSG for multicast); that is kept. Measured with git stash on TcpdumpFormat.ts, CaptureFrame.ts and WireDecoder.ts: the real frames and the wiring case fall, the direct
 * printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-tipc-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { tipcText } from '@/network/devices/linux/network/tcpdump/TcpdumpTipc';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function w0(user: number, headerWords: number, messageSize: number, version = 2): number {
  return ((version << 29) | (user << 25) | (headerWords << 21) | messageSize) >>> 0;
}

const NODE_112 = (1 << 24) | (1 << 12) | 2;
const NODE_113 = (1 << 24) | (1 << 12) | 3;

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('TIPC real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has fourteen messages', () => {
    expect(real.length).toBe(14);
  });

  it('prints every message like the real tool', () => {
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      const actual = formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('TIPC, built from print-tipc.c', () => {
  const short = [...word(w0(0, 6, 24)), ...word(0), ...word(0), ...word(NODE_112), ...word(100), ...word(200)];

  it('hand-built: a data message with a short header names the previous node, the ports and the sizes', () => {
    expect(tipcText(short, 0)).toBe('TIPC v2.0 1.1.2:100 > 200, headerlength 24 bytes, MessageSize 24 bytes, Low Importance Data payload, messageType CONN_MSG');
  });

  it('hand-built: a data message with the long header names both nodes, and -v adds the acknowledgements', () => {
    const bytes = [...word(w0(3, 10, 40)), ...word((2 << 29) | 5), ...word((7 << 16) | 9), ...word(NODE_112), ...word(100), ...word(200), ...word(NODE_112), ...word(NODE_113), ...word(0), ...word(0)];
    expect(tipcText(bytes, 0)).toBe('TIPC v2.0 1.1.2:100 > 1.1.3:200, headerlength 40 bytes, MessageSize 40 bytes, Critical Importance Data payload, messageType NAMED_MSG');
    expect(tipcText(bytes, 1)).toBe(`${tipcText(bytes, 0)}\n\tPrevious Node 1.1.2, Broadcast Ack 5, Link Ack 7, Link Sequence 9`);
  });

  it('hand-built: the C swaps the names of message types 1 and 3', () => {
    const named = (type: number): string => tipcText([...word(w0(0, 6, 24)), ...word(type << 29), ...short.slice(8)], 0);
    expect(named(1)).toContain('messageType MCAST_MSG');
    expect(named(3)).toContain('messageType DIRECT_MSG');
    expect(named(4)).toContain('messageType Unknown');
  });

  it('hand-built: an internal message prints both node addresses, the type word and, at -v, the link state fields', () => {
    const bytes = [
      ...word(w0(7, 10, 40)), ...word((3 << 16) | 4), ...word((5 << 16) | 6), ...word(NODE_112), ...word((7 << 16) | 8), ...word(9 << 16), ...word(NODE_112), ...word(NODE_113),
      ...word(77), ...word((11 << 16) | 12),
    ];
    expect(tipcText(bytes, 0)).toBe('TIPC v2.0 1.1.2 > 1.1.3, headerlength 40 bytes, MessageSize 40 bytes, Link State Protocol internal, messageType CONN_MSG (0x00030004)');
    expect(tipcText(bytes, 1)).toContain(
      '\n\tPrevious Node 1.1.2, Session No. 9, Broadcast Ack 4, Sequence Gap 3,  Broadcast Gap After 5, Broadcast Gap To 6, Last Sent Packet No. 7, Next sent Packet No. 8, Transport Sequence 77, msg_count 11, Link Tolerance 12',
    );
  });

  it('hand-built: a neighbour detection message names its request or response and, at -v, the network', () => {
    const bytes = [...word(w0(13, 9, 36)), ...word((1 << 29) | 0x1234), ...word(NODE_113), ...word(NODE_112), ...word(5555), ...word(3)];
    expect(tipcText(bytes, 0)).toBe('TIPC v2.0 1.1.2 > 1.1.3, headerlength 36 bytes, MessageSize 36 bytes, Neighbor Detection Protocol internal, messageType Link response');
    expect(tipcText(bytes, 1)).toContain('\n\tNodeSignature 4660, network_id 5555, media_id 3');
  });

  it('hand-built: a user value without a decoder prints nothing', () => {
    expect(tipcText([...word(w0(4, 6, 24)), ...word(0)], 0)).toBe('');
  });

  it('hand-built: a message cut by the capture is truncated before anything of the failing print is written', () => {
    expect(tipcText(short.slice(0, 10), 0)).toBe(' [|tipc]');
    expect(tipcText([], 0)).toBe(' [|tipc]');
  });

  it('hand-built: a verbose line cut by the capture keeps the first line', () => {
    const bytes = [...word(w0(3, 10, 40)), ...word(2 << 29), ...word(0), ...word(NODE_112), ...word(1), ...word(2), ...word(NODE_112), ...word(NODE_113)];
    expect(tipcText(bytes.slice(0, 32), 1)).toBe('TIPC v2.0 1.1.2:1 > 1.1.3:2, headerlength 40 bytes, MessageSize 40 bytes, Critical Importance Data payload, messageType NAMED_MSG\n\tPrevious Node 1.1.2, Broadcast Ack 0, Link Ack 0, Link Sequence 0');
  });
});

describe('TIPC through the Ethernet layer', () => {
  it('wiring: EtherType 0x88ca is read by the TIPC printer', () => {
    const short = [...word(w0(0, 6, 24)), ...word(0), ...word(0), ...word(NODE_112), ...word(100), ...word(200)];
    expect(render([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0x88, 0xca, ...short], [])).toBe(
      'TIPC v2.0 1.1.2:100 > 200, headerlength 24 bytes, MessageSize 24 bytes, Low Importance Data payload, messageType CONN_MSG',
    );
  });
});
