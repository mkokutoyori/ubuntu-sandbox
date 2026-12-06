/**
 * The syslog printer against what the real tcpdump 4.99.4 printed.
 *
 * The datagrams come from tests/syslog_udp.pcap with tests/syslog-v.out (-v), taken with `logger` and `rsyslog`: an RFC 3164 message with the NUL
 * that `logger` appends (printed as ^@), another facility and severity, and an RFC 5424-style timestamp (fixture tcpdump-syslog-vectors-4.99.4.json,
 * extracted by scripts/tcpdump/extract_udp_vectors.py). They are the authority; print-syslog.c (same tag) is the reference for the one-line form
 * and for the refusals (no `<`, no `>`, more than three digits).
 *
 * Before the change the printer did not exist: the module is absent and all datagram cases fall. The witnesses are the refusal cases, which a
 * reading of the C source settles without a capture.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-syslog-vectors-4.99.4.json';
import { syslogText } from '@/network/devices/linux/network/tcpdump/TcpdumpSyslog';

interface Vector { hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function ascii(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

describe('syslog printer against a real capture', () => {
  (vectors as Vector[]).forEach((vector, index) => {
    it(`prints datagram ${index + 1} as the real tool did`, () => {
      const bytes = bytesOf(vector.hex);
      expect(syslogText(bytes, bytes.length, 1)).toBe(vector.text);
    });
  });

  it('prints the one-line form without verbose', () => {
    const bytes = ascii('<165>msg');
    expect(syslogText(bytes, bytes.length, 0)).toBe('SYSLOG local4.notice, length: 8');
  });

  it('witness: a datagram that does not start with < is invalid', () => {
    expect(syslogText(ascii('hello'), 5, 1)).toBe(' (invalid)');
  });

  it('witness: a priority with no closing > is invalid', () => {
    expect(syslogText(ascii('<13 hello'), 9, 1)).toBe(' (invalid)');
  });

  it('names a facility it does not know', () => {
    const bytes = ascii('<999>x');
    expect(syslogText(bytes, bytes.length, 0)).toBe('SYSLOG unknown (124).debug, length: 6');
  });

  it('refuses a priority of four digits as the C code does', () => {
    expect(syslogText(ascii('<1000>x'), 7, 1)).toBe(' (invalid)');
  });
});
