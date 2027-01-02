/*
 * The text of `ipconfig /displaydns` against published captures:
 * - `No records of type AAAA`: serverfault.com/questions/256603,
 *   stackoverflow.com/questions/38383688;
 * - `CNAME Record  . . . . :`, two empty lines between two names:
 *   stackoverflow.com/questions/24356210;
 * - `A (Host) Record . . . :` and the end of the output, byte for byte:
 *   stackoverflow.com/questions/16175192;
 * - `AAAA Record . . . . . :`: serverfault.com/questions/788800;
 * - `PTR Record  . . . . . :`: github.com/mubix/post-exploitation-wiki,
 *   windows/windows_cmd_network.md;
 * - an answer of several records under one name, Data Length 8 for a name on
 *   a 64-bit Windows: ipconfig.co.uk;
 * - `Could not display the DNS Resolver Cache.` when nothing is held:
 *   forums.majorgeeks.com, "How to flush your DNS cache".
 * No capture shows SRV, MX, NS, SOA or TXT: their label follows the pattern
 * of the three others and is not asserted here.
 *
 * DISCRIMINATION: on the code of d1db45531, 6 of 7 cases fall; the one that
 * passes on both sides is the witness, `Name does not exist.`.
 */
import { describe, it, expect } from 'vitest';
import { renderDisplayDns, dnsCacheRowsOf } from '@/network/devices/windows/dnsClientCache';
import type { DnsCacheRecordView } from '@/network/dns/resolver/DnsCache';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { RRType } from '@/network/dns/wire/RRType';

const held = (entry: string, type: string, typeNumber: number, data: string, name = entry): DnsCacheRecordView =>
  ({ entry, name, type, typeNumber, ttl: 173, data, negative: false });
const absent = (entry: string, typeNumber: number, rcode: number): DnsCacheRecordView =>
  ({ entry, name: entry, type: '', typeNumber, ttl: 60, data: '', negative: true, rcode });
const shown = (...views: DnsCacheRecordView[]): string[] => renderDisplayDns(dnsCacheRowsOf(views)).split('\n');

const RULE = `    ${'-'.repeat(40)}`;

describe('ipconfig /displaydns', () => {
  it('an address', () => {
    expect(shown(held('localhost', 'A', RRType.A, '127.0.0.1'))).toEqual([
      '', 'Windows IP Configuration', '',
      '    localhost', RULE,
      '    Record Name . . . . . : localhost',
      '    Record Type . . . . . : 1',
      '    Time To Live  . . . . : 173',
      '    Data Length . . . . . : 4',
      '    Section . . . . . . . : Answer',
      '    A (Host) Record . . . : 127.0.0.1',
    ]);
  });

  it('an IPv6 address and a reverse name', () => {
    expect(shown(held('localhost', 'AAAA', RRType.AAAA, '::1')).at(-1)).toBe('    AAAA Record . . . . . : ::1');
    expect(shown(held('1.0.0.127.in-addr.arpa', 'PTR', RRType.PTR, 'localhost')).at(-1)).toBe('    PTR Record  . . . . . : localhost');
  });

  it('an alias and its target are one answer under one name', () => {
    expect(shown(
      held('www.bbc.co.uk', 'CNAME', RRType.CNAME, 'www.bbc.net.uk'),
      held('www.bbc.co.uk', 'A', RRType.A, '212.58.237.253', 'www.bbc.net.uk'),
    ).slice(3)).toEqual([
      '    www.bbc.co.uk', RULE,
      '    Record Name . . . . . : www.bbc.co.uk',
      '    Record Type . . . . . : 5',
      '    Time To Live  . . . . : 173',
      '    Data Length . . . . . : 8',
      '    Section . . . . . . . : Answer',
      '    CNAME Record  . . . . : www.bbc.net.uk',
      '',
      '    Record Name . . . . . : www.bbc.net.uk',
      '    Record Type . . . . . : 1',
      '    Time To Live  . . . . : 173',
      '    Data Length . . . . . : 4',
      '    Section . . . . . . . : Answer',
      '    A (Host) Record . . . : 212.58.237.253',
    ]);
  });

  it('two names, and the two address types of one name, are two entries two empty lines apart', () => {
    const lines = shown(held('localhost', 'A', RRType.A, '127.0.0.1'), held('localhost', 'AAAA', RRType.AAAA, '::1'));
    const second = lines.lastIndexOf('    localhost');
    expect(lines.slice(second - 3, second + 2)).toEqual(['    A (Host) Record . . . : 127.0.0.1', '', '', '    localhost', RULE]);
  });

  it('a name without records of the type asked says so, and nothing else', () => {
    expect(shown(absent('domain-name', RRType.AAAA, DnsRcode.NOERROR)).slice(3)).toEqual(['    domain-name', RULE, '    No records of type AAAA']);
  });

  it('a name that does not exist', () => {
    expect(shown(absent('nowhere.lab', RRType.A, DnsRcode.NXDOMAIN)).slice(3)).toEqual(['    nowhere.lab', RULE, '    Name does not exist.']);
  });

  it('an empty cache', () => {
    expect(shown()).toEqual(['', 'Windows IP Configuration', '', 'Could not display the DNS Resolver Cache.']);
  });
});
