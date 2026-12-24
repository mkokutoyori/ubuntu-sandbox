/**
 * The Telnet printer against what the real tcpdump 4.99.4 printed.
 *
 * The vector is tests/telnet-iac-check-oobr.pcap with its output (fixture tcpdump-telnet-vectors-4.99.4.json: the first 1200 bytes of the 65469-byte
 * segment and the first 4000 characters of what the real tool printed for the whole of it): a segment of nothing but option negotiations, with
 * DONT OLD-ENVIRON, sub-negotiations that go to the end of the data with no terminating IAC SE, and hexadecimal values. It is the authority;
 * print-telnet.c (same tag) is the reference for the forms the capture does not hold. The cut of the segment is not at a command boundary: the
 * printer must stop at the last whole command, so what it prints (without its closing bracket) matches, character for character, the beginning of what the real tool printed that the fixture keeps.
 *
 * Before the change the printer did not exist: the module is absent and all cases fall. The witness is the segment without IAC, which prints
 * nothing in both worlds.
 */
import { describe, expect, it } from 'vitest';
import vector from '../../support/oracle/tcpdump-telnet-vectors-4.99.4.json';
import { telnetText } from '@/network/devices/linux/network/tcpdump/TcpdumpTelnet';

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

describe('Telnet printer', () => {
  it('prints the commands of the real capture as the real tool did', () => {
    const bytes = bytesOf(vector.hex);
    const printed = telnetText(bytes, vector.declaredLength);
    expect(printed.startsWith(' [telnet DONT OLD-ENVIRON, SB TERMINAL TYPE SEND SE')).toBe(true);
    expect(printed.endsWith(']')).toBe(true);
    const shared = Math.min(printed.length - 1, vector.expectedPrefix.length);
    expect(shared).toBeGreaterThan(3000);
    expect(printed.slice(0, shared)).toBe(vector.expectedPrefix.slice(0, shared));
  });

  it('witness: a segment that does not start with IAC prints nothing', () => {
    expect(telnetText([0x68, 0x69], 2)).toBe('');
  });

  it('prints a plain option negotiation', () => {
    expect(telnetText([255, 253, 24, 255, 251, 1], 6)).toBe(' [telnet DO TERMINAL TYPE, WILL ECHO]');
  });

  it('prints an escaped IAC and a command without argument', () => {
    expect(telnetText([255, 255, 255, 241], 4)).toBe(' [telnet IAC IAC, NOP]');
  });

  it('names an option it does not know in hexadecimal', () => {
    expect(telnetText([255, 251, 200], 3)).toBe(' [telnet WILL 0xc8]');
  });

  it('prints a sub-negotiation with its qualifier and its data', () => {
    expect(telnetText([255, 250, 24, 1, 255, 240], 6)).toBe(' [telnet SB TERMINAL TYPE SEND SE]');
    expect(telnetText([255, 250, 31, 0, 80, 0, 24, 255, 240], 9)).toBe(' [telnet SB NAWS IS 0x50 0 0x18 SE]');
  });

  it('stops at a command cut short by the end of the segment', () => {
    expect(telnetText([255, 251, 1, 255], 4)).toBe(' [telnet WILL ECHO]');
  });
});
