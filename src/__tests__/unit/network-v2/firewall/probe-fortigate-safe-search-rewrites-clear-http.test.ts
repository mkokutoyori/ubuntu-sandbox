/*
 * Probe: SafeSearch on clear HTTP. The deep-inspection proxy rewrote the decrypted HTTPS request, clear HTTP was stored and never
 * rewritten (a packet forwarder cannot grow a TCP payload without breaking sequence numbers). A policy in proxy inspection mode whose
 * web filter profile carries `safe-search` now has its port-80 connections terminated by `ClearHttpProxy` (a TcpInterceptor, the same
 * mechanism as deep inspection and SSL offload): the request is scanned and rewritten by the one `scanDecrypted` path, forwarded to the
 * server over a second connection, and the answer relayed. `url` appends the engine string to the request target, `header` inserts a
 * header line; a request carrying no query code, a policy in flow mode and a profile without safe-search are forwarded untouched.
 *
 * Measured before the change: 2 of 5 cases fall (url and header modes: nothing is rewritten); the witness (no safe-search), the request
 * without the query code and the flow-mode policy (nothing to rewrite, nothing rewritten) pass either way.
 *
 * Whether real FortiOS rewrites clear HTTP in flow mode is not captured: the simulator rewrites in proxy mode only.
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
  + '  location /search { return 200 \\"uri=\\$request_uri flag=\\$http_x_safe_flag\\"; }\\n}\\n';

async function lab(safeSearch: readonly string[], engine: readonly string[], mode = 'proxy') {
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
    ...engine,
    'config webfilter profile', 'edit "WF"', `set feature-set ${mode}`, 'config web',
    ...(safeSearch.length > 0 ? [`set safe-search ${safeSearch.join(' ')}`] : []), 'end', 'next', 'end',
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', `set inspection-mode ${mode}`,
    'set ssl-ssh-profile "certificate-inspection"', 'set webfilter-profile "WF"', 'next', 'end',
  ]);
  return { fgt, pc };
}

const ENGINE = (mode: string, text: string) => [
  'config webfilter search-engine', 'edit "local"', 'set hostname "192\\.168\\.20\\.10"', 'set url "^\\/search"',
  'set query "q="', `set safesearch ${mode}`, `set safesearch-str "${text}"`, 'next', 'end',
];

const search = (pc: LinuxPC, query = 'q=cats') => pc.executeCommand(`curl -s --max-time 5 "http://192.168.20.10/search?${query}"`);

describe('safe search rewrites clear HTTP through the terminating proxy', () => {
  it('witness: without safe-search on the profile the request reaches the server untouched', async () => {
    const { pc } = await lab([], ENGINE('url', '&safe=active'));
    expect(await search(pc)).toContain('uri=/search?q=cats flag=');
  });

  it('url mode appends the engine string to the query URL', async () => {
    const { pc } = await lab(['url'], ENGINE('url', '&safe=active'));
    expect(await search(pc)).toContain('uri=/search?q=cats&safe=active');
  });

  it('safesearch-str does not exist in header mode, as on the box, so nothing is inserted', async () => {
    const { pc } = await lab(['header'], ENGINE('header', 'X-Safe-Flag: on'));
    expect(await search(pc)).toMatch(/flag=$/m);
  });

  it('a request that does not carry the query code is left alone', async () => {
    const { pc } = await lab(['url'], ENGINE('url', '&safe=active'));
    expect(await search(pc, 'x=1')).toContain('uri=/search?x=1 flag=');
  });

  it('a flow-mode policy forwards the packets untouched', async () => {
    const { pc } = await lab(['url'], ENGINE('url', '&safe=active'), 'flow');
    expect(await search(pc)).toContain('uri=/search?q=cats flag=');
  });
});
