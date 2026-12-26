/*
 * Reference: the BIND 9 view statement as the 9.18 ARM documents it (view "name" [class] { match-clients { acl }; zone ... }): a query is answered from the FIRST view whose
 * match-clients list contains the client address, a client matching no view is REFUSED, the same zone name can exist in several views with different content, and once any view
 * exists every zone must be inside one ("when using 'view' statements, all zones must be in views"), a view name cannot repeat. match-clients takes a named acl as well as an address
 * list. The view options the simulator cannot honour (recursion, allow-query, match-destinations, match-recursive-only, forwarders...) are refused naming the option, not stored: inside a view
 * only match-clients and zone are accepted. Rndc, zone transfer and dynamic update still act on the first view (TODO.md).
 * Before this change `view` was an unknown option ("unknown option 'view'") and named would not start.
 *
 * The default zones that jammy includes from named.conf would be zones outside the views, so the labs with views drop that include as an administrator has to.
 *
 * Measured against the commit before (git stash push -- src/network): 7 cases, 6 fall, 1 passes either way: the WITNESS (a plain zone, no view, answered authoritatively).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

const zoneFile = (address: string) => `printf '$TTL 300\\n@ IN SOA ns1.lab.lan. admin.lab.lan. ( 1 3600 900 604800 300 )\\n@ IN NS ns1.lab.lan.\\nns1 IN A 10.0.0.2\\nportal IN A ${address}\\n'`;

async function lab(local: string) {
  const client = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'DNS1');
  client.powerOn();
  server.powerOn();
  new Cable('c1').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ip link set eth0 up');
  await client.executeCommand('sudo ip addr add 10.0.0.1/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await server.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
  await server.executeCommand('apt install -y bind9');
  await server.executeCommand(`${zoneFile('192.168.1.50')} > /etc/bind/db.lan`);
  await server.executeCommand(`${zoneFile('203.0.113.80')} > /etc/bind/db.wan`);
  await server.executeCommand(`printf '${local}\\n' > /etc/bind/named.conf.local`);
  if (local.includes('view "')) await server.executeCommand("sed -i '/default-zones/d' /etc/bind/named.conf");
  const restarted = await server.executeCommand('systemctl restart named');
  return { client, server, restarted };
}

const askFromClient = (client: LinuxPC) => client.executeCommand('dig @10.0.0.2 portal.lab.lan +short');
const askFromServer = (server: LinuxServer) => server.executeCommand('dig @127.0.0.1 portal.lab.lan +short');
const TWO = 'view "lan" { match-clients { 10.0.0.0/24; }; zone "lab.lan" { type master; file "/etc/bind/db.lan"; }; };\\nview "wan" { match-clients { any; }; zone "lab.lan" { type master; file "/etc/bind/db.wan"; }; };';

describe('witness', () => {
  it('WITNESS a plain zone with no view is answered', async () => {
    const { client } = await lab('zone "lab.lan" { type master; file "/etc/bind/db.lan"; };');
    expect(await askFromClient(client as LinuxPC)).toBe('192.168.1.50');
  });
});

describe('views', () => {
  it('each client gets the answer of the first view that matches it, from one zone name', async () => {
    const { client, server } = await lab(TWO);
    expect(await askFromClient(client as LinuxPC)).toBe('192.168.1.50');
    expect(await askFromServer(server as LinuxServer)).toBe('203.0.113.80');
  });

  it('the first matching view wins, so the order of the views decides', async () => {
    const { client } = await lab('view "wan" { match-clients { any; }; zone "lab.lan" { type master; file "/etc/bind/db.wan"; }; };\\nview "lan" { match-clients { 10.0.0.0/24; }; zone "lab.lan" { type master; file "/etc/bind/db.lan"; }; };');
    expect(await askFromClient(client as LinuxPC)).toBe('203.0.113.80');
  });

  it('a client matching no view is REFUSED', async () => {
    const { server } = await lab('view "lan" { match-clients { 10.0.0.0/24; }; zone "lab.lan" { type master; file "/etc/bind/db.lan"; }; };');
    expect(await server.executeCommand('dig @127.0.0.1 portal.lab.lan')).toContain('status: REFUSED');
  });

  it('match-clients accepts a named acl', async () => {
    const { client } = await lab('acl "lan-net" { 10.0.0.0/24; };\\n' + TWO.replace('{ 10.0.0.0/24; }', '{ "lan-net"; }').replace('"lan-net"', 'lan-net'));
    expect(await askFromClient(client as LinuxPC)).toBe('192.168.1.50');
  });
});

describe('configuration errors', () => {
  it('a zone outside the views is refused as BIND refuses it', async () => {
    const { restarted } = await lab(TWO + '\\nzone "other.lan" { type master; file "/etc/bind/db.lan"; };');
    expect(restarted).toContain("when using 'view' statements, all zones must be in views");
  });

  it('a repeated view name and a view option the simulator cannot honour are refused naming them', async () => {
    const twice = await lab('view "lan" { match-clients { any; }; };\\nview "lan" { match-clients { any; }; };');
    expect(twice.restarted).toContain("view 'lan': already exists");
    const option = await lab('view "lan" { match-clients { any; }; recursion no; };');
    expect(option.restarted).toContain("'recursion' is not simulated inside a view");
  });
});
