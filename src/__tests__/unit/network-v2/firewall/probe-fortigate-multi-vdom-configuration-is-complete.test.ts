/**
 * With several VDOMs, the whole configuration must carry every one of them.
 *
 * Authority: the FortiOS 7.6.2 administration guide configures global objects
 * between `config global` and `end` and each domain between `config vdom`,
 * `edit <name>` and `end`, and shows the first line of a backup
 * (`#config-version=...:opmode=0:vdom=0:user=admin`), where `vdom` says whether
 * the mode is on.
 *
 * Measured before: `show`, `execute backup config`, the topology export and the
 * HA synchronisation rendered the global objects and the `root` domain only; the
 * policies and routes of every other domain were lost at the first import or
 * restore, and a restored box was no longer in multi-VDOM mode. Restoring and HA
 * synchronisation also replayed the text line by line outside the command loop,
 * which dropped the encoded secrets and the certificates written on several lines.
 *
 * On the previous commit 6 of 8 cases fall. The two that hold either way are the
 * witnesses: the lab itself, and the single-VDOM layout.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { Equipment } from '@/network/equipment/Equipment';
import { buildConnection } from '@/store/networkStore';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { exportTopology, importTopology } from '@/store/topologySerializer';

async function type(fw: FortiGate, ...lines: string[]): Promise<string> {
  let said = '';
  for (const line of lines) said = await fw.executeCommand(line);
  return said;
}

const policy = (id: number, name: string, from: string, to: string): string[] => ['config firewall policy', `edit ${id}`, `set name "${name}"`,
  `set srcintf "${from}"`, `set dstintf "${to}"`, 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set schedule "always"',
  'set action accept', 'next', 'end'];

describe('the configuration of a multi-VDOM FortiGate', () => {
  let fw: FortiGate;
  let clock: VirtualTimeScheduler;

  beforeEach(async () => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    fw = new FortiGate('firewall-fortinet', 'FGT');
    await type(fw, 'config system global', 'set vdom-mode multi-vdom', 'end', 'config vdom', 'edit BRANCH', 'end',
      'config global', 'config system interface', 'edit port3', 'set vdom BRANCH', 'set mode static', 'set ip 10.8.0.1 255.255.255.0', 'next', 'end', 'end',
      'config vdom', 'edit root', 'config vpn ipsec phase1-interface', 'edit TUNNEL', 'set interface port1', 'set ike-version 2',
      'set remote-gw 192.0.2.9', 'set psksecret Secret-2026', 'set proposal aes256-sha256', 'next', 'end',
      ...policy(1, 'Root-rule', 'port2', 'port1'), 'end',
      'config vdom', 'edit BRANCH', 'config router static', 'edit 1', 'set gateway 10.8.0.254', 'set device port3', 'next', 'end',
      ...policy(1, 'Branch-rule', 'port3', 'port3'), 'end');
  });

  const branch = (box: FortiGate): Promise<string> => type(box, 'sudo BRANCH show firewall policy');

  it('witness: the domain holds its own policy', async () => {
    expect(await branch(fw)).toContain('Branch-rule');
    expect(await type(fw, 'sudo root show firewall policy')).not.toContain('Branch-rule');
  });

  it('witness: without VDOMs the layout has neither header nor scopes', async () => {
    const plain = await type(new FortiGate('firewall-fortinet', 'ONE'), 'show');
    expect(plain).not.toMatch(/^config (global|vdom)$|config-version/m);
  });

  it('`show` prints the domains, then the global part, then each domain', async () => {
    const shown = await type(fw, 'show');
    const order = ['#config-version=', 'config vdom\n    edit "root"', 'config global', 'config vdom\nedit root', 'config vdom\nedit BRANCH'];
    const places = order.map((text) => shown.indexOf(text));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(shown.slice(places[4])).toContain('Branch-rule');
    expect(shown.slice(places[2], places[3])).not.toContain('config firewall policy');
  });

  it('inside a domain or the global part, `show` prints that part alone', async () => {
    const inBranch = await type(fw, 'config vdom', 'edit BRANCH', 'show');
    expect(inBranch).toContain('Branch-rule');
    expect(inBranch).not.toContain('config system interface');
    const inGlobal = await type(fw, 'end', 'config global', 'show');
    expect(inGlobal).toContain('config system interface');
    expect(inGlobal).not.toContain('Root-rule');
  });

  it('an exported topology gives every domain back, without a warning', async () => {
    const file = JSON.parse(JSON.stringify(exportTopology('probe', new Map([[fw.getId(), fw]]), [])));
    const { deviceInstances, warnings } = await importTopology(file);
    const back = [...deviceInstances.values()][0] as FortiGate;
    expect(warnings).toEqual([]);
    expect(await branch(back)).toContain('Branch-rule');
    expect(await type(back, 'sudo BRANCH show router static')).toContain('10.8.0.254');
    expect(await type(back, 'sudo root show vpn ipsec phase1-interface')).toContain('TUNNEL');
    expect(await type(back, 'show')).toBe(await type(fw, 'show'));
  });

  it('an imported VDOM link still carries traffic between its two domains', async () => {
    const pc = new LinuxPC('linux-pc', 'PC');
    const link = buildConnection(pc, 'eth0', fw, 'port3', 'ethernet')!;
    await pc.executeCommand('sudo ip addr add 10.8.0.10/24 dev eth0');
    await pc.executeCommand('sudo ip route add default via 10.8.0.1');
    await type(fw, 'config global', 'config system vdom-link', 'edit VL', 'next', 'end', 'config system interface',
      'edit VL0', 'set vdom root', 'set ip 10.255.0.1 255.255.255.252', 'set allowaccess ping', 'next',
      'edit VL1', 'set vdom BRANCH', 'set ip 10.255.0.2 255.255.255.252', 'next', 'end', 'end',
      'config vdom', 'edit BRANCH', ...policy(2, 'Branch-to-root', 'port3', 'VL1'), 'end',
      'config vdom', 'edit root', 'config router static', 'edit 1', 'set dst 10.8.0.0 255.255.255.0', 'set gateway 10.255.0.2', 'set device VL0', 'next', 'end', 'end');
    const pinged = async (host: Equipment): Promise<string> => {
      const answer = host.executeCommand('ping -c 1 10.255.0.1');
      for (let turn = 0; turn < 20; turn++) { clock.advance(200); await new Promise((resolve) => setImmediate(resolve)); }
      return answer;
    };
    expect(await pinged(pc)).toContain('1 received');
    const file = JSON.parse(JSON.stringify(exportTopology('probe', new Map<string, Equipment>([[fw.getId(), fw], [pc.getId(), pc]]), [link])));
    const { deviceInstances, warnings } = await importTopology(file);
    expect(warnings).toEqual([]);
    expect(await pinged([...deviceInstances.values()].find((device) => device.getName() === 'PC')!)).toContain('1 received');
  });

  it('a revision restores every domain', async () => {
    await type(fw, 'execute backup config flash avant');
    await type(fw, 'config vdom', 'edit BRANCH', 'config firewall policy', 'delete 1', 'end', 'end');
    expect(await branch(fw)).not.toContain('Branch-rule');
    await type(fw, 'execute restore config flash 1');
    expect(await branch(fw)).toContain('Branch-rule');
    expect(await type(fw, 'sudo root show vpn ipsec phase1-interface')).toMatch(/edit "TUNNEL"[\s\S]*set psksecret ENC/);
  });

  it('an HA peer receives every domain', async () => {
    const peer = new FortiGate('firewall-fortinet', 'PEER');
    new Cable('heartbeat').connect(fw.getPort('port5')!, peer.getPort('port5')!);
    const cluster = (priority: number): string[] => ['config system ha', 'set group-name G', 'set mode a-p', 'set password Secret-2026',
      'set hbdev port5 50', `set priority ${priority}`, 'end'];
    await type(fw, 'config global', ...cluster(200), 'end');
    await type(peer, ...cluster(100));
    for (let turn = 0; turn < 6; turn++) {
      clock.advance(1000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(await branch(peer)).toContain('Branch-rule');
  });
});
