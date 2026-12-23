/*
 * Probe: virtual domains that really are separate machines. Measured before the change: nothing crossed a vdom-link, each domain
 * taking the ARP of the other for an address conflict (one ARP cache and one notion of "my address" for the whole chassis);
 * `show` and `get` were refused inside `config vdom` / `edit X`; `sudo <vdom>` did not exist; the TCP answers of a non-management
 * domain left by the routes of root, so no administrator could connect there; and an administrator with `set vdom BRANCH` was
 * put in root, where every domain was visible and editable.
 * Authority: FortiOS 7.6.2 administration guide, "VDOM overview", "General configurations" (per-VDOM administrators access the
 * FortiGate only through an interface of their VDOM), "Inter-VDOM routing", and the `sudo` lines of the troubleshooting pages.
 *
 * Discriminated on e75895920 with this file copied: 9 of 11 fall. The 2 that pass either way: the witness (a station reaches its own
 * gateway) and "without a policy nothing crosses", true before for the wrong reason.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function on(device: Device, command: string): Promise<string> {
  let settled = false;
  const answer = device.executeCommand(command);
  void answer.finally(() => { settled = true; });
  while (!settled) {
    clock.advance(200);
    await new Promise(resolve => setImmediate(resolve));
  }
  return answer;
}

async function station(name: string, address: string, gateway: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  pc.powerOn();
  await type(pc, [`sudo ip addr add ${address}/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${gateway}`]);
  return pc;
}

const policy = (source: string, destination: string, ...extra: readonly string[]): string[] => ['config firewall policy', 'edit 1',
  `set srcintf ${source}`, `set dstintf ${destination}`, 'set srcaddr all', 'set dstaddr all', 'set action accept',
  'set schedule always', 'set service ALL', ...extra, 'next', 'end'];

const PASSWORD = 'Branch-2026!';

async function lab() {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const server = await station('SERVER', '10.1.0.10', '10.1.0.1');
  const branch = await station('BRANCH', '10.2.0.10', '10.2.0.1');
  new Cable('a').connect(fw.getPort('port1')!, server.getPorts()[0]);
  new Cable('b').connect(fw.getPort('port2')!, branch.getPorts()[0]);
  await type(fw, ['config system global', 'set vdom-mode multi-vdom', 'end', 'config vdom', 'edit BRANCH', 'end',
    'config global', 'config system vdom-link', 'edit LINK', 'next', 'end', 'config system interface',
    'edit port1', 'set mode static', 'set ip 10.1.0.1 255.255.255.0', 'set allowaccess ping ssh', 'next',
    'edit port2', 'set vdom BRANCH', 'set mode static', 'set ip 10.2.0.1 255.255.255.0', 'set allowaccess ping ssh', 'next',
    'edit LINK0', 'set vdom root', 'set ip 10.255.0.1 255.255.255.252', 'set allowaccess ping', 'next',
    'edit LINK1', 'set vdom BRANCH', 'set ip 10.255.0.2 255.255.255.252', 'set allowaccess ping', 'next', 'end',
    'config system admin', 'edit branch.admin', 'set accprofile prof_admin', 'set vdom BRANCH', `set password ${PASSWORD}`, 'next', 'end', 'end',
    'config vdom', 'edit root', 'config router static', 'edit 1', 'set dst 10.2.0.0 255.255.255.0', 'set gateway 10.255.0.2', 'set device LINK0', 'next', 'end',
    ...policy('LINK0', 'port1', 'set nat enable'), 'end',
    'config vdom', 'edit BRANCH', 'config router static', 'edit 1', 'set gateway 10.255.0.1', 'set device LINK1', 'next', 'end',
    ...policy('port2', 'LINK1'), 'end']);
  return { fw, server, branch };
}

const asBranchAdmin = (pc: LinuxPC, target: string, command: string): Promise<string> =>
  on(pc, `sshpass -p '${PASSWORD}' ssh -o StrictHostKeyChecking=no branch.admin@${target} "${command}"`);

describe('a link between two virtual domains', () => {
  it('witness: a station reaches the address of its own domain', async () => {
    const { branch } = await lab();
    expect(await on(branch, 'ping -c 2 10.2.0.1')).toContain('2 received');
  });

  it('carries a flow through the policies of both domains', async () => {
    const { fw, branch } = await lab();
    expect(await on(branch, 'ping -c 3 10.1.0.10')).toMatch(/ttl=62/);
    expect(await type(fw, ['sudo BRANCH diagnose sys session list'])).toMatch(/policy_id=1 .* vd=1/);
    expect(await type(fw, ['sudo root diagnose sys session list'])).toMatch(/policy_id=1 .* vd=0/);
  });

  it('without a policy in the second domain nothing crosses', async () => {
    const { fw, branch } = await lab();
    await type(fw, ['config vdom', 'edit root', 'config firewall policy', 'delete 1', 'end', 'end']);
    expect(await on(branch, 'ping -c 2 10.1.0.10')).toContain('0 received');
  });
});

describe('two domains with the same address plan', () => {
  it('each station reaches its own gateway and each domain keeps its own neighbour table', async () => {
    const { fw, server } = await lab();
    const twin = await station('TWIN', '10.1.0.10', '10.1.0.1');
    new Cable('t').connect(fw.getPort('port3')!, twin.getPorts()[0]);
    await type(fw, ['config global', 'config system interface', 'edit port3', 'set vdom BRANCH', 'set mode static',
      'set ip 10.1.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end', 'end']);
    expect(await on(twin, 'ping -c 2 10.1.0.1')).toContain('2 received');
    expect(await on(server, 'ping -c 2 10.1.0.1')).toContain('2 received');
    const neighbours = async (vdom: string) => (await type(fw, [`sudo ${vdom} get system arp`])).split('\n').filter(line => line.startsWith('10.1.0.10 '));
    expect(await neighbours('root')).toEqual([expect.stringMatching(/port1$/)]);
    expect(await neighbours('BRANCH')).toEqual([expect.stringMatching(/port3$/)]);
  });
});

describe('views inside a virtual domain', () => {
  it('show and get answer for the domain being edited', async () => {
    const { fw } = await lab();
    await type(fw, ['config vdom', 'edit BRANCH']);
    expect(await type(fw, ['show router static'])).toContain('set device "LINK1"');
    const routes = await type(fw, ['get router info routing-table all']);
    expect(routes).toContain('10.2.0.0/24 is directly connected, port2');
    expect(routes).not.toContain('port1');
  });

  it('`sudo` runs one command in another scope and comes back', async () => {
    const { fw } = await lab();
    const before = fw.getPrompt();
    expect(await type(fw, ['sudo BRANCH show router static'])).toContain('LINK1');
    expect(await type(fw, ['sudo global show system vdom-link'])).toContain('edit "LINK"');
    expect(fw.getPrompt()).toBe(before);
    expect(await type(fw, ['sudo NOWHERE get system status'])).toContain('parse error');
  });

  it('get system status counts every domain', async () => {
    const { fw } = await lab();
    expect(await type(fw, ['get system status'])).toContain('Virtual domains status: 2 in NAT mode, 0 in TP mode');
  });
});

describe('an administrator assigned to one domain', () => {
  it('lands in that domain and sees its policies only', async () => {
    const { branch } = await lab();
    expect(await asBranchAdmin(branch, '10.2.0.1', 'get system status')).toContain('Current virtual domain: BRANCH');
    const policies = await asBranchAdmin(branch, '10.2.0.1', 'show firewall policy');
    expect(policies).toContain('set srcintf "port2"');
    expect(policies).not.toContain('LINK0');
  });

  it('cannot leave it', async () => {
    const { branch } = await lab();
    expect(await asBranchAdmin(branch, '10.2.0.1', 'config global')).toContain('Command fail');
    expect(await asBranchAdmin(branch, '10.2.0.1', 'execute enter root')).toContain('Invalid vdom name');
    expect(await asBranchAdmin(branch, '10.2.0.1', 'sudo root show firewall policy')).not.toContain('LINK0');
    expect(await asBranchAdmin(branch, '10.2.0.1', 'show system admin')).toContain('Command fail');
  });

  it('sees the interfaces of the domain only', async () => {
    const { branch } = await lab();
    for (const command of ['show system interface', 'get system interface']) {
      const view = await asBranchAdmin(branch, '10.2.0.1', command);
      expect(view).toContain('port2');
      expect(view).not.toMatch(/port1|LINK0/);
    }
  });

  it('is refused on an interface of another domain', async () => {
    const { server } = await lab();
    expect(await asBranchAdmin(server, '10.1.0.1', 'get system status')).toContain('Permission denied');
  });
});
