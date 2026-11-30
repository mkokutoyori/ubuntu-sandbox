/**
 * Catalyst `show interfaces <if> switchport` on a `switchport mode dot1q-tunnel` port (IOS XE Catalyst 9600 reference, show interfaces switchport).
 *
 * Measured on the base: the view ignored the tunnel mode and printed `static access` for both administrative and operational modes;
 * 1 of 2 cases falls (the tunnel one). The access-port witness passes in both states.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

async function view(mode: string): Promise<string> {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  sw.powerOn();
  for (const line of ['enable', 'configure terminal', 'interface FastEthernet0/1', mode, 'end']) await sw.executeCommand(line);
  return sw.executeCommand('show interfaces FastEthernet0/1 switchport');
}

describe('show interfaces switchport', () => {
  it('reports tunnel for a dot1q-tunnel port', async () => {
    const out = await view('switchport mode dot1q-tunnel');
    expect(out).toContain('Administrative Mode: tunnel');
    expect(out).toContain('Operational Mode: tunnel');
  });

  it('witness: an access port still reports static access', async () => {
    expect(await view('switchport mode access')).toContain('Administrative Mode: static access');
  });
});
