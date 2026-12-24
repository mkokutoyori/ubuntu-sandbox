/*
 * Probe: `execute factoryreset` cleared the configuration tree and rebuilt the chassis (interfaces, admin, certificates, VDOMs) but not the predefined objects a
 * FortiGate ships with, which were seeded only when the unit was built: after the reset `show firewall address` had no "all", `show firewall service custom` no
 * "ALL", and `show system session-helper` was empty, so a policy could not name "all" and the configuration text of a reset unit differed from that of a new one
 * (a saved lab reopened with the helpers back). The reset now seeds the predefined configuration again. It also deleted the four factory certificates of the unit
 * (Fortinet_Factory, self-sign, the two CAs) with every other object and never put them back; they are kept through the reset, the same certificates as before.
 *
 * Discriminated with git stash on src/network: see the commit message for the count; the witness (a new unit has them) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { openFortiConsole, answerPrompt, runCommand } from './fortiConsoleHarness';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function reset(fgt: FortiGate): Promise<void> {
  const session = await openFortiConsole(fgt);
  await runCommand(session, 'execute factoryreset');
  await answerPrompt(session, 'y');
}

describe('a factory reset restores the predefined objects', () => {
  it('WITNESS a new unit has them', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    expect(await fgt.executeCommand('show firewall address')).toContain('edit "all"');
    expect(await fgt.executeCommand('show system session-helper')).toContain('set name pptp');
  });

  it('the address "all" is back', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await reset(fgt);
    expect(await fgt.executeCommand('show firewall address')).toContain('edit "all"');
  });

  it('the service "ALL" is back', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await reset(fgt);
    expect(await fgt.executeCommand('show firewall service custom')).toContain('edit "ALL"');
  });

  it('the session helpers are back', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await reset(fgt);
    expect(await fgt.executeCommand('show system session-helper')).toContain('set name pptp');
  });

  it('the factory certificates are back, and are the same as before the reset', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const before = fgt.getCertificateStore().local('Fortinet_Factory')?.certificatePem;
    expect(before).toBeDefined();
    await reset(fgt);
    expect(fgt.getCertificateStore().local('Fortinet_Factory')?.certificatePem).toBe(before);
    expect(await fgt.executeCommand('show vpn certificate local')).toContain('edit "self-sign"');
  });

  it('a reset unit has the same configuration text as a new one', async () => {
    const fresh = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const worn = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await worn.executeCommand('config firewall address');
    await worn.executeCommand('edit "lan"');
    await worn.executeCommand('set subnet 10.0.0.0 255.0.0.0');
    await worn.executeCommand('next');
    await worn.executeCommand('end');
    await reset(worn);
    const names = (text: string) => text.split('\n').filter((line) => /^\s*(config|edit) /.test(line));
    expect(names(worn.getRunningConfig())).toEqual(names(fresh.getRunningConfig()));
  });
});
