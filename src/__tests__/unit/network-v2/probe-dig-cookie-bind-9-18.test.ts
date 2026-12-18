/**
 * DNS COOKIE (RFC 7873) as BIND 9.18.12 does it. dig (bin/dig/dighost.c): `sendcookie` is on by default (dig.c parse_args), the client cookie is the first 8 bytes of a random secret
 * (compute_cookie), `+nocookie` removes it, `+cookie=HEX` sends the given bytes, process_cookie compares the answer's first 8 bytes with what was sent and warns on a mismatch, a BADCOOKIE answer
 * that echoes the client cookie is retried with the server cookie (`;; BADCOOKIE, retrying.`, then in TCP mode on a second one) unless `+nobadcookie`, and the OPT pseudosection ends the line with
 * `(good)` for a 16-byte server part (lib/dns/message.c dns_message_pseudosectiontotext). named (lib/ns/client.c): process_cookie / compute_cookie / ns_client_addopt answer every query that carries
 * a COOKIE option with the client cookie followed by version 1, three reserved bytes, a 32-bit timestamp and the first 8 bytes of SipHash-2-4 over those 16 bytes and the client address, keyed by the
 * first 128 bits of `cookie-secret` (or a random one); a server cookie older than an hour or more than 5 minutes ahead, or computed with another secret, does not count (the other `cookie-secret`
 * lines are alternates that still do); `answer-cookie no` answers none; `require-server-cookie yes` (lib/ns/query.c ns__query_start) answers BADCOOKIE over UDP to a client cookie that is not
 * backed by a valid server cookie and answers normally over TCP; lib/bind9/check.c rejects a secret that is not 128 bits of hex. The COOKIE option sits right after NSID in the answer (addopt order).
 * Header status text: lib/dns/rcode.c knows BADCOOKIE (23) as an extended rcode, which dig printed as SERVFAIL by squeezing every code but three into NOERROR, NXDOMAIN, REFUSED or SERVFAIL.
 * Discriminated with git stash on src/network: 11 of the 12 cases fall (the answer-cookie and alternate-secret cases fall because the options are unknown and named does not start); the witness (+nocookie writes no COOKIE line whatever the server says) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { sipHash24 } from '@/network/rsyslog/SipHash';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const vfsOf = (machine: LinuxPC | LinuxServer): VirtualFileSystem => (machine as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

const SECRET = '00112233445566778899aabbccddeeff';

async function lab(options: string): Promise<{ pc: LinuxPC; server: LinuxServer }> {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'NS1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
  vfsOf(server).writeFile('/etc/bind/named.conf', `options { directory "/var/cache/bind"; recursion no; allow-query { any; }; ${options} };\nzone "bank.test" { type primary; file "/etc/bind/db.bank.test"; };\n`, 0, 0, 0o022);
  vfsOf(server).writeFile('/etc/bind/db.bank.test', '$TTL 300\n@ IN SOA ns1.bank.test. root.bank.test. 1 3600 600 86400 300\n@ IN NS ns1.bank.test.\nns1 IN A 10.0.1.10\nwww IN A 10.0.1.80\n', 0, 0, 0o022);
  await server.executeCommand('systemctl start named');
  return { pc, server };
}

const cookieOf = (output: string): string => /; COOKIE: ([0-9a-f]+)/.exec(output)?.[1] ?? '';
const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

describe('dig cookie against named', () => {
  it('WITNESS: +nocookie writes no COOKIE line even when the server would answer one', async () => {
    const { pc } = await lab('');
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test +nocookie')).not.toContain('COOKIE');
  });

  it('dig sends a client cookie by default and prints the 24-byte answer as good', async () => {
    const { pc } = await lab('');
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test')).toMatch(/\n; COOKIE: [0-9a-f]{48} \(good\)\n/);
  });

  it('the COOKIE line follows the NSID line in the OPT pseudosection', async () => {
    const { pc } = await lab('server-id "ns1";');
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test +nsid')).toMatch(/; NSID: 6e 73 31 \("ns1"\)\n; COOKIE: [0-9a-f]{48} \(good\)\n;; QUESTION SECTION:/);
  });

  it('+cookie=HEX sends exactly those 8 bytes and the answer starts with them', async () => {
    const { pc } = await lab('');
    const output = await pc.executeCommand('dig @10.0.1.10 www.bank.test +cookie=0102030405060708');
    expect(cookieOf(output)).toMatch(/^0102030405060708[0-9a-f]{32}$/);
  });

  it('the server part is version 1, three reserved bytes, the timestamp and SipHash-2-4 of them with the client address, keyed by cookie-secret', async () => {
    const { pc } = await lab(`cookie-secret "${SECRET}";`);
    const cookie = cookieOf(await pc.executeCommand('dig @10.0.1.10 www.bank.test +cookie=0102030405060708'));
    expect(cookie.slice(16, 24)).toBe('01000000');
    const header = bytes(cookie.slice(0, 32));
    const input = Uint8Array.from([...header, 10, 0, 1, 2]);
    expect(cookie.slice(32)).toBe([...sipHash24(input, bytes(SECRET))].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
  });

  it('answer-cookie no answers no cookie', async () => {
    const { pc } = await lab('answer-cookie no;');
    const output = await pc.executeCommand('dig @10.0.1.10 www.bank.test');
    expect(output).toContain('10.0.1.80');
    expect(output).not.toContain('COOKIE');
  });

  it('require-server-cookie answers BADCOOKIE with +nobadcookie and the status text of rcode 23', async () => {
    const { pc } = await lab('require-server-cookie yes;');
    const output = await pc.executeCommand('dig @10.0.1.10 www.bank.test +nobadcookie');
    expect(output).toContain('status: BADCOOKIE');
    expect(output).not.toContain('10.0.1.80');
  });

  it('require-server-cookie: dig retries BADCOOKIE with the server cookie and gets the answer', async () => {
    const { pc } = await lab('require-server-cookie yes;');
    const output = await pc.executeCommand('dig @10.0.1.10 www.bank.test');
    expect(output).toContain(';; BADCOOKIE, retrying.');
    expect(output).toContain('status: NOERROR');
    expect(output).toContain('10.0.1.80');
  });

  it('require-server-cookie is not asked of a TCP query', async () => {
    const { pc } = await lab('require-server-cookie yes;');
    const output = await pc.executeCommand('dig @10.0.1.10 www.bank.test +tcp');
    expect(output).not.toContain('BADCOOKIE');
    expect(output).toContain('10.0.1.80');
  });

  it('a server cookie made with the primary secret is accepted, one made with an unknown secret is not', async () => {
    const first = await lab(`cookie-secret "${SECRET}"; require-server-cookie yes;`);
    const full = cookieOf(await first.pc.executeCommand('dig @10.0.1.10 www.bank.test +tcp +cookie=0102030405060708'));
    const accepted = await first.pc.executeCommand(`dig @10.0.1.10 www.bank.test +nobadcookie +cookie=${full}`);
    expect(accepted).toContain('10.0.1.80');
    expect(accepted).not.toContain('BADCOOKIE');
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
    const other = await lab(`cookie-secret "ffeeddccbbaa99887766554433221100"; require-server-cookie yes;`);
    expect(await other.pc.executeCommand(`dig @10.0.1.10 www.bank.test +nobadcookie +cookie=${full}`)).toContain('status: BADCOOKIE');
  });

  it('a second cookie-secret is an alternate that still validates', async () => {
    const first = await lab(`cookie-secret "${SECRET}"; require-server-cookie yes;`);
    const full = cookieOf(await first.pc.executeCommand('dig @10.0.1.10 www.bank.test +tcp +cookie=0102030405060708'));
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
    const rotated = await lab(`cookie-secret "ffeeddccbbaa99887766554433221100"; cookie-secret "${SECRET}"; require-server-cookie yes;`);
    const output = await rotated.pc.executeCommand(`dig @10.0.1.10 www.bank.test +nobadcookie +cookie=${full}`);
    expect(output).toContain('10.0.1.80');
    expect(output).not.toContain('BADCOOKIE');
  });

  it('dig refuses a +cookie value that is not hexadecimal, as isc_hex_decodestring does', async () => {
    const { pc } = await lab('');
    expect(await pc.executeCommand('dig @10.0.1.10 www.bank.test +cookie=zz')).toContain('dig: isc_hex_decodestring: bad hex encoding');
  });
});
