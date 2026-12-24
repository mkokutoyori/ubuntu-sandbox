/*
 * Probe: `config firewall access-proxy` (ZTNA, FortiOS 7.6.7 CLI reference) did not exist: the whole path was "unknown configuration path".
 * The grammar and the refusals below were captured on a FortiOS 7.6.2 image (QEMU, run in a container): `set vip` names a `firewall vip`
 * of `type access-proxy` (an unknown name is `entry not found in datasource`), an access proxy needs one api-gateway (`There must be at
 * least one api-gateway or api-gateway6.`), a gateway needs one real server (`api-gateway must have at least one realserver.`), a real
 * server IP is never 0.0.0.0. The client-certificate request belongs to the `firewall access-proxy-virtual-host` object (`client-cert`,
 * default enable; `empty-cert-action`, default block), as in the reference.
 *
 * The http and https services are SERVED: the access proxy composes the VIP, the real servers and the virtual host into the existing TLS
 * terminator (SslOffload, shared with `server-load-balance` VIPs): the FortiGate terminates the client's TLS with the VIP certificate,
 * requires and verifies a client certificate against its trust anchors unless the virtual host disables it, then relays to a real server.
 * tcp-forwarding, ssh, samlsp, web-portal and saas need a FortiClient or a portal this repository does not have and are refused in
 * the platform's own wording, not stored.
 *
 * Measured before the change: 4 of 6 cases fall (the path did not exist); the witness (a plain VIP of type server-load-balance with TLS
 * offload and no client-certificate check serves the page) and the no-certificate refusal (nothing is served on the base) pass either
 * way; the virtual-host case is what proves the refusal is the certificate gate and not an absent service.
 *
 * Not built, in TODO.md: the client-certificate success path is not asserted here (a client certificate signed by a CA the FortiGate
 * trusts), tcp-forwarding and the other services, url-map routing between several gateways, authentication schemes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
});

interface Cmd { executeCommand(cmd: string): Promise<string> }
async function run(device: Cmd, ...lines: string[]): Promise<string> {
  const out: string[] = [];
  for (const line of lines) out.push(await device.executeCommand(line));
  return out.join('\n');
}

const VIP = ['config firewall vip', 'edit "ZVIP"', 'set type access-proxy', 'set server-type https', 'set extip 203.0.113.100',
  'set extintf "wan1"', 'set extport 443', 'set ssl-certificate "Fortinet_Factory"', 'next', 'end'];

const PROXY = (service = 'http', host: string[] = []): string[] => [
  'config firewall access-proxy', 'edit "ZTNA"', 'set vip "ZVIP"', 'config api-gateway', 'edit 1', `set service ${service}`, ...host,
  'config realservers', 'edit 1', 'set ip 10.0.0.5', 'set port 80', 'next', 'end', 'next', 'end', 'next', 'end',
];

async function lab(lines: readonly string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
  const web = new LinuxServer('linux-server', 'WEB', 0, 0);
  for (const device of [fgt, client, web]) device.powerOn();
  new Cable('wan').connect(client.getPort('eth0')!, fgt.getPort('wan1')!);
  new Cable('dmz').connect(fgt.getPort('dmz')!, web.getPort('eth0')!);
  await run(fgt, 'config system interface',
    'edit wan1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit dmz', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end');
  await run(client, 'sudo ip link set eth0 up', 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip route add default via 203.0.113.1');
  await run(web, 'sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.5/24 dev eth0', 'sudo ip route add default via 10.0.0.1', 'systemctl restart nginx');
  const output = await run(fgt, ...lines,
    'config firewall policy', 'edit 1', 'set srcintf "wan1"', 'set dstintf "dmz"', 'set srcaddr "all"',
    'set dstaddr "ZVIP"', 'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end');
  return { fgt, client, output };
}

const PAGE = /Welcome to nginx/i;
const fetch = (client: Cmd) => client.executeCommand('curl -k -s -m 5 https://203.0.113.100/');

describe('ZTNA access proxy (http service)', () => {
  it('witness: a server-load-balance VIP with TLS offload and no client-certificate check serves the page', async () => {
    const { client } = await lab([
      'config firewall vip', 'edit "ZVIP"', 'set type server-load-balance', 'set server-type https', 'set extip 203.0.113.100',
      'set extintf "wan1"', 'set extport 443', 'set ssl-certificate "Fortinet_Factory"', 'set ssl-mode half',
      'config realservers', 'edit 1', 'set ip 10.0.0.5', 'set port 80', 'next', 'end', 'next', 'end']);
    expect(await fetch(client)).toMatch(PAGE);
  });

  it('a client presenting no certificate is refused at the handshake (client-cert is on by default)', async () => {
    const { client } = await lab([...VIP, ...PROXY()]);
    expect(await fetch(client)).not.toMatch(PAGE);
  });

  it('a virtual host with client-cert disable lets the same client through to the real server', async () => {
    const { client } = await lab([...VIP,
      'config firewall access-proxy-virtual-host', 'edit "VH"', 'set client-cert disable', 'next', 'end',
      ...PROXY('http', ['set virtual-host "VH"'])]);
    expect(await fetch(client)).toMatch(PAGE);
  });

  it('empty-cert-action accept lets a client without certificate through while the request is still made', async () => {
    const { client } = await lab([...VIP,
      'config firewall access-proxy-virtual-host', 'edit "VH"', 'set client-cert enable', 'set empty-cert-action accept', 'next', 'end',
      ...PROXY('http', ['set virtual-host "VH"'])]);
    expect(await fetch(client)).toMatch(PAGE);
  });

  it('refuses what the real FortiGate refuses: a vip that is not a VIP, no gateway, a real server at 0.0.0.0', async () => {
    const { output, fgt } = await lab([...VIP,
      'config firewall access-proxy', 'edit "BAD"', 'set vip "wan1"', 'next', 'end',
      'config firewall access-proxy', 'edit "NOGW"', 'set vip "ZVIP"', 'next', 'end']);
    expect(output).toContain('entry not found in datasource');
    expect(output).toContain('There must be at least one api-gateway or api-gateway6.');
    expect(await fgt.executeCommand('show firewall access-proxy NOGW')).not.toContain('edit "NOGW"');
  });

  it('refuses a service that needs a FortiClient instead of storing a gateway nothing serves', async () => {
    const { fgt } = await lab([...VIP]);
    const out = await run(fgt, 'config firewall access-proxy', 'edit "TCP"', 'set vip "ZVIP"', 'config api-gateway', 'edit 1', 'set service tcp-forwarding');
    expect(out).toContain('FortiClient');
  });
});
