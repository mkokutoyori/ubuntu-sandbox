/**
 * `spanning-tree vlan 1-999 root primary` is one command, and it stays one line.
 *
 * Measured on the lab 04-fin-partie-4 of the Cisco book: the running-config of
 * SW-COEUR and SW-ATELIER wrote it back as 999 lines each, 1998 of the 3412
 * lines replayed at every Import and every Open, and each line built the
 * instance of a tree no port carries, so 999 elections ran at every later
 * change of a port. A Catalyst writes one line per priority with the list of its
 * VLANs, after the global settings: `spanning-tree mode pvst`, `spanning-tree
 * extend system-id`, `spanning-tree vlan 10,30,100 priority 8192` in the `show
 * running-config` of a Catalyst 6500 (cisco.com, products configuration example
 * 09186a00807b0670), read in the excerpt of a web search because the page is out
 * of reach from here. No source was found for a list after `no spanning-tree
 * vlan` or before a timer: those keep one line per VLAN.
 *
 * Discriminated against 67019a8a9: 6 cases of 9 fall there. Pass either way:
 * the port that carries the VLAN (witness: its tree is still built and
 * announced at once), the banner and the values that differ (non-regression of
 * the replay, which joined nothing).
 */
import { describe, it, expect } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { ciscoConfigReplayLines } from '@/network/devices/shells/cisco/ciscoConfigReplay';

async function typeAll(sw: CiscoSwitch, ...lines: string[]): Promise<void> {
  for (const line of lines) await sw.executeCommand(line);
}

async function configured(...lines: string[]): Promise<CiscoSwitch> {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
  await typeAll(sw, 'enable', 'configure terminal', ...lines, 'end');
  return sw;
}

async function treeLines(sw: CiscoSwitch): Promise<string[]> {
  return (await sw.executeCommand('show running-config')).split('\n')
    .map((line) => line.trim()).filter((line) => /^(no )?spanning-tree vlan/.test(line));
}

const oneLinePerVlan = (first: number, last: number, setting: string): string[] =>
  Array.from({ length: last - first + 1 }, (_, index) => `spanning-tree vlan ${first + index}${setting}`);

describe('the running-config writes one line per priority', () => {
  it('writes a range the way it was typed', async () => {
    expect(await treeLines(await configured('spanning-tree vlan 1-999 root primary')))
      .toEqual(['spanning-tree vlan 1-999 priority 24576']);
  });

  it('groups the VLANs of each priority, and leaves the rest as it was', async () => {
    const sw = await configured(
      'spanning-tree vlan 10,20-22 priority 24576', 'spanning-tree vlan 23,30 priority 28672',
      'spanning-tree vlan 10,11 hello-time 4', 'no spanning-tree vlan 40,41');
    expect(await treeLines(sw)).toEqual([
      'no spanning-tree vlan 40',
      'no spanning-tree vlan 41',
      'spanning-tree vlan 10,20-22 priority 24576',
      'spanning-tree vlan 23,30 priority 28672',
      'spanning-tree vlan 10 hello-time 4',
      'spanning-tree vlan 11 hello-time 4',
    ]);
  });

  it('reads its own lines back', async () => {
    const written = await treeLines(await configured(
      'spanning-tree vlan 1-60 priority 4096', 'spanning-tree vlan 61 max-age 30', 'no spanning-tree vlan 70'));
    expect(written).toHaveLength(3);
    expect(await treeLines(await configured(...written))).toEqual(written);
  });
});

describe('a configuration saved with one line per VLAN', () => {
  it('is replayed as the command that wrote it', () => {
    const saved = ['spanning-tree mode rapid-pvst', ...oneLinePerVlan(1, 999, ' priority 24576'), '!'].join('\n');
    expect(ciscoConfigReplayLines(saved)).toEqual([
      'configure terminal', 'spanning-tree mode rapid-pvst', 'spanning-tree vlan 1-999 priority 24576',
      'end', 'configure terminal', 'end']);
  });

  it('joins neither two values, nor two settings, nor what another line separates', () => {
    const saved = ['spanning-tree vlan 5 priority 4096', 'spanning-tree vlan 6 priority 8192',
      'spanning-tree vlan 6 hello-time 3', 'no spanning-tree vlan 7', 'spanning-tree backbonefast', 'no spanning-tree vlan 8'];
    expect(ciscoConfigReplayLines(saved.join('\n'))).toEqual(['configure terminal', ...saved, 'end']);
  });

  it('leaves the text of a banner alone', () => {
    const saved = ['banner motd ^C', 'spanning-tree vlan 2 priority 4096', 'spanning-tree vlan 1 priority 4096', '^C'];
    expect(ciscoConfigReplayLines(saved.join('\n'))).toEqual(['configure terminal', ...saved, 'end']);
  });
});

describe('a tree is built for the VLAN a port carries', () => {
  async function trunked(): Promise<CiscoSwitch> {
    const [left, right] = ['LEFT', 'RIGHT'].map((name) => new CiscoSwitch('switch-cisco', name, 8));
    for (const sw of [left, right]) {
      await typeAll(sw, 'enable', 'configure terminal', 'interface FastEthernet0/1', 'switchport mode trunk', 'exit');
    }
    new Cable('trunk').connect(left.getPort('FastEthernet0/1')!, right.getPort('FastEthernet0/1')!);
    return left;
  }

  it('builds none for the VLANs nobody carries, and keeps their priority for later', async () => {
    const sw = await trunked();
    await typeAll(sw, 'spanning-tree vlan 1-999 priority 24576');
    expect(sw.getStpAgent().getActiveStpVlans()).toEqual([1]);
    expect(sw.getStpAgent().getVlanPriority(500)).toBe(24576);
  });

  it('elects once per tree when a whole range is typed', async () => {
    const sw = await trunked();
    await typeAll(sw, 'vlan 10', 'vlan 20', 'exit');
    const announced: number[] = [];
    sw.getBus().subscribe('stp.bpdu.sent', (event) => {
      if (event.payload.deviceId === sw.getId()) announced.push(event.payload.vlan);
    });
    await typeAll(sw, 'spanning-tree vlan 2-999 priority 24576');
    expect(announced).toEqual([10, 20]);
    expect(sw.getStpAgent().getActiveStpVlans()).toEqual([1, 10, 20]);
  });

  it('witness: the tree of a VLAN created since the last election is announced at once', async () => {
    const sw = await trunked();
    await typeAll(sw, 'vlan 30', 'exit', 'spanning-tree vlan 30 priority 4096');
    expect(sw.getStpAgent().getActiveStpVlans()).toEqual([1, 30]);
    expect(sw.getStpAgent().getRootBridgeForInstance(30).priority).toBe(4096 + 30);
  });
});
