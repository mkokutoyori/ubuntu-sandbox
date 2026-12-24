/*
 * Probe: `config webfilter profile` / `config web` / `set youtube-restrict none|strict|moderate` and `set vimeo-restrict <string>`
 * (FortiOS 7.6.7 CLI reference, official_docs/forti-cli-ref-767.txt: "YouTube EDU filter level"; "Set Vimeo-restrict (7 = don't show
 * mature content, 134 = don't show unrated and mature content). A value of cookie content_rating"). Both attributes were refused. They are
 * now EVALUATED where the firewall terminates the connection (proxy-mode policy, the same path as SafeSearch): a request to YouTube
 * carries `YouTube-Restrict: Strict|Moderate` (the header YouTube documents for its restricted modes, on the hosts it lists) and a request
 * to vimeo.com carries the cookie `content_rating=<value>`, appended to an existing Cookie header. A request to another host, and the
 * default `none` / empty, are forwarded untouched. What a real FortiGate inserts beyond that is not captured.
 *
 * Measured before the change: 4 of 6 cases fall (the attributes are refused, so nothing is rewritten); the witness (nothing set) and the
 * other-host case pass either way.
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
  'server {\\n  listen 80;\\n  server_name _;\\n'
  + '  location /v { return 200 \\"yt=\\$http_youtube_restrict cookie=\\$http_cookie\\"; }\\n}\\n';

async function lab(webLines: readonly string[]) {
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
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web', ...webLines, 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set inspection-mode proxy',
    'set ssl-ssh-profile "certificate-inspection"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return { fgt, pc };
}

const fetchAs = (pc: LinuxPC, host: string, extra = '') =>
  pc.executeCommand(`curl -s --max-time 5 -H "Host: ${host}" ${extra} "http://192.168.20.10/v"`);

describe('youtube-restrict and vimeo-restrict', () => {
  it('witness: with nothing set the request reaches the server untouched', async () => {
    const { pc } = await lab([]);
    expect(await fetchAs(pc, 'www.youtube.com')).toContain('yt= cookie=');
  });

  it('the profile accepts and renders both attributes', async () => {
    const { fgt } = await lab(['set youtube-restrict strict', 'set vimeo-restrict 134']);
    const shown = await fgt.executeCommand('show webfilter profile WF');
    expect(shown).toContain('set youtube-restrict strict');
    expect(shown).toContain('set vimeo-restrict "134"');
  });

  it('strict inserts YouTube-Restrict: Strict on a YouTube request', async () => {
    const { pc } = await lab(['set youtube-restrict strict']);
    expect(await fetchAs(pc, 'www.youtube.com')).toContain('yt=Strict');
  });

  it('moderate inserts YouTube-Restrict: Moderate', async () => {
    const { pc } = await lab(['set youtube-restrict moderate']);
    expect(await fetchAs(pc, 'm.youtube.com')).toContain('yt=Moderate');
  });

  it('vimeo-restrict adds the content_rating cookie, after an existing cookie when there is one', async () => {
    const { pc } = await lab(['set vimeo-restrict 134']);
    expect(await fetchAs(pc, 'vimeo.com')).toContain('cookie=content_rating=134');
    expect(await fetchAs(pc, 'player.vimeo.com', '-H "Cookie: a=b"')).toContain('cookie=a=b; content_rating=134');
  });

  it('another host is left alone', async () => {
    const { pc } = await lab(['set youtube-restrict strict', 'set vimeo-restrict 7']);
    expect(await fetchAs(pc, 'example.org')).toContain('yt= cookie=');
  });
});
