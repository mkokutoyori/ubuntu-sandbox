/**
 * `dig +multiline` ported from BIND 9.18.12: bin/dig/dig.c printmessage (style flags OMIT_OWNER, OMIT_CLASS, REL_DATA, OMIT_TTL, TTL, MULTILINE, RRCOMMENT and the columns 24/24/24/32/80/8),
 * lib/dns/masterdump.c rdataset_totext (owner printed on the first record of an rrset only, TTL and class on every record, INDENT_TO columns), lib/dns/rdata/generic/soa_6.c totext_soa
 * (`%-10lu ; name`, the durations in weeks, days, hours, minutes and seconds, the closing parenthesis on its own line), key_25.c (base64 cut every 44 characters, `) ; KSK; alg = ... ; key id = n`),
 * ds_43.c and rrsig_46.c. The option was accepted and ignored. Not built: the other rdata types with a multi-line form (NSEC3, TLSA, CAA...), +nocrypto, +rrcomments.
 * Discriminated with git stash on src/network: 4 of the 5 cases fall; the witness (+nomultiline keeps the one-line layout) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { formatRecordLinesMultiline } from '@/network/devices/linux/commands/dns/RecordFormat';
import { generateZoneKey, makeDsForKey, keyTagOf } from '@/network/dns/dnssec/DnsKey';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const vfsOf = (machine: LinuxPC | LinuxServer): VirtualFileSystem => (machine as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

async function lab(): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'NS1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
  vfsOf(server).writeFile('/etc/bind/named.conf', 'options { directory "/var/cache/bind"; recursion no; allow-query { any; }; };\nzone "bank.test" { type primary; file "/etc/bind/db.bank.test"; };\n', 0, 0, 0o022);
  vfsOf(server).writeFile('/etc/bind/db.bank.test', '$TTL 300\n@ IN SOA ns1.bank.test. root.bank.test. 2026010101 7200 3600 1209600 86400\n@ IN NS ns1.bank.test.\nns1 IN A 10.0.1.10\nwww IN A 10.0.1.80\nwww IN A 10.0.1.81\n', 0, 0, 0o022);
  await server.executeCommand('systemctl start named');
  return pc;
}

describe('dig +multiline', () => {
  it('SOA: one field per line with its name and its duration, the parenthesis on its own line', async () => {
    const pc = await lab();
    expect(await pc.executeCommand('dig @10.0.1.10 bank.test SOA +multiline +noall +answer')).toBe([
      'bank.test.\t\t300 IN SOA ns1.bank.test. root.bank.test. (',
      '\t\t\t\t2026010101 ; serial',
      '\t\t\t\t7200       ; refresh (2 hours)',
      '\t\t\t\t3600       ; retry (1 hour)',
      '\t\t\t\t1209600    ; expire (2 weeks)',
      '\t\t\t\t86400      ; minimum (1 day)',
      '\t\t\t\t)',
    ].join('\n'));
  });

  it('the owner of the second record of an rrset is omitted, the TTL and the class are not', async () => {
    const pc = await lab();
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test A +multiline +noall +answer')).toBe([
      'www.bank.test.\t\t300 IN A 10.0.1.80',
      '\t\t\t300 IN A 10.0.1.81',
    ].join('\n'));
  });

  it('WITNESS: +nomultiline keeps the one-line layout', async () => {
    const pc = await lab();
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test A +multiline +nomultiline +noall +answer')).toBe([
      'www.bank.test.\t\t300\tIN\tA\t10.0.1.80',
      'www.bank.test.\t\t300\tIN\tA\t10.0.1.81',
    ].join('\n'));
  });

  it('DNSKEY: the key is cut every 44 characters and the comment names the role, the algorithm and the key id', () => {
    const key = generateZoneKey('bank.test', 'ksk', 300);
    const [line] = formatRecordLinesMultiline([key]);
    const body = line.split('\n');
    expect(body[0]).toMatch(/^bank\.test\.\t\t300 IN DNSKEY 257 3 13 \($/);
    expect(body.slice(1, -1).map(text => text.replace(/^\t{4}/, '')).join('')).toBe(key.data.publicKey);
    expect(body.slice(1, -2).every(text => text.replace(/^\t{4}/, '').length === 44)).toBe(true);
    expect(body[body.length - 1]).toBe(`\t\t\t\t) ; KSK; alg = ECDSAP256SHA256 ; key id = ${keyTagOf(key.data)}`);
  });

  it('DS: the digest is cut every 44 hexadecimal characters and closed by a space and a parenthesis', () => {
    const ds = makeDsForKey('bank.test', 300, generateZoneKey('bank.test', 'ksk', 300));
    const [line] = formatRecordLinesMultiline([ds]);
    const body = line.split('\n');
    expect(body[0]).toMatch(/^bank\.test\.\t\t300 IN DS \d+ 13 2 \($/);
    expect(body.slice(1).map(text => text.replace(/^\t{4}/, '')).join('')).toBe(`${ds.data.digest.toUpperCase()} )`);
    expect(body[1].replace(/^\t{4}/, '')).toHaveLength(44);
  });
});
