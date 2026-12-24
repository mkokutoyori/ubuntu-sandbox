/*
 * Probe: `config firewall proxy-address` (captured on a real FortiOS 7.6.2 build3462: type host-regex with host-regex; url with host,
 * path and query; method with method; header with header-name and header; `category`, `ua`, `src-advanced`, `dst-advanced` and `saas` exist
 * on the real box; an invalid regular expression answers `node_check_object fail! for host-regex (` with code -653). A proxy-policy
 * names one in `dstaddr`, and the explicit web proxy decides on the REAL request: host name, path, query, method and headers.
 * Types the proxy cannot decide are refused in the schema (rule 6) rather than stored. Before the change 6 of the 9 cases fell (git stash); the
 * witness and the two ACCEPTING twins (host-regex and url path that match) pass either way, for a reason worth naming: with the table
 * missing, `set dstaddr "A"` was refused and the policy kept `all`, which accepts everything. The four refusing cases and the
 * method / header pairs are what prove the match decides.
 *
 * PC -- port2 [FGT] port3 -- server; no ordinary firewall policy exists, so only the proxy path can carry the request.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

interface Cmd { executeCommand(c: string): Promise<string> }
async function type(device: Cmd, lines: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const line of lines) out.push(await device.executeCommand(line));
  return out;
}

const policy = (id: number, action: string, extra: readonly string[] = []) => [
  'config firewall proxy-policy', `edit ${id}`, 'set proxy explicit-web', 'set srcintf "port2"', 'set dstintf "port3"',
  'set srcaddr "all"', 'set dstaddr "all"', `set action ${action}`, ...extra, 'next', 'end',
];

async function lab(proxyLines: readonly string[], interfaceFlag = true) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1']);
  await srv.executeCommand('systemctl start nginx');
  const replies = await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping',
    ...(interfaceFlag ? ['set explicit-web-proxy enable'] : []), 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    ...proxyLines,
  ]);
  return { fgt, pc, srv, replies };
}

const ENABLE = ['config web-proxy explicit', 'set status enable', 'set http-incoming-port 8080', 'end'];
const viaProxy = (pc: LinuxPC, url = 'http://192.168.20.10/') =>
  pc.executeCommand(`curl -s -m 5 -i -x http://192.168.10.1:8080 ${url}`);


const addr = (name: string, ...lines: readonly string[]) => ['config firewall proxy-address', `edit "${name}"`, ...lines, 'next', 'end'];
const withAddress = (name: string) => [
  'config firewall proxy-policy', 'edit 1', 'set proxy explicit-web', 'set srcintf "port2"', 'set dstintf "port3"',
  'set srcaddr "all"', `set dstaddr "${name}"`, 'set action accept', 'next', 'end',
];

describe('firewall proxy-address in a proxy-policy', () => {
  it('witness: an accepting policy with no address relays the page', async () => {
    const { pc } = await lab([...ENABLE, ...policy(1, 'accept')]);
    expect(await viaProxy(pc)).toMatch(/HTTP\/1\.1 200/);
  });

  it('host-regex that matches the requested host accepts', async () => {
    const { pc } = await lab([...ENABLE, ...addr('A', 'set type host-regex', 'set host-regex "^192\\\\.168\\\\.20\\\\."'), ...withAddress('A')]);
    expect(await viaProxy(pc)).toMatch(/HTTP\/1\.1 200/);
  });

  it('host-regex that does not match leaves the default deny', async () => {
    const { pc } = await lab([...ENABLE, ...addr('A', 'set type host-regex', 'set host-regex "^example\\\\.com$"'), ...withAddress('A')]);
    expect(await viaProxy(pc)).toMatch(/HTTP\/1\.1 403/);
  });

  it('url path that matches the requested path accepts', async () => {
    const { pc } = await lab([...ENABLE, ...addr('A', 'set type url', 'set host "all"', 'set path "^/$"'), ...withAddress('A')]);
    expect(await viaProxy(pc)).toMatch(/HTTP\/1\.1 200/);
  });

  it('url path that does not match leaves the default deny', async () => {
    const { pc } = await lab([...ENABLE, ...addr('A', 'set type url', 'set host "all"', 'set path "^/private"'), ...withAddress('A')]);
    expect(await viaProxy(pc)).toMatch(/HTTP\/1\.1 403/);
  });

  it('method get accepts a GET, method post does not', async () => {
    const get = await lab([...ENABLE, ...addr('A', 'set type method', 'set host "all"', 'set method get'), ...withAddress('A')]);
    expect(await viaProxy(get.pc)).toMatch(/HTTP\/1\.1 200/);
    const post = await lab([...ENABLE, ...addr('A', 'set type method', 'set host "all"', 'set method post'), ...withAddress('A')]);
    expect(await viaProxy(post.pc)).toMatch(/HTTP\/1\.1 403/);
  });

  it('header matches the request header by name and regular expression', async () => {
    const hit = await lab([...ENABLE, ...addr('A', 'set type header', 'set host "all"', 'set header-name "User-Agent"', 'set header "curl"'), ...withAddress('A')]);
    expect(await viaProxy(hit.pc)).toMatch(/HTTP\/1\.1 200/);
    const miss = await lab([...ENABLE, ...addr('A', 'set type header', 'set host "all"', 'set header-name "User-Agent"', 'set header "firefox"'), ...withAddress('A')]);
    expect(await viaProxy(miss.pc)).toMatch(/HTTP\/1\.1 403/);
  });

  it('an invalid regular expression is refused as on the real box', async () => {
    const { replies } = await lab(['config firewall proxy-address', 'edit "A"', 'set type host-regex', 'set host-regex "("']);
    expect(replies.join('\n')).toContain('node_check_object fail! for host-regex (');
    expect(replies.join('\n')).toContain('Return code -653');
  });

  it('types the proxy cannot decide are refused, not stored', async () => {
    const { replies } = await lab(['config firewall proxy-address', 'edit "A"', 'set type category']);
    expect(replies.join('\n')).toMatch(/explicit web proxy sees the host/);
  });
});
