/**
 * resolvectl prints what systemd 249 prints, and systemd-resolved starts with the defaults Ubuntu 22.04 compiles in.
 *
 * Authorities: resolvectl.c, resolved-bus.c, resolved-link-bus.c, resolved-link.c, resolved-dns-synthesize.c,
 * resolved-resolv-conf.c, format-table.c and org.freedesktop.resolve1.policy of systemd-stable v249.11; for the defaults
 * the debian directory of systemd 249.11-0ubuntu3 (-Ddefault-llmnr=no, -Ddefault-mdns=no, -Ddefault-dnssec=no and
 * UBUNTU-resolved-default-no-negative-caching.patch) and the /etc/systemd/resolved.conf of the official 22.04 image;
 * bus-wait-for-jobs.c for the failed start.
 *
 * Measured before the change (57fbfd022): LLMNR answered by default, so port 5355 was open on every Linux machine; status
 * printed an invented layout ("LLMNR setting: yes"), hid the links without a server and stored any word given to a setter;
 * an unknown name printed "Name or service not known"; query printed "in 0us"; flush-caches asked for root; -t, -i, -p, -c,
 * --cache=, openpgp, tlsa, log-level, reset-server-features and the reading form of the link verbs did not exist; a service
 * killed for its memory was reported failed, then Started, and systemctl returned 0.
 *
 * Discrimination (this file copied on 57fbfd022): 15 of the 16 cases fall. The one that passes on both sides is the witness
 * of the bench: a name of the zone resolves through the server set on the link. The negative cache of Ubuntu is measured in
 * dns-agence-bancaire-linux-cache. The bench also showed that the simulated dnsmasq answered an alias without its CNAME
 * record: the --cname=no case needs it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters, IPAddress, MACAddress, SubnetMask } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

const MASK = new SubnetMask('255.255.255.0');

async function lab(): Promise<{ client: LinuxServer; type: (command: string) => Promise<string> }> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const client = new LinuxServer('linux-server', 'srv', 0, 0);
  const dns = new LinuxServer('linux-server', 'dns', 0, 0);
  for (const device of [sw, client, dns]) device.powerOn();
  new Cable('c1').connect(client.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(dns.getPorts()[0], sw.getPorts()[1]);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), MASK);
  dns.getPorts()[0].configureIP(new IPAddress('10.0.0.9'), MASK);
  dns.dnsService.addRecord({ name: 'web.lab.test', type: 'A', value: '10.0.0.50', ttl: 3600 });
  dns.dnsService.addRecord({ name: 'www.lab.test', type: 'CNAME', value: 'web.lab.test', ttl: 3600 });
  dns.dnsService.addRecord({ name: 'lab.test', type: 'MX', value: 'mail.lab.test', ttl: 3600, priority: 10 });
  dns.dnsService.start();
  return { client, type: (command) => client.executeCommand(command) };
}

async function withServer(): ReturnType<typeof lab> {
  const bench = await lab();
  await bench.type('resolvectl dns eth0 10.0.0.9');
  await bench.type('resolvectl domain eth0 lab.test');
  return bench;
}

describe('the defaults of Ubuntu', () => {
  it('no Linux machine listens for LLMNR nor mDNS, and the file says so', async () => {
    const { type } = await lab();
    expect(await type('ss -uln')).not.toMatch(/:535[35]\s/);
    expect(await type("grep -E '^#(LLMNR|MulticastDNS|DNSSEC|Cache)=' /etc/systemd/resolved.conf"))
      .toBe('#DNSSEC=no\n#MulticastDNS=no\n#LLMNR=no\n#Cache=no-negative');
  });

  it('the global LLMNR=no wins over the yes of a link; LLMNR=yes opens the port, and a link told no stays silent behind it', async () => {
    const { type } = await lab();
    expect(await type('resolvectl llmnr eth0')).toBe('Link 2 (eth0): yes');
    await type('resolvectl llmnr eth0 yes');
    expect(await type('ss -uln')).not.toMatch(/:5355\s/);
    await type("sed -i 's/^#LLMNR=no/LLMNR=yes/' /etc/systemd/resolved.conf; systemctl restart systemd-resolved");
    expect(await type('ss -uln')).toMatch(/:5355\s/);
    expect(await type('resolvectl status eth0')).toContain('Current Scopes: LLMNR/IPv4');
    await type('resolvectl llmnr eth0 no');
    expect(await type('ss -uln')).toMatch(/:5355\s/);
    expect(await type('resolvectl status eth0')).toContain('Current Scopes: none');
  });
});

describe('status', () => {
  it('prints the global block, then every link', async () => {
    const { type } = await withServer();
    const shown = (await type('resolvectl status')).split('\n');
    expect(shown.slice(0, 2)).toEqual(['Global', '       Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported']);
    expect(shown[2]).toMatch(/^resolv\.conf mode: \w+$/);
    expect(shown.slice(3, 10)).toEqual([
      '', 'Link 2 (eth0)', '    Current Scopes: DNS', '         Protocols: +DefaultRoute +LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported',
      'Current DNS Server: 10.0.0.9', '       DNS Servers: 10.0.0.9', '        DNS Domain: lab.test',
    ]);
    expect(shown).toContain('Link 3 (eth1)');
  });

  it('names the current server once it has been asked', async () => {
    const { type } = await withServer();
    await type('resolvectl query web.lab.test');
    expect(await type('resolvectl status eth0')).toContain('Current DNS Server: 10.0.0.9\n       DNS Servers: 10.0.0.9');
  });

  it('the link verbs read what they set, and refuse what resolved refuses', async () => {
    const { type } = await withServer();
    expect((await type('resolvectl dns')).split('\n').slice(0, 2)).toEqual(['Global:', 'Link 2 (eth0): 10.0.0.9']);
    expect(await type('resolvectl default-route eth0')).toBe('Link 2 (eth0): yes');
    expect(await type('resolvectl llmnr eth0 maybe; echo $?')).toBe('Failed to set LLMNR configuration: Invalid LLMNR setting: maybe\n1');
    expect(await type('resolvectl dns eth0 zorglub')).toBe('Failed to parse DNS server address: zorglub');
    expect(await type('resolvectl dns lo 10.0.0.9')).toBe('Failed to set DNS configuration: Link lo is loopback device.');
    expect(await type('resolvectl default-route eth0 perhaps')).toBe('Failed to parse boolean argument: perhaps');
    expect(await type('resolvectl revert')).toBe('Interface argument required.');
  });

  it('a user without privilege reads, flushes the cache, and is refused by polkit when setting', async () => {
    const { client, type } = await withServer();
    await type('useradd -m amina');
    expect(await client.executeCommand('sudo -u amina resolvectl flush-caches; echo $?')).toBe('0');
    expect(await client.executeCommand('sudo -u amina resolvectl dns eth0 10.0.0.8'))
      .toBe('Failed to set DNS configuration: Interactive authentication required.');
  });
});

describe('query', () => {
  it('witness: a name of the zone resolves through the server of the link', async () => {
    const { type } = await withServer();
    expect(await type('resolvectl query web.lab.test')).toContain('web.lab.test: 10.0.0.50');
  });

  it('aligns the link at the sixtieth column and says where the answer comes from', async () => {
    const { type } = await withServer();
    const shown = (await type('resolvectl query web.lab.test')).split('\n');
    expect(shown[0]).toBe(`${'web.lab.test: 10.0.0.50'.padEnd(60)}-- link: eth0`);
    expect(shown.slice(1, 5)).toEqual(['',
      expect.stringMatching(/^-- Information acquired via protocol DNS in [\d.]+(us|ms)\.$/),
      '-- Data is authenticated: no; Data was acquired via local or encrypted transport: no', '-- Data from: network']);
  });

  it('shows the canonical name of an alias, and refuses to follow it with --cname=no', async () => {
    const { type } = await withServer();
    expect((await type('resolvectl query www.lab.test')).split('\n')[1]).toBe('              (web.lab.test)');
    expect(await type('resolvectl --cname=no query www.lab.test'))
      .toBe("www.lab.test: resolve call failed: CNAME loop detected, or CNAME resolving disabled on 'www.lab.test'");
  });

  it('gives the reasons of resolved', async () => {
    const { type } = await withServer();
    expect(await type('resolvectl query absent.lab.test; echo $?')).toBe("absent.lab.test: resolve call failed: 'absent.lab.test' not found\n1");
    expect(await type('resolvectl -6 query web.lab.test')).toBe("web.lab.test: resolve call failed: 'web.lab.test' does not have any RR of the requested type");
    expect(await type('resolvectl --network=no query web.lab.test')).toBe('web.lab.test: resolve call failed: All suitable resolution sources turned off');
    expect(await type('resolvectl -p llmnr query web.lab.test'))
      .toBe('web.lab.test: resolve call failed: No appropriate name servers or networks for name found');
  });

  it('resolves localhost, the host itself and the gateway without a server, and their addresses back to names', async () => {
    const { type } = await lab();
    const local = await type('resolvectl query localhost');
    expect(local).toContain('localhost: 127.0.0.1');
    expect(local).toContain('-- Data from: synthetic');
    expect(await type('resolvectl query 127.0.0.1')).toContain(`${'127.0.0.1: localhost'.padEnd(60)}-- link: lo`);
    expect(await type('resolvectl query 10.0.0.1')).toContain('10.0.0.1: srv');
    expect(await type('resolvectl query _gateway')).toBe("_gateway: resolve call failed: '_gateway' not found");
    await type('ip route add default via 10.0.0.9');
    expect(await type('resolvectl query _gateway')).toContain(`${'_gateway: 10.0.0.9'.padEnd(60)}-- link: eth0`);
  });

  it('prints a record of the type asked, and knows the types by name', async () => {
    const { type } = await withServer();
    expect((await type('resolvectl -t MX query lab.test')).split('\n')[0]).toMatch(/^lab\.test IN MX 10 mail\.lab\.test +-- link: eth0$/);
    expect(await type('resolvectl -t zorglub query lab.test')).toBe('Failed to parse RR record type zorglub: Invalid argument');
    expect((await type('resolvectl -t help')).split('\n').slice(0, 3)).toEqual(['Known DNS RR types:', 'A', 'NS']);
    expect(await type('resolvectl -c IN query lab.test')).toBe('--class= may only be used in conjunction with --type=.');
  });

  it('appends the search domain to a single label, and to nothing with --search=no', async () => {
    const { type } = await withServer();
    expect((await type('resolvectl query web')).split('\n').slice(0, 2)).toEqual([`${'web: 10.0.0.50'.padEnd(60)}-- link: eth0`, '     (web.lab.test)']);
    expect(await type('resolvectl --search=no query web')).toBe('web: resolve call failed: No appropriate name servers or networks for name found');
  });
});

describe('the rest of the tool', () => {
  it('statistics is the three-part table', async () => {
    const { type } = await withServer();
    const statistics = async (): Promise<string[]> => (await type('resolvectl statistics')).split('\n').map((line) => line.trimEnd());
    const total = (lines: readonly string[]): number => Number(lines[4].replace('  Total Transactions: ', ''));
    const before = total(await statistics());
    await type('resolvectl query web.lab.test');
    const shown = await statistics();
    expect(shown.slice(0, 4)).toEqual(['DNSSEC supported by current servers: no', '', 'Transactions', 'Current Transactions: 0']);
    expect(total(shown) - before).toBe(2);
    expect(shown).toContain('       Indeterminate: 0');
  });

  it('the arguments are refused in the words of systemd', async () => {
    const { type } = await lab();
    expect(await type('resolvectl zorglub')).toBe('Unknown command verb zorglub.');
    expect(await type('resolvectl query')).toBe('Too few arguments.');
    expect(await type('resolvectl statistics now')).toBe('Too many arguments.');
    expect(await type('resolvectl --cache=perhaps status')).toBe('Failed to parse boolean argument to --cache=: perhaps.');
    expect(await type('resolvectl -i nosuchif status')).toBe('Failed to resolve interface "nosuchif": No such device');
    expect(await type('systemd-resolve --set-dns=10.0.0.9')).toContain('--revert require --interface=.');
  });
});

describe('a service killed for its memory', () => {
  it('fails the start of a unit that has to say it is ready, and is never reported started', async () => {
    const { type } = await lab();
    await type('systemctl set-property ssh MemoryMax=1M');
    expect(await type('systemctl restart ssh; echo $?'))
      .toBe('Job for ssh.service failed.\nSee "systemctl status ssh.service" and "journalctl -xeu ssh.service" for details.\n1');
    const journal = await type('journalctl -u ssh -o cat -n 3');
    expect(journal.split('\n').slice(-2)).toEqual(["ssh.service: Failed with result 'oom-kill'.", 'Failed to start OpenBSD Secure Shell server.']);
    expect(await type('ss -tln')).not.toMatch(/:22\s/);
  });
});
