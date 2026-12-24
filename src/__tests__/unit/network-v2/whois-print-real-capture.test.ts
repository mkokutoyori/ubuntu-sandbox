/**
 * WHOIS against tests/whois.pcap, tests/whois.out and tests/whois-v.out of the tcpdump 4.99.4 source tree (a whois query for example.com to the IANA server, its reply,
 * the TCP handshake and the close, read back from the frames' bytes in capture order so that the relative sequence numbers follow). The real text, plain and -v, is the
 * authority for the WHOIS branch of print-tcp.c and print-whois.c; the line printer is the one SMTP and FTP already use.
 *
 * Before the change the payload of port 43 printed nothing after `length N`: the two data-carrying frames fall in both verbosities (the witness, the handshake and
 * acknowledgements of the same capture, passes either way and proves the extraction sound).
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-whois-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { hex: string; texts: { plain: string; verbose: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function renderAll(flags: string[], key: 'plain' | 'verbose'): { expected: string; actual: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return (vectors as Vector[]).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    return { expected: vector.texts[key], actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, '') };
  });
}

describe('WHOIS against a real capture', () => {
  it('witness: the capture holds the handshake, the query, the reply and the close', () => {
    expect((vectors as Vector[]).length).toBeGreaterThanOrEqual(8);
    expect(renderAll([], 'plain')[0].actual).toBe(renderAll([], 'plain')[0].expected);
  });

  it('prints every frame like tcpdump -n', () => {
    renderAll([], 'plain').forEach(({ expected, actual }, index) => expect(actual, `frame ${index + 1}`).toBe(expected));
  });

  it('prints every frame like tcpdump -n -v', () => {
    renderAll(['-v'], 'verbose').forEach(({ expected, actual }, index) => expect(actual, `frame ${index + 1}`).toBe(expected));
  });
});
