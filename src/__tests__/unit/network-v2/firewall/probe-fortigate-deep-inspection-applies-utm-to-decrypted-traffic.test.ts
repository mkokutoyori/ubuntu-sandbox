/*
 * Probe: the deep-inspection proxy decrypted the session and relayed the plaintext without looking at it, so an antivirus or web filter
 * profile of the policy never saw an HTTPS request or response. Now the decrypted request goes through the policy's web filter, IPS and file
 * filter and the decrypted response through its antivirus, with the same scanners as clear HTTP (ContentInspector); a blocked exchange is
 * answered to the client over the intercepted TLS session with a replacement page ("Web Page Blocked", "High Security Alert") and closed,
 * and the verdict is logged like a clear-HTTP one. The wording of the pages is recalled from the FortiOS default replacement messages (the
 * CLI reference does not quote them); the status is 403.
 *
 * Discriminated with git stash on src/network: 2 of 4 fall before the change (the EICAR response and the URL filter); the witnesses
 * (a clean page through the same policy, and EICAR with UTM off) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(c: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

const SITE =
  'server {\\n  listen 443 ssl;\\n  server_name _;\\n  root /var/www/html;\\n  index index.nginx-debian.html;\\n'
  + '  ssl_certificate /etc/ssl/certs/srv.crt;\\n  ssl_certificate_key /etc/ssl/private/srv.key;\\n}\\n';

async function lab(utm: boolean) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1',
    'systemctl start nginx', 'mkdir -p /etc/ssl/certs /etc/ssl/private',
    'openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/srv.key -out /etc/ssl/certs/srv.crt -days 365 -nodes -subj "/CN=192.168.20.10"',
    `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`,
    `printf '%s' '${EICAR_SIGNATURE}' > /var/www/html/eicar.txt`,
    'printf "clean-page" > /var/www/html/clean.txt',
    'systemctl restart nginx']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
    'config antivirus profile', 'edit "AV"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end',
    'config webfilter urlfilter', 'edit 1', 'set name "BLOCKED"', 'config entries', 'edit 1', 'set url "*gambling*"', 'set type wildcard',
    'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', `set utm-status ${utm ? 'enable' : 'disable'}`, 'set inspection-mode proxy',
    'set ssl-ssh-profile "D"', 'set av-profile "AV"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return { fgt, pc };
}

const get = (pc: LinuxPC, path: string) => pc.executeCommand(`curl -sk --max-time 5 https://192.168.20.10/${path}`);

describe('deep inspection applies the UTM profiles to the decrypted exchange', () => {
  it('witness: a clean page crosses the same policy', async () => {
    const { pc } = await lab(true);
    expect(await get(pc, 'clean.txt')).toContain('clean-page');
  });

  it('witness: with UTM off the EICAR test file is delivered', async () => {
    const { pc } = await lab(false);
    expect(await get(pc, 'eicar.txt')).toContain('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
  });

  it('the antivirus blocks EICAR in the decrypted response and the client gets a replacement page', async () => {
    const { pc } = await lab(true);
    const out = await get(pc, 'eicar.txt');
    expect(out).toContain('High Security Alert');
    expect(out).not.toContain('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
  });

  it('the web filter blocks a URL of the decrypted request', async () => {
    const { pc } = await lab(true);
    expect(await get(pc, 'gambling/poker')).toContain('Web Page Blocked');
  });
});
