/*
 * Reference: Cisco IOS XE 17.15 Catalyst 9600 command reference (official_docs/cisco/ios-xe-catalyst-9600), `show monitor`: a session prints "Type : Local Session", "Remote Source Session"
 * (with "Dest RSPAN VLAN : N" in place of the destination ports) or "Remote Destination Session" (with "Source RSPAN VLAN : N"), the source ports under RX Only / TX Only / Both, and every
 * interface in its abbreviated form (Gi4/0/1, here Fa0/2). `remote-span` in VLAN configuration marks a VLAN as an RSPAN VLAN and `monitor session N destination remote vlan V` /
 * `source remote vlan V` bind a session to it. The mirrored frames are NOT yet tagged and flooded through the RSPAN VLAN: like a topology import that must not lose configuration the real
 * box keeps, the configuration is stored, shown and written back, and TODO.md records that the data plane is missing.
 * Before this change `remote-span` and `destination remote vlan` were "Invalid input" and show monitor printed FastEthernet0/2 in full.
 *
 * Measured against the commit before (git stash push -- src/network): 7 cases, 5 fall, 2 pass either way: the WITNESS (a local session) and the negation case, which asserts a Local Session
 * and no remote-span and so holds when nothing was ever configured; its positive twin, the binding case of the same lab, falls. cisco-span.test.ts pinned the long form
 * "FastEthernet0/1" that the command reference never prints; it now reads the documented "Fa0/1".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(sw: CiscoSwitch, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await sw.executeCommand(line);
  return last;
}

async function lab() {
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
  sw.powerOn();
  await run(sw, 'enable', 'configure terminal', 'vlan 999', 'remote-span', 'exit');
  return sw;
}

describe('witness', () => {
  it('WITNESS a local session keeps its type and its RX/TX/Both blocks', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
    sw.powerOn();
    await run(sw, 'enable', 'configure terminal', 'monitor session 1 source interface FastEthernet0/2 both', 'monitor session 1 destination interface FastEthernet0/10', 'end');
    const text = await run(sw, 'show monitor session 1');
    expect(text).toMatch(/^Session 1\n---------\nType\s+: Local Session\nSource Ports\s+:\n\s+RX Only\s+: None\n\s+TX Only\s+: None\n\s+Both\s+: /);
  });
});

describe('documented layout', () => {
  it('interfaces are abbreviated as the command reference prints them', async () => {
    const sw = await lab();
    await run(sw, 'monitor session 1 source interface FastEthernet0/2 both', 'monitor session 1 destination interface FastEthernet0/10', 'end');
    const text = await run(sw, 'show monitor session 1');
    expect(text).toMatch(/Both\s+: Fa0\/2\n/);
    expect(text).toMatch(/Destination Ports\s+: Fa0\/10\n/);
  });

  it('a session that sends into an RSPAN VLAN is a Remote Source Session with "Dest RSPAN VLAN"', async () => {
    const sw = await lab();
    await run(sw, 'monitor session 2 source interface FastEthernet0/2 rx', 'monitor session 2 destination remote vlan 999', 'end');
    const text = await run(sw, 'show monitor session 2');
    expect(text).toMatch(/Type\s+: Remote Source Session\n/);
    expect(text).toMatch(/RX Only\s+: Fa0\/2\n/);
    expect(text).toMatch(/\nDest RSPAN VLAN\s+: 999$/);
    expect(text).not.toContain('Destination Ports');
  });

  it('a session that receives from an RSPAN VLAN is a Remote Destination Session with "Source RSPAN VLAN"', async () => {
    const sw = await lab();
    await run(sw, 'monitor session 3 source remote vlan 999', 'monitor session 3 destination interface FastEthernet0/10', 'end');
    const text = await run(sw, 'show monitor session 3');
    expect(text).toMatch(/Type\s+: Remote Destination Session\nSource RSPAN VLAN\s+: 999\n/);
    expect(text).toMatch(/Destination Ports\s+: Fa0\/10\n/);
  });
});

describe('configuration', () => {
  it('the running configuration writes the RSPAN VLAN and both session bindings back', async () => {
    const sw = await lab();
    await run(sw, 'monitor session 2 source interface FastEthernet0/2 rx', 'monitor session 2 destination remote vlan 999', 'monitor session 3 source remote vlan 999', 'monitor session 3 destination interface FastEthernet0/10', 'end');
    const text = await run(sw, 'show running-config');
    expect(text).toMatch(/vlan 999\n name [^\n]+\n remote-span\n/);
    expect(text).toContain('monitor session 2 destination remote vlan 999');
    expect(text).toContain('monitor session 3 source remote vlan 999');
  });

  it('the negated forms remove the binding and the VLAN flag', async () => {
    const sw = await lab();
    await run(sw, 'monitor session 2 source interface FastEthernet0/2 rx', 'monitor session 2 destination remote vlan 999', 'no monitor session 2 destination remote vlan 999', 'vlan 999', 'no remote-span', 'end');
    expect(await run(sw, 'show monitor session 2')).toMatch(/Type\s+: Local Session\n/);
    expect(await run(sw, 'show running-config')).not.toContain('remote-span');
  });

  it('a VLAN id above 4094 is refused while 999 is accepted, and remote-span is not a global command', async () => {
    const sw = await lab();
    expect(await run(sw, 'monitor session 2 destination remote vlan 999')).toBe('');
    expect(await run(sw, 'monitor session 2 destination remote vlan 5000')).toMatch(/Invalid input|range/i);
    expect(await run(sw, 'remote-span')).toMatch(/Invalid input/);
  });
});
