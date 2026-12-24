/**
 * The TFTP printer against what the real tcpdump 4.99.4 printed.
 *
 * The seven datagrams come from tests/tftp.pcap with tests/tftp-T.out (`-T tftp`, which forces the decoding that port 69 alone triggers only for the
 * request): a RRQ for "file1" in octet mode, then DATA blocks of 516 and 109 bytes and their ACKs (fixture tcpdump-tftp-vectors-4.99.4.json, extracted
 * by scripts/tcpdump/extract_udp_vectors.py). They are the authority; print-tftp.c (same tag) is the reference for the forms the capture does not hold:
 * WRQ with options, OACK, ERROR, an unknown opcode and the truncated forms.
 *
 * Before the change the printer did not exist: the module is absent and all 12 cases fall. The witness that the vectors are sound is the real DATA
 * block, whose text needs no string table.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-tftp-vectors-4.99.4.json';
import { tftpText } from '@/network/devices/linux/network/tcpdump/TcpdumpTftp';

interface Vector { sourcePort: number; destinationPort: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function ascii(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

describe('TFTP printer against a real capture', () => {
  (vectors as Vector[]).forEach((vector, index) => {
    it(`prints datagram ${index + 1} of the capture as the real tool did`, () => {
      const bytes = bytesOf(vector.hex);
      expect(tftpText(bytes, bytes.length)).toBe(vector.text);
    });
  });

  it('prints a write request with its options', () => {
    const bytes = [0, 2, ...ascii('a.bin'), 0, ...ascii('octet'), 0, ...ascii('blksize'), 0, ...ascii('1024'), 0];
    expect(tftpText(bytes, bytes.length)).toBe(`TFTP, length ${bytes.length}, WRQ "a.bin" octet blksize 1024`);
  });

  it('prints an option acknowledgement', () => {
    const bytes = [0, 6, ...ascii('tsize'), 0, ...ascii('512'), 0];
    expect(tftpText(bytes, bytes.length)).toBe(`TFTP, length ${bytes.length}, OACK tsize 512`);
  });

  it('prints an error with its name and message', () => {
    const bytes = [0, 5, 0, 1, ...ascii('File not found'), 0];
    expect(tftpText(bytes, bytes.length)).toBe(`TFTP, length ${bytes.length}, ERROR ENOTFOUND "File not found"`);
  });

  it('stops at an opcode it does not know', () => {
    expect(tftpText([0, 9, 1, 2], 4)).toBe('TFTP, length 4, tftp-#9');
  });

  it('flags a request cut inside its file name', () => {
    expect(tftpText([0, 1, ...ascii('fi')], 4)).toBe('TFTP, length 4, RRQ "fi" [|tftp]');
  });
});
