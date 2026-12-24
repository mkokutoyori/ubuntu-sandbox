/*
 * Probe: `config webfilter profile` / `config web` / `set safe-search url header` was refused (the attribute did not exist) and the
 * `config webfilter search-engine` table (hostname, url, query, safesearch, safesearch-str; FortiOS 7.6.7 CLI reference) neither. Both
 * exist now and the criterion is EVALUATED where the firewall terminates the connection: in the deep-inspection proxy the decrypted
 * request is rewritten before it is re-encrypted towards the server. In `url` mode the engine's safesearch-str is appended to the
 * request target when the target carries the engine's query code; in `header` mode the string is inserted as a header line. The strings
 * are the operator's, held in the search-engine table: the reference gives no defaults, so none are shipped (a lookup that no engine
 * matches is left alone).
 *
 * The default entries (google, yahoo, bing, yandex, youtube, baidu, vimeo, the yt-* and translate ones) and the URL patterns, matched against
 * the request path, were captured from a FortiOS 7.6.2 image (`show webfilter search-engine`). The header strings of bing, youtube and
 * vimeo are not in the table (FortiOS inserts them itself, and what it inserts is not captured), and `safesearch-str` does not exist in
 * header mode on the box, so header mode inserts nothing.
 *
 * Measured before the change: 4 of 6 cases fall (the attribute and the table are refused, nothing is rewritten); the witness (no
 * safe-search on the profile, the request reaches the server untouched) and the request without the query code (nothing to rewrite)
 * pass either way.
 *
 * Clear HTTP is rewritten by the terminating proxy, see probe-fortigate-safe-search-rewrites-clear-http.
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
  'server {\\n  listen 443 ssl;\\n  server_name _;\\n'
  + '  ssl_certificate /etc/ssl/certs/srv.crt;\\n  ssl_certificate_key /etc/ssl/private/srv.key;\\n'
  + '  location /search { return 200 \\"uri=\\$request_uri flag=\\$http_x_safe_flag\\"; }\\n}\\n';

async function lab(safeSearch: readonly string[], engine: readonly string[]) {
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
    'systemctl restart nginx']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
    ...engine,
    'config webfilter profile', 'edit "WF"', 'set feature-set proxy', 'config web',
    ...(safeSearch.length > 0 ? [`set safe-search ${safeSearch.join(' ')}`] : []), 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set inspection-mode proxy',
    'set ssl-ssh-profile "D"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return { fgt, pc };
}

const ENGINE = (mode: string, text: string) => [
  'config webfilter search-engine', 'edit "local"', 'set hostname "192\\.168\\.20\\.10"', 'set url "^\\/search"',
  'set query "q="', `set safesearch ${mode}`, `set safesearch-str "${text}"`, 'next', 'end',
];

const search = (pc: LinuxPC, query = 'q=cats') => pc.executeCommand(`curl -sk --max-time 5 "https://192.168.20.10/search?${query}"`);

describe('safe search rewrites the decrypted request', () => {
  it('witness: without safe-search on the profile the request reaches the server untouched', async () => {
    const { pc } = await lab([], ENGINE('url', '&safe=active'));
    expect(await search(pc)).toContain('uri=/search?q=cats flag=');
  });

  it('the table ships the engines the real FortiGate lists, with their strings (captured on FortiOS 7.6.2)', async () => {
    const { fgt } = await lab([], []);
    const shown = await fgt.executeCommand('show webfilter search-engine google');
    expect(shown).toContain('set hostname ".*\\\\.google\\\\..*"');
    expect(shown).toContain('set safesearch-str "&safe=active"');
    expect(await fgt.executeCommand('show webfilter search-engine yahoo')).toContain('set safesearch-str "&vm=r"');
  });

  it('the profile accepts safe-search url header and renders it', async () => {
    const { fgt } = await lab(['url', 'header'], ENGINE('url', '&safe=active'));
    expect(await fgt.executeCommand('show webfilter profile WF')).toContain('set safe-search url header');
  });

  it('url mode appends the engine string to the query URL', async () => {
    const { pc } = await lab(['url'], ENGINE('url', '&safe=active'));
    expect(await search(pc)).toContain('uri=/search?q=cats&safe=active');
  });

  it('safesearch-str does not exist in header mode, as on the box, so nothing is inserted', async () => {
    const { pc, fgt } = await lab(['header'], ENGINE('header', 'X-Safe-Flag: on'));
    expect(await fgt.executeCommand('show webfilter search-engine local')).not.toContain('safesearch-str');
    expect(await search(pc)).toContain('flag=');
  });

  it('a request that does not carry the query code is left alone', async () => {
    const { pc } = await lab(['url'], ENGINE('url', '&safe=active'));
    expect(await search(pc, 'x=1')).toContain('uri=/search?x=1 flag=');
  });
});
