/**
 * timed (UDP 525, print-timed.c), MSDP (TCP 639, print-msdp.c), BEEP (TCP 10288, print-beep.c) and SIP over UDP (5060, print-sip.c through the shared text-protocol printer) of the tcpdump 4.99.4
 * source tree. The tests directory of that tree holds no capture for any of the three, so every case is built from the C structures and the format strings of the
 * printers, and says so in its name: this file is a transcription check, not a comparison with the real tool, and the three entries of TODO.md that list them say
 * the same. The cases named `wiring` cross the dispatch of TcpdumpFormat.ts and TcpdumpTextProtocols.ts; the others call the printers directly.
 */
import { describe, expect, it } from 'vitest';
import { timedText } from '@/network/devices/linux/network/tcpdump/TcpdumpTimed';
import { msdpText } from '@/network/devices/linux/network/tcpdump/TcpdumpMsdp';
import { beepText } from '@/network/devices/linux/network/tcpdump/TcpdumpBeep';
import { sipText } from '@/network/devices/linux/network/tcpdump/TcpdumpTextProtocols';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

const names = (address: string): string => address;

function nameBytes(name: string): number[] {
  return [...Array.from(name).map((c) => c.charCodeAt(0)), ...new Array(256 - name.length).fill(0)];
}

describe('timed, MSDP and SIP, built from the C of tcpdump 4.99.4', () => {
  it('hand-built from print-timed.c: a master request prints its type, version, sequence and name', () => {
    expect(timedText([3, 1, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, ...nameBytes('ntp1')])).toBe('TSP_MASTERREQ vers 1 seq 9 name ntp1');
  });

  it('hand-built from print-timed.c: a time message prints seconds and microseconds, a negative second keeps its sign', () => {
    expect(timedText([5, 1, 0, 1, 0, 0, 0, 10, 0, 0, 1, 244, ...nameBytes('a')])).toBe('TSP_SETTIME vers 1 seq 1 time 10.000500 name a');
    expect(timedText([1, 1, 0, 1, 0xff, 0xff, 0xff, 0xff, 0, 0, 1, 244, ...nameBytes('a')])).toBe('TSP_ADJTIME vers 1 seq 1 time -0.999500 name a');
  });

  it('hand-built from print-timed.c: a loop packet prints its hop count and an unknown type its number', () => {
    expect(timedText([24, 1, 0, 2, 7, 0, 0, 0, 0, 0, 0, 0, ...nameBytes('')])).toBe('TSP_LOOP vers 1 seq 2 hopcnt 7 name ');
    expect(timedText([99, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, ...nameBytes('')])).toBe('(tsp_type 0x63) vers 1 seq 2 name ');
  });

  it('hand-built from print-timed.c: a datagram cut before the name ends with the truncation mark', () => {
    expect(timedText([3, 1, 0, 9])).toBe('TSP_MASTERREQ vers 1 seq 9 [|timed]'.replace(' [|timed]', ' name  [|timed]'));
  });

  it('hand-built from print-msdp.c: a Source-Active message prints its entry count and flags attached data', () => {
    const bytes = [1, 0, 40, 2, ...new Array(36).fill(0)];
    expect(msdpText(bytes, bytes.length, 0, names, () => '')).toBe(': msdp SA 2 entries [w/data]');
  });

  it('hand-built from print-msdp.c: a Keepalive prints one word and -v adds the length', () => {
    expect(msdpText([4, 0, 3], 3, 0, names, () => '')).toBe(': msdp Keepalive');
    expect(msdpText([4, 0, 3], 3, 1, names, () => '')).toBe(': msdp [len 3] Keepalive');
  });

  it('hand-built from print-msdp.c: a first byte that is no message type is reported as truncated, as the C does', () => {
    expect(msdpText([0, 0, 3], 3, 0, names, () => '')).toBe(': msdp [|msdp]');
  });

  it('hand-built from print-sip.c: a request line is named SIP and its first line is shown', () => {
    const bytes = Array.from('INVITE sip:bob@example.com SIP/2.0\r\n').map((c) => c.charCodeAt(0));
    expect(sipText(bytes, bytes.length, 0)).toBe('SIP: INVITE sip:bob@example.com SIP/2.0');
  });

  const render = (transport: number[], protocol: 17 | 6): string => {
    const total = 20 + transport.length;
    const header = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, protocol, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
    const frame = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...header, ...transport];
    const invocation = parseInvocation(['-n']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const bytes = Uint8Array.from(frame);
    const decoded = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
  };
  const udp = (port: number, payload: number[]): number[] => [port >> 8, port & 255, port >> 8, port & 255, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0, ...payload];
  const tcp = (port: number, payload: number[]): number[] => [0x13, 0xc4, port >> 8, port & 255, 0, 0, 0, 1, 0, 0, 0, 1, 0x50, 0x18, 0xff, 0xff, 0, 0, 0, 0, ...payload];

  it('wiring: a SIP request over UDP 5060 prints no colon of its own after the ports', () => {
    const payload = Array.from('INVITE sip:bob@example.com SIP/2.0\r\n').map((c) => c.charCodeAt(0));
    expect(render(udp(5060, payload), 17)).toContain('10.0.0.1.5060 > 10.0.0.2.5060: SIP: INVITE');
  });

  it('wiring: a timed message over UDP 525 is printed by the timed printer', () => {
    expect(render(udp(525, [3, 1, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, ...nameBytes('ntp1')]), 17)).toContain('10.0.0.1.525 > 10.0.0.2.525: TSP_MASTERREQ vers 1 seq 9 name ntp1');
  });

  it('wiring: an MSDP Keepalive over TCP 639 is printed by the MSDP printer', () => {
    expect(render(tcp(639, [4, 0, 3]), 6)).toContain('length 3: msdp Keepalive');
  });
});

describe('BEEP, built from the C of tcpdump 4.99.4', () => {
  it('hand-built from print-beep.c: the keywords of the frame types are named, MSG and END only when a NUL follows as strncmp requires', () => {
    expect(beepText([0x52, 0x50, 0x59, 0x20, 0x31], 5)).toBe(' BEEP RPY');
    expect(beepText([0x4d, 0x53, 0x47, 0x00], 4)).toBe(' BEEP MSG');
    expect(beepText([0x4d, 0x53, 0x47, 0x20], 4)).toBe(' BEEP (payload or undecoded)');
  });

  it('hand-built from print-beep.c: fewer than four bytes are undecoded', () => {
    expect(beepText([0x52, 0x50, 0x59], 3)).toBe(' BEEP (payload or undecoded)');
  });
});
