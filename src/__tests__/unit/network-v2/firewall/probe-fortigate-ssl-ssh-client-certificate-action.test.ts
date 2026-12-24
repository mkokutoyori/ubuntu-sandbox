/*
 * Probe: FortiOS 7.6.7 (firewall ssl-ssh-profile > config https) `client-certificate [bypass|inspect|block]` (default bypass): the action
 * when the server asks the client for a certificate during a deep-inspected session. The word did not exist, and the proxy, which opens its
 * own TLS session to the server without a client certificate, simply cut every mutual-TLS server. Now the proxy notices the server's
 * CertificateRequest: `bypass` hands the session end to end (the client's own certificate reaches the server), `block` and `inspect` close it
 * (a proxy cannot present the client's certificate, so inspecting such a session is not possible here: `inspect` behaves like `block`).
 *
 * Discriminated with git stash on src/network: 2 of 5 fall before the change (the default and the explicit bypass). The witness and the two
 * refusals pass either way: before the change the proxy cut every mutual-TLS server, which is also what block and inspect do.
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
async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

const site = (mutual: boolean) =>
  `server {\\n  listen 443 ssl;\\n  server_name _;\\n  ssl_certificate /etc/ssl/lab/srv.crt;\\n  ssl_certificate_key /etc/ssl/lab/srv.key;\\n${mutual ? '  ssl_client_certificate /etc/ssl/lab/ca.pem;\\n  ssl_verify_client on;\\n' : ''}  location / { return 200 "reached"; }\\n}\\n`;

async function lab(mutual: boolean, action: string | null) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1', 'mkdir -p /etc/ssl/lab']);
  await type(srv, [
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/ca.key -out /etc/ssl/lab/ca.pem -days 365 -subj "/CN=LabCA"',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/srv.key -out /etc/ssl/lab/srv.crt -days 365 -subj "/CN=192.168.20.10"',
    'openssl req -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/client.key -out /etc/ssl/lab/client.csr -subj "/CN=CLIENT_ADMIN"',
    'openssl x509 -req -in /etc/ssl/lab/client.csr -CA /etc/ssl/lab/ca.pem -CAkey /etc/ssl/lab/ca.key -CAcreateserial -out /etc/ssl/lab/client.crt -days 365',
    `sh -c 'printf "${site(mutual)}" > /etc/nginx/conf.d/lab.conf'`,
    'systemctl restart nginx',
  ]);
  for (const name of ['client.crt', 'client.key']) {
    const text = await srv.executeCommand(`cat /etc/ssl/lab/${name}`);
    await pc.executeCommand(`cat > /tmp/${name} <<'EOF'\n${text.trimEnd()}\nEOF`);
  }
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection',
    ...(action === null ? [] : [`set client-certificate ${action}`]), 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set inspection-mode proxy',
    'set ssl-ssh-profile "D"', 'next', 'end',
  ]);
  return { fgt, pc };
}

const fetch = (pc: LinuxPC) => pc.executeCommand('curl -sk --max-time 5 --cert /tmp/client.crt --key /tmp/client.key https://192.168.20.10/');

describe('ssl-ssh-profile client-certificate', () => {
  it('witness: a server without mutual TLS is served through the deep inspection', async () => {
    const { pc } = await lab(false, null);
    expect(await fetch(pc)).toContain('reached');
  });

  it('the default (bypass) hands a mutual-TLS session end to end', async () => {
    const { pc } = await lab(true, null);
    expect(await fetch(pc)).toContain('reached');
  });

  it('bypass written explicitly does the same and is rendered in the full configuration', async () => {
    const { fgt, pc } = await lab(true, 'bypass');
    expect(await fetch(pc)).toContain('reached');
    expect(await fgt.executeCommand('show full-configuration firewall ssl-ssh-profile D')).toContain('set client-certificate bypass');
  });

  it('block closes a session whose server asks for a client certificate', async () => {
    const { pc } = await lab(true, 'block');
    expect(await fetch(pc)).not.toContain('reached');
  });

  it('inspect cannot present the client certificate and closes it too', async () => {
    const { pc } = await lab(true, 'inspect');
    expect(await fetch(pc)).not.toContain('reached');
  });
});
