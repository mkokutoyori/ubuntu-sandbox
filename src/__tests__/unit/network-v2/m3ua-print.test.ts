/**
 * print-m3ua.c at tcpdump 4.99.4 (MTP3 User Adaptation, carried by SCTP payload protocol 3 and printed at -vv). The real capture isup.pcap is read through the SCTP printer in
 * sctp-print.test.ts (six Transfer Data messages); the other message classes and parameters are built from the tables and format strings of print-m3ua.c. One behaviour is the C's own and
 * kept: tag_value_print() is handed the start of the parameter, not its value, so Network Appearance, Routing Context and Correlation ID print the tag and length words, not the value.
 */
import { describe, expect, it } from 'vitest';
import { m3uaText } from '@/network/devices/linux/network/tcpdump/TcpdumpM3ua';

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function parameter(tag: number, body: number[]): number[] {
  const length = 4 + body.length;
  const padding = (4 - (length % 4)) % 4;
  return [tag >> 8, tag & 255, length >> 8, length & 255, ...body, ...Array(padding).fill(0)];
}

function message(messageClass: number, type: number, parameters: number[][], version = 1): number[] {
  const body = parameters.flat();
  return [version, 0, messageClass, type, ...word(8 + body.length), ...body];
}

function print(bytes: number[]): string {
  return m3uaText(bytes, bytes.length);
}

describe('M3UA, from print-m3ua.c', () => {
  it('hand-built: an ASP Up message names its class and type', () => {
    expect(print(message(3, 1, []))).toBe('\n\t\tASP Up Message');
  });

  it('hand-built: every class has its own message table', () => {
    expect(print(message(0, 1, []))).toBe('\n\t\tManagement Notify Message');
    expect(print(message(2, 1, []))).toBe('\n\t\tSS7 Destination Unavailable Message');
    expect(print(message(4, 3, []))).toBe('\n\t\tASP Active Acknowledgement Message');
    expect(print(message(9, 2, []))).toBe('\n\t\tRouting Key Management Registration Response Message');
  });

  it('hand-built: an unknown type or class is printed with its number', () => {
    expect(print(message(3, 99, []))).toBe('\n\t\tASP Unknown (0x63) Message');
    expect(print(message(7, 1, []))).toBe('\n\t\tUnknown message class 7');
  });

  it('hand-built: a version other than 1 prints nothing', () => {
    expect(print(message(3, 1, [], 2))).toBe('');
  });

  it('hand-built: a parameter without a decoder prints its total length', () => {
    expect(print(message(1, 1, [parameter(0x0210, [1, 2, 3, 4, 5, 6])]))).toBe('\n\t\tTransfer Data Message\n\t\t\tProtocol Data: (length 10)');
  });

  it('hand-built: a parameter tag without a name is printed in hexadecimal', () => {
    expect(print(message(3, 1, [parameter(0x0002, [1, 2])]))).toBe('\n\t\tASP Up Message\n\t\t\tUnknown Parameter (0x0002): (length 6)');
  });

  it('hand-built: the routing context prints the tag and length words, as the C hands it the parameter and not its value', () => {
    expect(print(message(1, 1, [parameter(0x0006, word(7))]))).toBe('\n\t\tTransfer Data Message\n\t\t\tRouting Context: 0x00060008');
  });

  it('hand-built: a parameter that must hold a value but has none is invalid', () => {
    expect(print(message(1, 1, [parameter(0x0200, [])]))).toBe('\n\t\tTransfer Data Message\n\t\t\tNetwork Appearance:  (invalid)');
  });

  it('hand-built: several parameters are printed one per line, padding included', () => {
    expect(print(message(3, 1, [parameter(0x0011, word(1)), parameter(0x0004, [0x61, 0x62, 0x63])]))).toBe(
      '\n\t\tASP Up Message\n\t\t\tASP Identifier: (length 8)\n\t\t\tINFO String: (length 7)',
    );
  });

  it('hand-built: a length that disagrees with the payload size is reported and the parameters are not read', () => {
    const bytes = message(3, 1, [parameter(0x0011, word(1))]);
    bytes[7] = 40;
    expect(print(bytes)).toBe('\n\t\tASP Up Message\n\t\t\t@@@@@@ Corrupted length 40 of message @@@@@@');
  });

  it('hand-built: a payload shorter than the common header is invalid', () => {
    expect(print([1, 0, 3, 1, 0, 0])).toBe(' (invalid)');
  });

  it('hand-built: a parameter header cut by the message end is invalid', () => {
    const bytes = message(3, 1, []);
    const cut = [...bytes, 0, 4, 0];
    cut[7] = 11;
    expect(print(cut)).toBe('\n\t\tASP Up Message (invalid)');
  });

  it('hand-built: a parameter shorter than its own header is invalid after its name', () => {
    const bytes = message(3, 1, [[0x00, 0x11, 0x00, 0x02, 0, 0, 0, 0]]);
    expect(print(bytes)).toBe('\n\t\tASP Up Message\n\t\t\tASP Identifier:  (invalid)');
  });

  it('hand-built: a payload cut by the end of the capture is truncated after what was printed', () => {
    const bytes = message(3, 1, [parameter(0x0011, word(1))]);
    expect(m3uaText(bytes.slice(0, 12), bytes.length)).toBe('\n\t\tASP Up Message\n\t\t\tASP Identifier:  [|m3ua]');
  });
});
