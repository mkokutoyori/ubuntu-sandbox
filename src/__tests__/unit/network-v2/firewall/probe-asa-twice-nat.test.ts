/*
 * NAT of an ASA beyond one address for one address: ranges, subnets, port
 * translation, PAT pools, destination and service translation, reverse path
 * check, proxy ARP, translation slots with their timeouts, `show nat`,
 * `show nat detail`, `show nat pool`, `show xlate`, and the line numbers of
 * section 1 and 3. Authority: ASA command reference (nat, object nat, show
 * nat, show nat pool, show xlate, timeout) and the captures of ntc-templates
 * (cisco_asa_show_nat.raw, cisco_asa_show_xlate.raw).
 *
 * Before the change 20 of the 22 cases fall. The two that pass either way are
 * the witness (a dynamic interface PAT lets the inside host reach the outside
 * server) and the identity exemption, which the previous engine already did.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

interface Flow { readonly in: 0 | 1 | 2; readonly from: string; readonly sport?: number; readonly to: string; readonly dport?: number }

function lab() {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const shell = new AsaShell(fw);
  const run = (...lines: string[]): string => lines.reduce((_, line) => shell.execute(line), '');
  run('enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/2', 'nameif dmz', 'security-level 50', 'ip address 172.16.1.1 255.255.255.0', 'no shutdown', 'exit',
    'route outside 0.0.0.0 0.0.0.0 203.0.113.254',
    'access-list OUT extended permit ip any any', 'access-group OUT in interface outside',
    'object network LAN', 'subnet 10.1.1.0 255.255.255.0', 'object network PUB', 'subnet 198.51.100.0 255.255.255.0',
    'object network SRV', 'host 172.16.1.10', 'object network SRV_PUB', 'host 203.0.113.10',
    'object network PARTNER', 'host 192.0.2.50', 'object network PARTNER_ALIAS', 'host 10.1.1.250',
    'object network POOL', 'range 203.0.113.100 203.0.113.101', 'exit');
  const trace = (flow: Flow) => fw.simulate({
    ingressPort: `GigabitEthernet0/${flow.in}`, protocol: 'tcp', sourceIP: flow.from, sourcePort: flow.sport ?? 40000, destinationIP: flow.to, destinationPort: flow.dport ?? 80,
  });
  return { fw, shell, run, trace };
}

async function cabled() {
  const base = lab();
  const host = async (name: string, port: string, address: string, gateway: string): Promise<LinuxPC> => {
    const pc = new LinuxPC('linux-pc', name, 0, 0);
    new Cable(name).connect(pc.getPort('eth0')!, base.fw.getPort(port)!);
    for (const line of ['ip link set eth0 up', `ip addr add ${address}/24 dev eth0`, `ip route add default via ${gateway}`]) await pc.executeCommand(`sudo ${line}`);
    return pc;
  };
  const inside = await host('IN', 'GigabitEthernet0/0', '10.1.1.10', '10.1.1.1');
  const outside = await host('OUT', 'GigabitEthernet0/1', '203.0.113.200', '203.0.113.1');
  const dmz = await host('DMZ', 'GigabitEthernet0/2', '172.16.1.10', '172.16.1.1');
  return { ...base, inside, outside, dmz };
}

const ping = (pc: LinuxPC, address: string) => pc.executeCommand(`ping -c 1 -W 1 ${address}`);

beforeEach(() => resetCounters());

describe('static translation', () => {
  it('a subnet maps one for one and back', () => {
    const { run, trace } = lab();
    run('object network LAN', 'nat (inside,outside) static PUB');
    expect(trace({ in: 0, from: '10.1.1.37', to: '192.0.2.1' }).translatedSourceIP).toBe('198.51.100.37');
    const back = trace({ in: 1, from: '192.0.2.1', to: '198.51.100.37' });
    expect([back.translatedDestinationIP, back.egressPort]).toEqual(['10.1.1.37', 'GigabitEthernet0/0']);
  });

  it('port translation publishes one service of the interface address', () => {
    const { run, trace } = lab();
    run('object network SRV', 'nat (dmz,outside) static interface service tcp 80 8080');
    expect(trace({ in: 1, from: '192.0.2.1', to: '203.0.113.1', dport: 8080 }).translatedDestinationIP).toBe('172.16.1.10');
    expect(trace({ in: 1, from: '192.0.2.1', to: '203.0.113.1', dport: 80 }).translatedDestinationIP).toBe('203.0.113.1');
  });

  it('`static interface` without a service is refused', () => {
    expect(lab().run('object network SRV', 'nat (dmz,outside) static interface')).toContain('ERROR');
  });

  it('reaching the real address past the rule fails the reverse path check', () => {
    const { run, trace } = lab();
    run('object network SRV', 'nat (dmz,outside) static SRV_PUB');
    const result = trace({ in: 1, from: '192.0.2.1', to: '172.16.1.10' });
    expect([result.allowed, result.verdict?.reason]).toEqual([false, 'nat-reverse-path']);
    expect(trace({ in: 1, from: '192.0.2.1', to: '203.0.113.10' }).allowed).toBe(true);
  });
});

describe('twice NAT', () => {
  it('translates source and destination together, and only for that destination', () => {
    const { run, trace } = lab();
    run('nat (inside,outside) source static LAN PUB destination static PARTNER_ALIAS PARTNER');
    const both = trace({ in: 0, from: '10.1.1.5', to: '10.1.1.250' });
    expect([both.translatedSourceIP, both.translatedDestinationIP, both.egressPort]).toEqual(['198.51.100.5', '192.0.2.50', 'GigabitEthernet0/1']);
    expect(trace({ in: 0, from: '10.1.1.5', to: '192.0.2.99' }).translatedSourceIP).toBe('10.1.1.5');
  });

  it('the return direction is the exact inverse unless unidirectional', () => {
    const rule = 'nat (inside,outside) source static LAN PUB destination static PARTNER_ALIAS PARTNER';
    const two = lab(); two.run(rule);
    const back = two.trace({ in: 1, from: '192.0.2.50', to: '198.51.100.5' });
    expect([back.translatedSourceIP, back.translatedDestinationIP]).toEqual(['10.1.1.250', '10.1.1.5']);
    const one = lab(); one.run(`${rule} unidirectional`);
    expect(one.trace({ in: 1, from: '192.0.2.50', to: '198.51.100.5' }).translatedDestinationIP).toBe('198.51.100.5');
  });

  it('identity NAT exempts a flow from the object PAT', () => {
    const { run, trace } = lab();
    run('object network LAN', 'nat (inside,outside) dynamic interface', 'exit', 'nat (inside,outside) source static LAN LAN destination static PARTNER PARTNER');
    expect(trace({ in: 0, from: '10.1.1.5', to: '192.0.2.50' }).translatedSourceIP).toBe('10.1.1.5');
    expect(trace({ in: 0, from: '10.1.1.5', to: '192.0.2.51' }).translatedSourceIP).toBe('203.0.113.1');
  });

  it('a service pair rewrites the destination port and matches only it', () => {
    const { run, trace } = lab();
    run('object service WEB8080', 'service tcp destination eq 8080', 'object service WEB', 'service tcp destination eq 80', 'exit',
      'nat (inside,outside) source dynamic LAN interface destination static PARTNER_ALIAS PARTNER service WEB8080 WEB');
    const hit = trace({ in: 0, from: '10.1.1.5', to: '10.1.1.250', dport: 8080 });
    expect([hit.translatedSourceIP, hit.translatedDestinationIP]).toEqual(['203.0.113.1', '192.0.2.50']);
    expect(trace({ in: 0, from: '10.1.1.5', to: '10.1.1.250', dport: 22 }).translatedDestinationIP).toBe('10.1.1.250');
  });

  it('an unknown object, a neq service and a pool to `any` are refused', () => {
    const { run, fw } = lab();
    expect(run('nat (inside,outside) source static LAN GHOST')).toBe('ERROR: Specified object (GHOST) does not exist');
    expect(run('nat (inside,any) source dynamic LAN interface')).toContain('ERROR');
    expect(run('nat (inside,outside) source dynamic LAN PUB')).toContain('ERROR');
    expect(fw.getNatPolicy().size()).toBe(0);
  });

  it('a line number inserts, `inactive` suspends, `no nat LINE` removes', () => {
    const { run, trace, fw } = lab();
    run('nat (inside,outside) source static LAN PUB', 'nat (inside,outside) 1 source dynamic LAN interface');
    expect(trace({ in: 0, from: '10.1.1.5', to: '192.0.2.1' }).translatedSourceIP).toBe('203.0.113.1');
    run('nat (inside,outside) 1 source dynamic LAN interface inactive');
    expect(trace({ in: 0, from: '10.1.1.5', to: '192.0.2.1' }).translatedSourceIP).toBe('198.51.100.5');
    run('no nat 1');
    expect(fw.getNatPolicy().ordered().map((rule) => rule.originalSource[0])).toEqual(['LAN']);
    expect(run('show running-config nat')).toBe('nat (inside,outside) source static LAN PUB');
  });
});

describe('section 2 is ordered by the ASA, not by the operator', () => {
  it('static before dynamic, then the fewest real addresses', () => {
    const { run } = lab();
    run('object network LAN', 'nat (inside,outside) dynamic interface', 'object network PUB', 'nat (inside,outside) static 198.18.0.0', 'object network SRV', 'nat (dmz,outside) static SRV_PUB');
    expect(run('show nat').split('\n').filter((line) => /^\d/.test(line))).toEqual([
      '1 (dmz) to (outside) source static SRV SRV_PUB', '2 (inside) to (outside) source static PUB 198.18.0.0', '3 (inside) to (outside) source dynamic LAN interface',
    ]);
  });
});

describe('dynamic pools on the wire', () => {
  it('witness: interface PAT lets the inside host reach the outside', async () => {
    const { run, inside } = await cabled();
    run('object network LAN', 'nat (inside,outside) dynamic interface');
    expect(await ping(inside, '203.0.113.200')).toContain(' 0% packet loss');
  });

  it('a range gives one address per host, answered by proxy ARP, then runs dry', async () => {
    const { run, inside, trace } = await cabled();
    run('object network LAN', 'nat (inside,outside) dynamic POOL');
    expect(await ping(inside, '203.0.113.200')).toContain(' 0% packet loss');
    expect(run('show xlate')).toMatch(/^1 in use, 1 most used\nFlags: .*\n +e - extended\nNAT from inside:10\.1\.1\.10 to outside:203\.0\.113\.100\n {4}flags i idle 0:00:0\d timeout 3:00:00$/);
    expect(trace({ in: 0, from: '10.1.1.11', to: '192.0.2.1' }).translatedSourceIP).toBe('203.0.113.101');
    await inside.executeCommand('sudo ip addr add 10.1.1.11/24 dev eth0'); await inside.executeCommand('ping -c 1 -W 1 -I 10.1.1.11 203.0.113.200');
    expect(trace({ in: 0, from: '10.1.1.12', to: '192.0.2.1' }).verdict?.reason).toBe('nat-port-exhausted');
    run('nat (inside,outside) dynamic POOL interface');
    expect(run('show running-config object network LAN')).toContain('nat (inside,outside) dynamic POOL interface');
  });

  it('a static address is published by proxy ARP unless no-proxy-arp', async () => {
    const { run, outside } = await cabled();
    run('object network SRV', 'nat (dmz,outside) static SRV_PUB');
    expect(await ping(outside, '203.0.113.10')).toContain(' 0% packet loss');
    await outside.executeCommand('sudo ip neigh flush all');
    run('nat (dmz,outside) static SRV_PUB no-proxy-arp');
    expect(await ping(outside, '203.0.113.10')).toContain('100% packet loss');
  });

  it('a PAT pool in round robin keeps each host on its address, and clear xlate frees it', async () => {
    const { run, inside, trace } = await cabled();
    run('object network LAN', 'nat (inside,outside) dynamic pat-pool POOL round-robin');
    await ping(inside, '203.0.113.200');
    expect(trace({ in: 0, from: '10.1.1.10', to: '192.0.2.1' }).translatedSourceIP).toBe('203.0.113.100');
    expect(trace({ in: 0, from: '10.1.1.77', to: '192.0.2.1' }).translatedSourceIP).toBe('203.0.113.101');
    expect(run('show nat pool')).toBe('ICMP PAT pool POOL, address 203.0.113.100, range 1-65535, allocated 1');
    expect(run('show xlate')).toMatch(/ICMP PAT from inside:10\.1\.1\.10\/\d+ to outside:203\.0\.113\.100\/\d+ flags ri idle \S+ timeout 0:00:30/);
    run('clear xlate');
    expect(run('show xlate')).toContain('0 in use, 1 most used');
    expect(run('show conn')).toContain('0 in use');
  });
});

describe('what the payload carries', () => {
  async function published(...natLines: string[]) {
    const base = lab();
    const place = async (host: LinuxPC | LinuxServer, port: string, address: string, gateway: string) => {
      new Cable(port).connect(host.getPort('eth0')!, base.fw.getPort(port)!);
      for (const line of ['ip link set eth0 up', `ip addr add ${address}/24 dev eth0`, `ip route add default via ${gateway}`]) await host.executeCommand(`sudo ${line}`);
    };
    const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
    const server = new LinuxServer('linux-server', 'SERVER', 0, 0);
    base.run(...natLines);
    return { ...base, client, server, place };
  }
  async function serveFtp(server: LinuxServer): Promise<void> {
    for (const line of ['apt install -y vsftpd', "sed -i 's/^anonymous_enable=NO/anonymous_enable=YES/' /etc/vsftpd.conf; systemctl restart vsftpd", 'echo FTP_DATA > /srv/ftp/test.txt']) await server.executeCommand(line);
  }

  it('active FTP through a PAT announces the mapped address, and later replies stay in sequence', async () => {
    const { client, server, place } = await published('object network LAN', 'nat (inside,outside) dynamic interface');
    await place(client, 'GigabitEthernet0/0', '10.1.1.10', '10.1.1.1');
    await place(server, 'GigabitEthernet0/1', '203.0.113.200', '203.0.113.1');
    await serveFtp(server);
    for (const mode of ['', '-P -', '-P - --disable-eprt']) {
      expect(await client.executeCommand(`curl -sS -m 5 ${mode} ftp://203.0.113.200/test.txt`)).toBe('FTP_DATA');
    }
    const talk = await client.executeCommand('curl -sv -m 5 -P - --disable-eprt ftp://203.0.113.200/test.txt 2>&1');
    expect(talk).toContain('PORT 10,1,1,10');
    expect(talk).toContain('226 ');
  });

  it('a published FTP server hands out its mapped address in 227 and 229', async () => {
    const { client, server, place } = await published('object network SRV', 'nat (dmz,outside) static SRV_PUB', 'exit',
      'access-list ONLY_FTP extended permit tcp any object SRV eq 21', 'access-group ONLY_FTP in interface outside');
    await place(client, 'GigabitEthernet0/1', '203.0.113.200', '203.0.113.1');
    await place(server, 'GigabitEthernet0/2', '172.16.1.10', '172.16.1.1');
    await serveFtp(server);
    expect(await client.executeCommand('curl -sS -m 5 ftp://203.0.113.10/test.txt')).toBe('FTP_DATA');
    const talk = await client.executeCommand('curl -sv -m 5 --disable-epsv ftp://203.0.113.10/test.txt 2>&1');
    expect(talk).toContain('(203,0,113,10,');
    expect(talk).toContain('FTP_DATA');
    expect(await client.executeCommand('curl -sS -m 5 -P - ftp://203.0.113.10/test.txt')).toBe('FTP_DATA');
  });

  it('`dns` rewrites the A record of a reply that crosses the rule, and only with it', async () => {
    const { client, server, place, run } = await published('object network SRV', 'nat (dmz,outside) static SRV_PUB', 'exit', 'object network LAN', 'nat (inside,outside) dynamic interface');
    await place(client, 'GigabitEthernet0/0', '10.1.1.10', '10.1.1.1');
    await place(server, 'GigabitEthernet0/1', '203.0.113.200', '203.0.113.1');
    await server.executeCommand("echo 'address=/www.example.com/203.0.113.10' > /tmp/dnsmasq.conf");
    await server.executeCommand('sudo dnsmasq -C /tmp/dnsmasq.conf --no-daemon &');
    const dig = () => client.executeCommand('dig @203.0.113.200 www.example.com +short');
    expect((await dig()).trim()).toBe('203.0.113.10');
    run('object network SRV', 'nat (dmz,outside) static SRV_PUB dns');
    expect((await dig()).trim()).toBe('172.16.1.10');
    run('policy-map type inspect dns preset_dns_map', 'parameters', 'no nat-rewrite', 'end');
    expect((await dig()).trim()).toBe('203.0.113.10');
  });
});

describe('the views', () => {
  it('show nat detail resolves the objects', () => {
    const { run } = lab();
    run('nat (inside,outside) source static LAN PUB destination static PARTNER_ALIAS PARTNER no-proxy-arp description to the partner');
    expect(run('show nat detail')).toBe([
      'Manual NAT Policies (Section 1)',
      '1 (inside) to (outside) source static LAN PUB   destination static PARTNER_ALIAS PARTNER no-proxy-arp description to the partner',
      '    translate_hits = 0, untranslate_hits = 0',
      '    Source - Origin: 10.1.1.0/24, Translated: 198.51.100.0/24',
      '    Destination - Origin: 10.1.1.250/32, Translated: 192.0.2.50/32',
    ].join('\n'));
  });

  it('untranslate_hits counts the packets that come in by the mapped address', async () => {
    const { run, outside } = await cabled();
    run('object network SRV', 'nat (dmz,outside) static SRV_PUB');
    await ping(outside, '203.0.113.10');
    expect(run('show nat')).toContain('translate_hits = 0, untranslate_hits = 1');
  });

  it('show xlate lists the static rules and filters them', () => {
    const { run } = lab();
    run('object network SRV', 'nat (dmz,outside) static SRV_PUB', 'exit', 'nat (inside,outside) source static LAN LAN');
    expect(run('show xlate type static')).toContain('NAT from dmz:172.16.1.10 to outside:203.0.113.10\n    flags s idle 0:00:00 timeout 0:00:00');
    expect(run('show xlate type twice-nat')).toContain('NAT from outside:0.0.0.0/0 to inside:0.0.0.0/0\n    flags sIT idle');
    expect(run('show xlate local 172.16.1.10')).not.toContain('10.1.1.0');
    expect(run('show xlate count')).toBe('3 in use, 3 most used');
  });

  it('an object in use by a rule cannot be removed, and clear configure nat empties the table', () => {
    const { run } = lab();
    run('nat (inside,outside) source static LAN PUB');
    expect(run('no object network PUB')).toContain('being used');
    run('clear configure nat');
    expect(run('show nat')).toBe('');
  });
});
