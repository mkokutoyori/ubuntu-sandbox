/*
 * Probe: `config webfilter search-engine` / `set safesearch translate` ("Perform URL FortiGuard check on translated URL", FortiOS 7.6.7
 * CLI reference) was stored and never evaluated. Now, in a connection the firewall terminates (proxy-mode policy), a request that
 * matches such an engine is translated through its safesearch-str and the translated URL goes through the same web filter as a request
 * of its own: `regex::<pattern>::<replacement>` applies the pattern to the request target and builds the URL from the replacement
 * (\1 = first group, percent-decoded), and `case::google-translate` maps `<a-b--c>.translate.goog` to `a.b-c.<path>` (my reading of
 * Google's hostname encoding; the reference only names the case). A request whose translated URL the profile blocks is refused, one
 * whose translated URL is allowed, one that matches no engine, and an engine whose string cannot be applied, are forwarded.
 *
 * The blocked pattern is `*gambling.example*` and the requests spell the host with an encoded dot or dashes, so only the translated
 * URL matches it. Measured before the change: 2 of 5 cases fall (google-translate-1 and -2: nothing is checked on the translated URL);
 * the witness, the allowed translation and the request matching no engine pass either way.
 *
 * Limit, recorded in TODO.md: only terminated connections are checked (proxy-mode policy with deep inspection, or the clear HTTP proxy).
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

const SITE = 'server {\\n  listen 80;\\n  server_name _;\\n  location / { return 200 \\"reached\\"; }\\n}\\n';

async function lab() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1',
    'systemctl start nginx', `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`, 'systemctl restart nginx']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config webfilter urlfilter', 'edit 1', 'set name "BLOCKED"', 'config entries', 'edit 1', 'set url "*gambling.example*"', 'set type wildcard',
    'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web', 'set urlfilter-table 1', 'set safe-search url', 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set inspection-mode proxy',
    'set ssl-ssh-profile "certificate-inspection"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return pc;
}

const get = (pc: LinuxPC, host: string, target: string) =>
  pc.executeCommand(`curl -s --max-time 5 -H "Host: ${host}" "http://192.168.20.10${target}"`);

describe('search engine translate mode', () => {
  it('witness: a blocked host is blocked on its own request', async () => {
    const pc = await lab();
    expect(await get(pc, 'www.gambling.example', '/')).not.toContain('reached');
  });

  it('google-translate-1: the u= URL goes through the web filter', async () => {
    const pc = await lab();
    expect(await get(pc, 'translate.google.com', '/translate?u=http%3A%2F%2Fwww.gambling%2Eexample%2Fx')).not.toContain('reached');
  });

  it('google-translate-1: an allowed translated URL is forwarded', async () => {
    const pc = await lab();
    expect(await get(pc, 'translate.google.com', '/translate?u=http%3A%2F%2Fwww.news.example%2Fx')).toContain('reached');
  });

  it('google-translate-2: the translate.goog hostname decodes to the translated host', async () => {
    const pc = await lab();
    expect(await get(pc, 'www-gambling-example.translate.goog', '/')).not.toContain('reached');
  });

  it('a request that matches no translate engine is forwarded', async () => {
    const pc = await lab();
    expect(await get(pc, 'www.news.example', '/translate?q=cats')).toContain('reached');
  });
});
