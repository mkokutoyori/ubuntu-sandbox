/**
 * `apt install bind9` lays the whole configuration set of the jammy package.
 *
 * Measured before: only named.conf, named.conf.options and named.conf.local
 * were written, reworded and without their comments; localhost and the
 * reverse of 127, 0 and 255 were not served, there was no root hint, no
 * rndc.key, no control channel, /etc/bind belonged to root:root; rndc-confgen,
 * tsig-keygen and ddns-confgen did not exist; `named-checkconf -z` reported the
 * hint zone as broken; minimal-responses defaulted to `no`.
 *
 * Authority: the packages bind9 1:9.18.39-0ubuntu0.22.04.8 (conffiles and
 * postinst) and dns-root-data 2024071801~ubuntu0.22.04.1; bind-9.18.39
 * bin/confgen/rndc-confgen.c, tsig-keygen.c and keygen.c, bin/check/
 * named-checkconf.c (configure_hint), bin/named/controlconf.c (default control
 * channel on 127.0.0.1 and ::1, key of rndc.key) and bin/named/config.c
 * (`minimal-responses no-auth-recursive`).
 *
 * Discrimination (worktree of the parent commit): the 6 cases fall
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ns1', 0, 0);
  await run('apt install -y bind9');
});

describe('the files of the package', () => {
  it('are all there, with the owner and the modes of the postinst', async () => {
    expect((await run('ls -1 /etc/bind')).split('\n')).toEqual(['bind.keys', 'db.0', 'db.127', 'db.255', 'db.empty', 'db.local', 'named.conf', 'named.conf.default-zones', 'named.conf.local', 'named.conf.options', 'rndc.key', 'zones.rfc1918']);
    expect(await run('stat -c "%a %U:%G %n" /etc/bind /etc/bind/named.conf /etc/bind/rndc.key /etc/bind/db.local /var/lib/bind /var/cache/bind')).toBe([
      '2755 root:bind /etc/bind', '644 root:bind /etc/bind/named.conf', '640 bind:bind /etc/bind/rndc.key', '644 root:root /etc/bind/db.local',
      '775 root:bind /var/lib/bind', '775 root:bind /var/cache/bind',
    ].join('\n'));
    expect(await run('dpkg -V bind9 dns-root-data')).toBe('');
    expect(await run('grep include /etc/bind/named.conf')).toBe('include "/etc/bind/named.conf.options";\ninclude "/etc/bind/named.conf.local";\ninclude "/etc/bind/named.conf.default-zones";');
  });

  it('answer for localhost and the three reverse zones', async () => {
    expect(await run('dig @127.0.0.1 localhost +short; dig @127.0.0.1 -x 127.0.0.1 +short')).toBe('127.0.0.1\nlocalhost.');
    expect(await run('dig @127.0.0.1 localhost | grep flags:')).toContain(';; flags: qr aa rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1');
    expect(await run('dig @127.0.0.1 localhost +norecurse | grep flags:')).toContain('AUTHORITY: 1');
    expect(await run('named-checkconf -z')).toBe('zone localhost/IN: loaded serial 2\nzone 127.in-addr.arpa/IN: loaded serial 1\nzone 0.in-addr.arpa/IN: loaded serial 1\nzone 255.in-addr.arpa/IN: loaded serial 1');
  });
});

describe('the control channel', () => {
  it('is open on the loopback with the key of the package', async () => {
    expect(await run("ss -Hltn 'sport = :953' | awk '{print $3, $4}'")).toBe('5 127.0.0.1:953\n5 [::1]:953');
    expect(await run('rndc -k /etc/bind/rndc.key status | tail -n 1')).toBe('server is up and running');
    await run('rndc-confgen -a -c /tmp/other.key');
    expect(await run('rndc -k /tmp/other.key status')).toMatch(/^rndc: connection to remote host closed\.\n[^]*\* or the key is invalid\.$/);
  });

  it('is closed by an empty controls statement', async () => {
    await run("echo 'controls { };' >> /etc/bind/named.conf.local; systemctl restart named");
    expect(await run('rndc -k /etc/bind/rndc.key status')).toBe('rndc: connect failed: 127.0.0.1#953: connection refused');
  });
});

describe('the key generators', () => {
  it('write a key named accepts', async () => {
    expect(await run('tsig-keygen -a hmac-sha512 transfer')).toMatch(/^key "transfer" \{\n\talgorithm hmac-sha512;\n\tsecret "[A-Za-z0-9+/]{86}==";\n\};$/);
    expect(await run('tsig-keygen > /etc/bind/k; echo \'include "/etc/bind/k";\' >> /etc/bind/named.conf.local; named-checkconf; echo $?')).toBe('0');
    expect(await run('ddns-confgen -q -z lan')).toMatch(/^key "ddns-key\.lan" \{/);
    expect(await run('rndc-confgen -p 9953 | grep -c 9953')).toBe('2');
  });

  it('refuse what BIND refuses', async () => {
    expect(await run('tsig-keygen -a zz; echo $?')).toBe("tsig-keygen: Unsupported algorithm 'zz'\n1");
    expect(await run('rndc-confgen -b 600; echo $?')).toBe('rndc-confgen: keysize 600 out of range (must be 1-512)\n\n1');
    expect(await run('rndc-confgen -s host; echo $?')).toBe('rndc-confgen: -s should be an IPv4 or IPv6 address\n1');
    expect(await run('tsig-keygen a b 2>&1 | head -n 2')).toBe('Usage:\n tsig-keygen [-a alg] [keyname]');
  });
});
