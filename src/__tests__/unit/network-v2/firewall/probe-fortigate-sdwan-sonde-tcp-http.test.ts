/*
 * Probe: SD-WAN health checks over TCP. `protocol tcp-connect` opens a real TCP connection from the member
 * interface to the server's port, `protocol http` also sends a GET (`http-get`) and counts only a status below 400
 * (FortiOS CLI Reference 7.4.12, system sdwan > health-check). Measured before: `http` was refused ("only ping
 * probes the server in this build") and `tcp-connect` did not exist. The probe pins the connection to the member's
 * interface (the TCP stack takes an `iface`), so a member whose link leads nowhere is dead even when another member
 * reaches the server. `https` opens a TLS session before the GET, `dns` sends a real query to the server, and `system-dns`
 * (the factory `Default_DNS` check of a real 7.6.2) sends it to the DNS servers of the unit.
 * Discriminated with git stash on src/network: 4 of 6 fell before TCP and HTTP were built, the 3 HTTPS and DNS cases before those were. Pass
 * either way: the witness, and « a member whose link leads nowhere is dead » (vacuous while the protocol is refused).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { loadAllDevicePlatforms } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LabWorkbench } from '@/labs/LabWorkbench';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
  await loadAllDevicePlatforms();
  useNetworkStore.getState().clearAll();
});

async function lab(protocol: string, extra: string[] = [], serve = true, secure = false) {
  const bench = new LabWorkbench();
  const fgt = bench.place('firewall-fortinet', 'F', 0, 0) as FortiGate;
  const web = bench.place('linux-server', 'WEB', 0, 0);
  const dead = bench.place('linux-pc', 'DEAD', 0, 0);
  bench.connect(fgt, 'port2', web, 'eth0');
  bench.connect(fgt, 'port3', dead, 'eth0');
  const typed = await bench.shell(fgt,
    'config system interface', 'edit port2', 'set mode static', 'set ip 10.2.0.1 255.255.255.0', 'next',
    'edit port3', 'set mode static', 'set ip 10.3.0.1 255.255.255.0', 'next', 'end',
    'config system sdwan', 'set status enable',
    'config members', 'edit 1', 'set interface "port2"', 'set gateway 10.2.0.10', 'next', 'edit 2', 'set interface "port3"', 'set gateway 10.3.0.10', 'next', 'end',
    'config health-check', 'edit "hc"', 'set server "10.2.0.10"', `set protocol ${protocol}`, ...extra, 'set members 1 2', 'next', 'end', 'end');
  await bench.shell(web, 'sudo ip addr add 10.2.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1');
  if (serve) {
    await bench.shell(web, 'sudo apt install -y nginx', 'sudo mkdir -p /var/www/s');
    await bench.writeFile(web, '/var/www/s/index.html', 'ok');
    await bench.writeFile(web, '/etc/nginx/sites-available/s.conf', 'server {\n listen 80 default_server;\n root /var/www/s;\n index index.html;\n}');
    await bench.shell(web, 'sudo rm -f /etc/nginx/sites-enabled/default', 'sudo ln -s /etc/nginx/sites-available/s.conf /etc/nginx/sites-enabled/s.conf', 'sudo systemctl restart nginx');
  }
  if (secure) {
    await bench.shell(web, 'sudo mkdir -p /etc/ssl/private', 'sudo openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/s.key -out /etc/ssl/certs/s.crt -days 9 -nodes -subj "/CN=web"');
    await bench.writeFile(web, '/etc/nginx/sites-available/s.conf', 'server {\n listen 443 ssl;\n root /var/www/s;\n index index.html;\n ssl_certificate /etc/ssl/certs/s.crt;\n ssl_certificate_key /etc/ssl/private/s.key;\n}');
    await bench.shell(web, 'sudo systemctl restart nginx');
  }
  await fgt.runSdwanHealthChecks();
  return { bench, web, fgt, typed, view: await fgt.executeCommand('diagnose sys sdwan health-check') };
}

const RECOVERY_ROUNDS = 5;

async function serveNames(bench: LabWorkbench, web: Parameters<LabWorkbench['shell']>[0]) {
  await bench.shell(web, 'sudo apt install -y bind9');
  await bench.writeFile(web, '/etc/bind/named.conf.options', 'options { directory "/var/cache/bind"; recursion no; };');
  await bench.writeFile(web, '/etc/bind/named.conf.local', 'zone "un.lab" { type master; file "/etc/bind/db.un.lab"; };');
  await bench.writeFile(web, '/etc/bind/db.un.lab', '$TTL 300\n@ IN SOA ns.un.lab. root.un.lab. ( 1 3600 600 86400 300 )\n@ IN NS ns.un.lab.\n@ IN A 10.2.0.10\nns IN A 10.2.0.10\n');
  await bench.shell(web, 'sudo systemctl restart named');
}

describe('sdwan health-check over TCP', () => {
  it('witness: with ping the member that reaches the server is alive', async () => {
    const { view } = await lab('ping', [], false);
    expect(view).toMatch(/Seq\(1 port2\): state\(alive\)/);
  });

  it('tcp-connect is accepted and a listening port makes the member alive', async () => {
    const { typed, view } = await lab('tcp-connect', ['set port 80']);
    expect(typed).not.toMatch(/Command fail/);
    expect(view).toMatch(/Seq\(1 port2\): state\(alive\)/);
  });

  it('tcp-connect to a closed port makes the member dead', async () => {
    const { view } = await lab('tcp-connect', ['set port 9999']);
    expect(view).toMatch(/Seq\(1 port2\): state\(dead\)/);
  });

  it('a member whose link leads nowhere is dead although the server answers elsewhere', async () => {
    const { view } = await lab('tcp-connect', ['set port 80']);
    expect(view).toMatch(/Seq\(2 port3\): state\(dead\)/);
  });

  it('http with a served page makes the member alive', async () => {
    const { typed, view } = await lab('http', ['set http-get "/"']);
    expect(typed).not.toMatch(/Command fail/);
    expect(view).toMatch(/Seq\(1 port2\): state\(alive\)/);
  });

  it('http on a missing page (404) makes the member dead', async () => {
    const { view } = await lab('http', ['set http-get "/absent.html"']);
    expect(view).toMatch(/Seq\(1 port2\): state\(dead\)/);
  });

  it('https opens a TLS session, and a server that only speaks clear HTTP is dead', async () => {
    expect((await lab('https', [], true, true)).view).toMatch(/Seq\(1 port2\): state\(alive\)/);
    expect((await lab('https', ['set port 80'])).view).toMatch(/Seq\(1 port2\): state\(dead\)/);
  });

  it('dns is answered by a name server and by nothing else', async () => {
    expect((await lab('dns', ['set dns-request-domain "un.lab"'])).view).toMatch(/Seq\(1 port2\): state\(dead\)/);
    const { fgt, web, bench } = await lab('dns', ['set dns-request-domain "un.lab"']);
    await serveNames(bench, web);
    for (let round = 0; round < RECOVERY_ROUNDS; round++) await fgt.runSdwanHealthChecks();
    expect(await fgt.executeCommand('diagnose sys sdwan health-check')).toMatch(/Seq\(1 port2\): state\(alive\)/);
  });

  it('system-dns queries the DNS servers of the unit', async () => {
    const { fgt, web, bench } = await lab('ping');
    await serveNames(bench, web);
    await bench.shell(fgt, 'config system dns', 'set primary 10.2.0.10', 'end',
      'config system sdwan', 'config health-check', 'delete "hc"', 'edit "Default_DNS"', 'set members 1 2', 'next', 'end', 'end');
    await fgt.runSdwanHealthChecks();
    const view = await fgt.executeCommand('diagnose sys sdwan health-check');
    expect(view).toMatch(/Default_DNS[\s\S]*Seq\(1 port2\): state\(alive\)/);
    expect(view).toMatch(/Seq\(2 port3\): state\(dead\)/);
  });
});
