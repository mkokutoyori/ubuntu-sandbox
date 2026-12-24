/*
 * Probe: a policy inspected by the proxy takes TCP 80 (clear HTTP) or 443 (deep inspection) on the FortiGate, and everything else that lives on that
 * port died with it.
 *  - the captive portal no longer redirected anyone: the connection of an unidentified user reached the proxy, which had no profile for it and closed;
 *  - the profile was remembered per client address and server, not per connection, and never forgotten: once identified and inspected, a user whose
 *    identity had been cleared was still served through the old policy, without the portal (a security criterion that failed open);
 *  - the administration page of the FortiGate on 443 stopped answering as soon as one HTTPS connection had been inspected.
 * A connection no profile claims is now handed to the web server of the FortiGate, which answers for the portal and for the administration.
 * Discriminated with git stash on src/network: 3 of 4 fall; the witness (the portal redirects when nothing is proxied) passes either way.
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

interface Cmd { executeCommand(command: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

const SITE = 'server {\\n listen 80;\\n listen 443 ssl;\\n root /var/www/html;\\n ssl_certificate /etc/ssl/certs/s.crt;\\n ssl_certificate_key /etc/ssl/private/s.key;\\n}\\n';
const policy = (id: number, from: string, ...extra: string[]) => [`edit ${id}`, `set srcintf "${from}"`, 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set service "ALL"', 'set schedule "always"', 'set action accept', 'set nat enable', ...extra, 'next'];
const PROXIED = ['set utm-status enable', 'set inspection-mode proxy', 'set av-profile "AV"', 'set webfilter-profile "WF"', 'set ssl-ssh-profile "D"'];

async function lab() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const user = new LinuxPC('linux-pc', 'USER', 0, 0);
  const visitor = new LinuxPC('linux-pc', 'VISITOR', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  new Cable('a').connect(user.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('b').connect(visitor.getPort('eth0')!, fgt.getPort('port4')!);
  new Cable('c').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  for (const [host, address, gateway] of [[user, '192.168.10.10', '192.168.10.1'], [visitor, '192.168.40.10', '192.168.40.1'], [srv, '192.168.20.10', '192.168.20.1']] as const) {
    await type(host, ['sudo ip link set eth0 up', `sudo ip addr add ${address}/24 dev eth0`, `sudo ip route add default via ${gateway}`]);
  }
  await type(srv, ['mkdir -p /etc/ssl/private /etc/ssl/certs', 'openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/s.key -out /etc/ssl/certs/s.crt -days 9 -nodes -subj "/CN=s"',
    `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`, "printf 'page' > /var/www/html/index.html", 'systemctl restart nginx']);
  await type(fgt, ['config system interface',
    'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess https', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next',
    'edit port4', 'set mode static', 'set ip 192.168.40.1 255.255.255.0', 'next', 'end',
    'config user local', 'edit "rosalie"', 'set type password', 'set passwd "Guichet2026"', 'next', 'end',
    'config user group', 'edit "GRP"', 'set member "rosalie"', 'next', 'end',
    'config antivirus profile', 'edit "AV"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web', 'set safe-search url header', 'end', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
    'config firewall policy', ...policy(1, 'port2', 'set groups "GRP"', ...PROXIED), ...policy(2, 'port4', ...PROXIED), 'end']);
  const page = (host: Cmd, scheme = 'http') => host.executeCommand(`curl -ski --max-time 3 ${scheme}://192.168.20.10/`);
  return { fgt, user, visitor, page };
}

describe('the proxy, the portal and the administration share a port', () => {
  it('witness: with nothing proxied yet, an unidentified user is redirected', async () => {
    const { user, page } = await lab();
    expect(await page(user)).toContain('303 See Other');
  });

  it('a connection proxied for someone else does not take the portal away', async () => {
    const { user, visitor, page } = await lab();
    expect(await page(visitor)).toContain('200 OK');
    expect(await page(user)).toContain('303 See Other');
  });

  it('an identity that is cleared sends the user back to the portal, whatever was proxied before', async () => {
    const { fgt, user, page } = await lab();
    await fgt.getAuthPortal().authenticate('192.168.10.10', { username: 'rosalie', password: 'Guichet2026' });
    expect(await page(user)).toContain('200 OK');
    await type(fgt, ['diagnose firewall auth clear']);
    const refused = await page(user);
    expect(refused).toContain('303 See Other');
    expect(refused).not.toContain('page');
  });

  it('the administration page still answers on 443 after an inspected connection', async () => {
    const { user, visitor, page } = await lab();
    const admin = () => user.executeCommand('curl -ski --max-time 3 https://192.168.10.1/');
    const before = await admin();
    expect(before).toMatch(/^HTTP\/1\.1 \d{3}/);
    expect(await page(visitor, 'https')).toContain('200 OK');
    expect((await admin()).split('\n')[0]).toBe(before.split('\n')[0]);
  });
});
