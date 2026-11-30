/**
 * MPTCP against tests/mptcp-v0.pcap, mptcp-v1.pcap, mptcp-fclose.pcap, mptcp-aa-v1.pcap, mptcp-aa-echo.pcap and mptcp-dss-oobr.pcap with their .out files of
 * the tcpdump 4.99.4 source tree: 322 TCP segments carrying the MPTCP option (kind 30) of RFC 6824 and RFC 8684 in its subtypes MP_CAPABLE (v0 and v1, with and
 * without checksum, one and two keys), MP_JOIN (SYN, SYN/ACK, ACK, backup), DSS (every combination of ack, sequence, checksum and fin), ADD_ADDR (v0 and v1, echo,
 * IPv4 and IPv6, with port and HMAC), REMOVE_ADDR, MP_PRIO, MP_FAIL and MP_FASTCLOSE, and one fuzzed DSS option with a length too short. The captured frames
 * and the text of the real tool, whole segments read in capture order so that the relative sequence numbers follow, are the authority for print-mptcp.c and for
 * the option dispatch of print-tcp.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py, which now turns Linux cooked captures
 * into Ethernet frames. The cases built by hand from the C structures say so in their names.
 *
 * Before the change the option printed as raw hex (mptcp 0x...): every segment carrying one falls. The fuzzed capture also measured a defect of the checksum
 * token: its segment is cut one byte short by the snaplen, where tcpdump cannot verify the checksum and writes none, and the simulator wrote "(correct)". The witness is the plain segments of the same captures
 * (handshake without MPTCP, bare acknowledgements), which print the same before and after.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-mptcp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { mptcpText } from '@/network/devices/linux/network/tcpdump/TcpdumpMptcp';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { plain: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;

function renderCapture(label: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === label).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, ''), expected: vector.texts.plain };
  });
}

const CAPTURES = ['mptcp-v0', 'mptcp-v1', 'mptcp-fclose', 'mptcp-aa-v1', 'mptcp-aa-echo', 'mptcp-dss-oobr'];

describe('MPTCP against a real capture', () => {
  it('witness: the captures hold 322 segments and four of them carry no MPTCP option at all', () => {
    expect(real).toHaveLength(322);
    expect(real.filter((vector) => !vector.texts.plain.includes('mptcp')).length).toBe(4);
  });

  for (const label of CAPTURES) {
    it(`prints every segment of ${label} like tcpdump -n${label === 'mptcp-dss-oobr' ? ' -v' : ''}`, () => {
      const rendered = renderCapture(label, label === 'mptcp-dss-oobr' ? ['-v'] : []);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong).toEqual([]);
    });
  }

  it('prints MP_CAPABLE with its keys on a SYN and refuses it on a data segment, from print-mptcp.c', () => {
    const option = [30, 12, 0x00, 0x81, 0, 0, 0, 0, 0, 0, 0, 0x2a];
    expect(mptcpText(option, 12, 0x02, numeric)).toEqual({ text: ' 12 capable v0 csum {0x2a}', ok: true });
    expect(mptcpText(option, 12, 0x10, numeric)).toEqual({ text: ' 12 capable', ok: false });
  });

  it('names an unknown MPTCP version and refuses a length under 3, from print-mptcp.c', () => {
    expect(mptcpText([30, 4, 0x03, 0], 4, 0x02, numeric)).toEqual({ text: ' 4 capable Unknown Version (3)', ok: true });
    expect(mptcpText([30, 2], 2, 0x02, numeric)).toEqual({ text: '', ok: false });
  });

  it('prints an unknown subtype and a priority and removal, from print-mptcp.c', () => {
    expect(mptcpText([30, 3, 0xf0], 3, 0x10, numeric)).toEqual({ text: ' 3 unknown', ok: true });
    expect(mptcpText([30, 4, 0x51, 7], 4, 0x10, numeric)).toEqual({ text: ' 4 prio backup id 7', ok: true });
    expect(mptcpText([30, 3, 0x50], 3, 0x10, numeric)).toEqual({ text: ' 3 prio non-backup', ok: true });
    expect(mptcpText([30, 6, 0x40, 1, 2, 3], 6, 0x10, numeric)).toEqual({ text: ' 6 rem-addr id 1 2 3', ok: true });
  });

  it('prints an IPv6 ADD_ADDR with its port and HMAC, from print-mptcp.c', () => {
    const address = [0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    const option = [30, 30, 0x36, 2, ...address, 0x1f, 0x90, 0, 0, 0, 0, 0, 0, 0, 255];
    expect(mptcpText(option, 30, 0x10, numeric)).toEqual({ text: ' 30 add-addr v0-ip6 id 2 2001:db8::1:8080 hmac 0xff', ok: true });
  });
});
