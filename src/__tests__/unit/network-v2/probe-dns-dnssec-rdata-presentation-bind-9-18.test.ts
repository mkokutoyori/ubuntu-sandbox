/**
 * DNSKEY, DS, RRSIG and NSEC data as dig and host print them, ported from the totext functions of BIND 9.18.12 (lib/dns/rdata/generic/key_25.c generic_totext_key, ds_43.c
 * generic_totext_ds, rrsig_46.c totext_rrsig, nsec_47.c totext_nsec; lib/dns/rdata.c dns_rdata_tofmttext: without +multiline the word width is 60 and the line break one space, so the
 * base64 key and signature and the hex digest are cut every 56 characters with a space; dns_time32_totext is YYYYMMDDHHMMSS; isc_hex_totext is upper case). `formatRdata` answered an
 * empty string for these four types, the line of a signed answer ended after the type name. Not built: HINFO, LOC, NAPTR, CAA (no record data type in the codec).
 * Discriminated with git stash on src/network: 4 of the 5 cases fall; the witness (an A record) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { formatRdata, formatRecordLine } from '@/network/devices/linux/commands/dns/RecordFormat';
import { generateZoneKey, makeDsForKey } from '@/network/dns/dnssec/DnsKey';
import { makeARecord, makeNsecRecord, makeRrsigRecord } from '@/network/dns/wire/ResourceRecord';
import { RRType } from '@/network/dns/wire/RRType';

describe('DNSSEC record data presentation (BIND 9.18 totext)', () => {
  it('WITNESS: an A record is its address', () => {
    expect(formatRdata(makeARecord('www.example.com', 300, '192.0.2.1'))).toBe('192.0.2.1');
  });

  it('DNSKEY: flags protocol algorithm then the key cut every 56 characters', () => {
    const key = generateZoneKey('example.com', 'ksk', 3600);
    const text = formatRdata(key);
    expect(text).toMatch(/^257 3 13 [A-Za-z0-9+/]{1,56}(?: [A-Za-z0-9+/=]{1,56})*$/);
    expect(text.split(' ').slice(3).join('')).toBe(key.data.publicKey);
    expect(text.split(' ').slice(3, -1).every(group => group.length === 56)).toBe(true);
  });

  it('DS: key tag, algorithm, digest type, then the upper-case hex digest cut every 56 characters', () => {
    const ds = makeDsForKey('example.com', 3600, generateZoneKey('example.com', 'ksk', 3600));
    const text = formatRdata(ds);
    const [tag, algorithm, digestType, ...groups] = text.split(' ');
    expect([Number(tag), Number(algorithm), Number(digestType)]).toEqual([ds.data.keyTag, 13, 2]);
    expect(groups.join('')).toBe(ds.data.digest.toUpperCase());
    expect(groups[0]).toHaveLength(56);
    expect(groups).toHaveLength(2);
  });

  it('RRSIG: type covered, algorithm, labels, original TTL, expiration and inception as YYYYMMDDHHMMSS, key tag, signer, signature', () => {
    const rrsig = makeRrsigRecord('www.example.com', 300, {
      typeCovered: RRType.A, algorithm: 13, labels: 3, originalTtl: 300, expiration: 1_790_000_000, inception: 1_780_000_000,
      keyTag: 12345, signerName: 'example.com', signature: 'AAAA'.repeat(30),
    });
    expect(formatRdata(rrsig)).toBe(`A 13 3 300 20260921141320 20260528202640 12345 example.com. ${'A'.repeat(56)} ${'A'.repeat(56)} ${'A'.repeat(8)}`);
  });

  it('NSEC: the next name and the type names in numeric order', () => {
    const nsec = makeNsecRecord('example.com', 3600, 'www.example.com', [RRType.RRSIG, RRType.A, RRType.NS, RRType.SOA, RRType.NSEC]);
    expect(formatRdata(nsec)).toBe('www.example.com. A NS SOA RRSIG NSEC');
    expect(formatRecordLine(nsec)).toContain('NSEC');
  });
});
