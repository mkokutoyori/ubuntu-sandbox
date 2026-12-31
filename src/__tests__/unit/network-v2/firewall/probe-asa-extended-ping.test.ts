/*
 * Probe: what a bare `ping` asks after a yes to `Extended commands [n]:` and to `Sweep range of sizes [n]:`, and what each answer changes on the wire.
 * Sources: official_docs/cisco/asa names both questions. The ones after `Extended commands` (Verbose, Validate reply data, Data pattern) come from
 * ASA 5505 sessions published on community.cisco.com ("Extended ping in ASA", "Source ping from Inside interface asa"), read through a search
 * engine only because the site refuses this environment. The ones after `Sweep range of sizes` and the lines of a verbose run are those of IOS
 * (mp-cr-book.pdf, published IOS captures): no ASA source shows them.
 * On the previous sources 6 of the 7 cases fall; the one that passes either way is the witness, a plain ping of the same lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { NO_NETEM } from '@/network/hardware/Netem';
import { MACAddress, resetCounters, type ICMPPacket, type IPv4Packet } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import { answeredOn } from '../../../support/interactionPlan';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

const INVALID = 'ERROR: % Invalid input detected at \'^\' marker.';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  const cable = new Cable('out');
  cable.connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  for (const line of ['sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up']) await server.executeCommand(line);
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'end']) await fw.executeCommand(line);
  const sent: IPv4Packet[] = [];
  const transmit = cable.transmit.bind(cable);
  cable.transmit = ((frame: { payload?: unknown }, from: unknown, ...others: unknown[]) => {
    const packet = frame.payload as IPv4Packet | undefined;
    if (from === fw.getPort('GigabitEthernet0/1') && packet?.type === 'ipv4') sent.push(packet);
    return (transmit as (...all: unknown[]) => unknown)(frame, from, ...others);
  }) as typeof cable.transmit;
  const shell = new AsaShell(fw);
  shell.execute('enable');
  const slowDown = (delayMs: number): void => { cable.setEgressNetem(fw.getPort('GigabitEthernet0/1')!, { ...NO_NETEM, delayMs }); };
  const plan = () => shell.interactionPlanFor('ping')!;
  return { fw, sent, slowDown, plan, ask: (...answers: string[]) => answeredOn((typed) => fw.executeCommand(typed), plan(), ...answers) };
}

const BASIC = ['', 'outside', '203.0.113.10', '2', '', ''];

describe('extended ping of the ASA', () => {
  it('witness: without a yes, two echoes of 100 bytes', async () => {
    const { ask, sent } = await lab();
    expect((await ask(...BASIC, '', '')).at(-1)).toMatch(/^Sending 2, 100-byte ICMP Echos to 203\.0\.113\.10, timeout is 2 seconds:\n!!\nSuccess rate is 100 percent \(2\/2\)/);
    expect(sent.map((packet) => packet.totalLength)).toEqual([100, 100]);
  });

  it('asks verbose, validate and pattern after a yes to the extended commands', async () => {
    const { ask, sent } = await lab();
    const said = await ask(...BASIC, 'y', '', 'y', '0x1234', '');
    expect(said.slice(6, -1)).toEqual(['Extended commands [n]: ', 'Verbose? [no]: ', 'Validate reply data? [no]: ', 'Data pattern [0xabcd]: ', 'Sweep range of sizes [n]: ']);
    expect(said.at(-1)).toContain('\n!!\nSuccess rate is 100 percent (2/2)');
    expect((sent[0].payload as ICMPPacket).data?.slice(0, 4)).toEqual([0x12, 0x34, 0x12, 0x34]);
  });

  it('verbose: one line for each request, answered or not', async () => {
    const { ask, slowDown } = await lab();
    expect((await ask(...BASIC, 'y', 'y', '', '', '')).at(-1)).toMatch(/^Sending 2, [^\n]+\nReply to request 0 \(\d+ ms\)\nReply to request 1 \(\d+ ms\)\nSuccess rate is 100 percent \(2\/2\)/);
    slowDown(3000);
    expect((await ask(...BASIC, 'y', 'y', '', '', '')).at(-1)).toMatch(/\nRequest 0 timed out\nRequest 1 timed out\nSuccess rate is 0 percent \(0\/2\)$/);
  });

  it('a sweep sends each size, repeated as asked', async () => {
    const { ask, sent } = await lab();
    const said = await ask(...BASIC, '', 'y', '100', '300', '100');
    expect(said.slice(7, -1)).toEqual(['Sweep range of sizes [n]: ', 'Sweep min size [36]: ', 'Sweep max size [18024]: ', 'Sweep interval [1]: ']);
    expect(said.at(-1)).toMatch(/^Sending 6, \[100\.\.300\]-byte ICMP Echos to 203\.0\.113\.10, timeout is 2 seconds:\n!!!!!!\nSuccess rate is 100 percent \(6\/6\)/);
    expect(sent.map((packet) => packet.totalLength)).toEqual([100, 100, 200, 200, 300, 300]);
  });

  it('a verbose sweep names the size of each request', async () => {
    const { ask } = await lab();
    expect((await ask('', '', '203.0.113.10', '1', '', '', 'y', 'y', '', '', 'y', '1400', '1500', '50')).at(-1)).toMatch(/Reply to request 0 \(\d+ ms\) \(size 1400\)\nReply to request 1 \(\d+ ms\) \(size 1450\)\nReply to request 2 \(\d+ ms\) \(size 1500\)/);
  });

  it('a name is resolved by the machine', async () => {
    const { fw, ask } = await lab();
    for (const line of ['configure terminal', 'names', 'name 203.0.113.10 server', 'end']) await fw.executeCommand(line);
    expect((await ask('', '', 'server', '1', '', '', 'y', 'y', '', '', '')).at(-1)).toContain('ICMP Echos to server, timeout is 2 seconds:\nReply to request 0');
  });

  it('refuses the answers outside the grammar', async () => {
    const { plan } = await lab();
    const checked = (storeAs: string, answer: string, given: [string, string][] = []) => {
      const step = plan().steps.find((each): each is InteractionStep & { kind: 'text' } => each.kind === 'text' && each.storeAs === storeAs)!;
      return step.validate!(answer, new Map(given));
    };
    expect(checked('extended', 'maybe')).toEqual({ valid: false, errorMessage: INVALID });
    expect(checked('pattern', '12345').valid).toBe(false);
    expect(checked('sweepMin', '70000').valid).toBe(false);
    expect(checked('sweepMax', '40', [['sweepMin', '100']]).valid).toBe(false);
    expect(checked('sweepMax', '', [['sweepMin', '20000']]).valid).toBe(false);
    expect(checked('sweepMax', '', [['sweepMin', '100']]).valid).toBe(true);
  });
});
