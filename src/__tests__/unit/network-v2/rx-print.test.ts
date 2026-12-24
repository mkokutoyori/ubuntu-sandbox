/**
 * print-rx.c at tcpdump 4.99.4 (AFS Rx over UDP ports 7000 to 7009) and the truncated-ip line of print-ip.c. Real captures of the tests tree: rx.pcap read at the default verbosity and with -v,
 * rx_ubik-oobr.pcap (-n, an IPv4 datagram cut short: "truncated-ip - 2580 bytes missing!") and rx_serviceid_oobr.pcap, 402 records: the first 200 packets of rx and of rx-v are kept (the files carry 601 each,
 * the cache of calls is per capture and sequential so a prefix is faithful). One record of rx_serviceid_oobr is left out: its UDP payload on port 68 is a BOOTP/DHCP packet of 8085 bytes and the BOOTP printer
 * of this tree still answers "UDP, length 8085" for it, a gap recorded in TODO.md that is not the rx printer's. Messages are built from the structures of print-rx.c for the cases the captures do not reach and
 * say so in their names. Kept from the C: a reply is named after the opcode of the call cached on (call number, client, server, service, port), an ACK lists acked then nacked ranges, a GET_ past the capture stops
 * the line with " [|rx]" and a soft ND_TCHECK inside a body prints " [|fs]" and still closes with the length. Measured with git stash on TcpdumpFormat.ts: 296 of the 402 real records fall (rx and the
 * truncated-ip line), the direct printer cases pass either way.
 */
import { formatLocalTime } from '@/network/devices/linux/system/SystemInfo';
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-rx-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { RxCache, rxText, type RxContext } from '@/network/devices/linux/network/tcpdump/TcpdumpRx';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function header(type: number, flags: number, call: number, sequence: number, service = 1): number[] {
  return [...word(0x0a0a0a0a), ...word(0x0b0b0b0b), ...word(call), ...word(sequence), ...word(9), type, flags, 0, 0, 0, 0, 0, service];
}

function context(verbose: number, cache = new RxCache()): RxContext {
  return { verbose, source: 1, destination: 2, cache, localTime: formatLocalTime, intoa: (address) => String(address) };
}

const ackPacket = [
  ...header(2, 0, 1, 0),
  0, 0, 0, 3, ...word(5), ...word(0), ...word(7), 1, 6,
  1, 1, 0, 1, 1, 1,
  0, 0, 0, ...word(1500), ...word(1500), ...word(32), ...word(8),
];

describe('AFS Rx real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 402 records', () => {
    expect(real.length).toBe(402);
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

describe('AFS Rx messages, built from print-rx.c', () => {
  it('hand-built: an ACK lists the acked ranges and then the nacked ones', () => {
    expect(rxText(ackPacket, ackPacket.length, 7001, 7000, context(0))).toBe(' rx ack first 5 serial 7 reason ack requested acked 5-6,8-10 nacked 7 (71)');
  });

  it('hand-built: -v adds the sequence and serial, -vv the connection and the flow-control words, -vvv the service', () => {
    expect(rxText(ackPacket, ackPacket.length, 7001, 7000, context(1))).toContain(' rx ack seq 0 ser 9 first 5');
    expect(rxText(ackPacket, ackPacket.length, 7001, 7000, context(2))).toBe(
      ' rx ack cid 0b0b0b0b call# 1 seq 0 ser 9 first 5 serial 7 reason ack requested acked 5-6,8-10 nacked 7 ifmtu 1500 maxmtu 1500 rwind 32 maxpackets 8 (71)',
    );
    expect(rxText(ackPacket, ackPacket.length, 7001, 7000, context(3))).toContain(' secindex 0 serviceid 1 bufspace 0 maxskew 3 first 5');
  });

  it('hand-built: a packet shorter than the Rx header is [|rx] with the wire length', () => {
    expect(rxText(ackPacket.slice(0, 20), 40, 7001, 7000, context(0))).toBe(' [|rx] (40)');
  });

  it('hand-built: an ACK cut inside its body is [|ack] and still closes with the length', () => {
    expect(rxText(ackPacket.slice(0, 35), ackPacket.length, 7001, 7000, context(0))).toBe(' rx ack [|ack] (71)');
  });

  it('hand-built: an unknown type prints its number and no body', () => {
    const bytes = header(77, 0, 1, 1);
    expect(rxText(bytes, bytes.length, 7000, 40000, context(3))).toBe(' rx type 77 cid 0b0b0b0b call# 1 seq 1 ser 9 secindex 0 serviceid 1 (28)');
  });

  it('hand-built: a reply takes the name of the call cached for the same call number, hosts, service and port', () => {
    const cache = new RxCache();
    const call = [...header(1, 1, 77, 1), ...word(132), ...word(1), ...word(2), ...word(3)];
    expect(rxText(call, call.length, 40000, 7000, context(0, cache))).toBe(' rx data fs call fetch-status fid 1/2/3 (44)');
    const reply = [...header(1, 0, 77, 1), ...word(0), ...word(0)];
    expect(rxText(reply, reply.length, 7000, 40000, { ...context(0, cache), source: 2, destination: 1 })).toBe(' rx data fs reply fetch-status (36)');
  });

  it('hand-built: a reply with no cached call prints no service', () => {
    const reply = [...header(1, 0, 77, 1), ...word(0), ...word(0)];
    expect(rxText(reply, reply.length, 7000, 40000, context(0))).toBe(' rx data (36)');
  });

  it('hand-built: an abort carries the error code of the cached call service', () => {
    const cache = new RxCache();
    const call = [...header(1, 1, 77, 1), ...word(132), ...word(1), ...word(2), ...word(3)];
    rxText(call, call.length, 40000, 7000, context(0, cache));
    const abort = [...header(4, 0, 77, 1), ...word(5)];
    expect(rxText(abort, abort.length, 7000, 40000, { ...context(0, cache), source: 2, destination: 1 })).toBe(' rx abort fs reply fetch-status error #5 (32)');
  });

  it('hand-built: a call body cut inside its file identifier is [|fs]', () => {
    const call = [...header(1, 1, 78, 1), ...word(65538), ...word(1), ...word(2), ...word(3)];
    expect(rxText(call.slice(0, 34), call.length, 40000, 7000, context(0))).toBe(' rx data fs call store-data-64 [|fs] (44)');
  });
});
