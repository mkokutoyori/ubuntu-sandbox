/*
 * Probe: ssl-ssh-profile `config https` / `sni-server-cert-check` (FortiOS 7.6.7 CLI reference, ssl-ssh-profile): the SNI of the ClientHello
 * is compared with the CN or SAN of the certificate the server returned. `enable` (default) uses the certificate CN for URL filtering on a
 * mismatch, `strict` closes the connection, `disable` does not check. Before the change the setting was not in the schema, so a client
 * naming one site in the SNI and reaching another (domain fronting) was served and filtered on the name it chose.
 *
 * curl 8.5.0 (lib/vtls/vtls.c) sends the URL host as SNI unless it is an IP literal; the simulator's curl sent none, which is fixed in the same
 * change because the check has nothing to read otherwise.
 *
 * Discriminated with git stash on src/network: 2 of 4 fall before the change (strict and enable on a mismatch); the witness (the SNI-less
 * client was filtered on its Host, the certificate CN) and `disable` pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(c: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

const SITE =
  'server {\\n  listen 443 ssl;\\n  server_name _;\\n  root /var/www/html;\\n  index index.nginx-debian.html;\\n'
  + '  ssl_certificate /etc/ssl/certs/srv.crt;\\n  ssl_certificate_key /etc/ssl/private/srv.key;\\n}\\n';

async function lab(check: string) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1',
    'systemctl start nginx', 'mkdir -p /etc/ssl/certs /etc/ssl/private',
    'openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/srv.key -out /etc/ssl/certs/srv.crt -days 365 -nodes -subj "/CN=gambling.lan"',
    `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`,
    'printf "served" > /var/www/html/index.nginx-debian.html',
    'systemctl restart nginx']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection',
    `set sni-server-cert-check ${check}`, 'end', 'next', 'end',
    'config webfilter urlfilter', 'edit 1', 'set name "BLOCKED"', 'config entries', 'edit 1', 'set url "*gambling*"', 'set type wildcard',
    'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set inspection-mode proxy',
    'set ssl-ssh-profile "D"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return pc;
}

const reach = (pc: LinuxPC, name: string) =>
  pc.executeCommand(`curl -sk --max-time 5 --resolve ${name}:443:192.168.20.10 https://${name}/`);

describe('sni-server-cert-check', () => {
  it('witness: an SNI that the certificate covers is served and filtered on its own name', async () => {
    const pc = await lab('strict');
    expect(await reach(pc, 'gambling.lan')).toContain('Web Page Blocked');
  });

  it('strict closes the connection when the SNI is not in the certificate', async () => {
    const pc = await lab('strict');
    const out = await reach(pc, 'innocent.lan');
    expect(out).not.toContain('served');
    expect(out).not.toContain('Web Page Blocked');
  });

  it('enable filters on the certificate CN when the SNI does not match', async () => {
    const pc = await lab('enable');
    expect(await reach(pc, 'innocent.lan')).toContain('Web Page Blocked');
  });

  it('disable does not check: the SNI the client chose is what gets served', async () => {
    const pc = await lab('disable');
    expect(await reach(pc, 'innocent.lan')).toContain('served');
  });
});
