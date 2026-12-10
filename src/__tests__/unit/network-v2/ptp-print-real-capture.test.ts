/**
 * PTP against tests/ptp.pcap (UDP 319 and 320, multicast 224.0.1.129), ptp_corrections.pcap (unicast, non-zero corrections and domain) and ptp_ethernet.pcap
 * (EtherType 0x88F7, -e) with their .out files of the tcpdump 4.99.4 source tree: 213 IEEE 1588-2008 messages (sync, follow up, delay request and response, announce,
 * and the peer delay and signalling messages the long Ethernet capture holds). The captured frames and the text of the real tool are the authority for print-ptp.c
 * and the PTP EtherType name of print-ether.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The cases built by hand from the C
 * structures (management message, whose four fields read the same byte, version 1, truncation) say so in their names.
 *
 * Before the change the UDP datagrams printed as bare UDP and the Ethernet frames as an unknown EtherType: every real case falls. The witness is the count: 213
 * frames read off the real outputs themselves.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ptp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { isPtpPort, ptpText } from '@/network/devices/linux/network/tcpdump/TcpdumpPtp';

interface Vector { capture: string; hex: string; texts: { plain: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];

function render(capture: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === capture).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, ''), expected: vector.texts.plain };
  });
}

function header(first: number, type: number, extra: number[] = []): number[] {
  return [first, 2, 0, 44 + extra.length, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 9, 0, 10, 0, type, ...extra];
}

describe('PTP against a real capture', () => {
  it('witness: the three captures hold 213 messages', () => {
    expect(real).toHaveLength(213);
  });

  for (const [capture, flags] of [['ptp', []], ['ptp_corrections', []], ['ptp_ethernet', ['-e']]] as const) {
    it(`prints every message of ${capture} like tcpdump -n${flags.length ? ` ${flags.join(' ')}` : ''}`, () => {
      const rendered = render(capture, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('listens on the event and general ports, from print-udp.c', () => {
    expect([319, 320, 321].map(isPtpPort)).toEqual([true, true, false]);
  });

  it('refuses a message shorter than the header and names version 1 without decoding it, from print-ptp.c', () => {
    expect(ptpText([2, 2], 20)).toBe(' [length 20 < 34] (invalid)');
    expect(ptpText([0, 1, ...new Array<number>(40).fill(0)], 42)).toBe('PTPv1 (not implemented)');
    expect(ptpText([0, 3, ...new Array<number>(40).fill(0)], 42)).toBe('PTPv3');
  });

  it('marks a message cut inside its body truncated, from print-ptp.c', () => {
    const cut = header(0x00, 0).slice(0, 36);
    expect(ptpText(cut, 44)).toMatch(/, log message interval : 0, originTimeStamp : \[\|ptp\]$/);
  });

  it('prints a management message whose four fields all read the first byte of the body, from print-ptp.c', () => {
    const message = ptpText(header(0x0d, 4, [0x11, 1, 2, 3, 4, 5, 6, 7, 0, 9, 0, 0]), 46);
    expect(message).toContain(', port identity : 0x1101020304050607, port id : 9');
    expect(message).toContain(', , start boundary hops  17, , boundary hops  17, , flags  0x11, , reserved  0x11');
  });

  it('prints a peer delay request with its timestamp and port identity, from print-ptp.c', () => {
    const body = [0, 0, 0, 0, 0, 7, 0, 0, 0, 8, 1, 2, 3, 4, 5, 6, 7, 8, 0, 3];
    expect(ptpText(header(0x02, 5, body), 64)).toContain(', preciseOriginTimeStamp : 7 seconds, 8 nanoseconds, port identity : 0x102030405060708, port id : 3');
  });

  it('forces the PTP printer on a datagram of another port with -T ptp, as print-udp.c does for PT_PTP', () => {
    const vector = real.find((candidate) => candidate.capture === 'ptp')!;
    const bytes = bytesOf(vector.hex);
    bytes[34] = 0x0f;
    bytes[35] = 0xa0;
    bytes[36] = 0x0f;
    bytes[37] = 0xa1;
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    const bare = parseInvocation(['-n', '-K']);
    const forced = parseInvocation(['-n', '-K', '-T', 'ptp']);
    if (bare.kind !== 'capture' || forced.kind !== 'capture') throw new Error('options refused');
    const plain = formatFrame(frame, bare.options, new TcpdumpRenderState());
    const printed = formatFrame(frame, forced.options, new TcpdumpRenderState());
    expect(plain).toContain('UDP, length 44');
    expect(printed).toContain('.4001: PTPv2, v1 compat : no, msg type :');
  });
});
