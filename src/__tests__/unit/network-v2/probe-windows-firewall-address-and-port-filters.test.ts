/**
 * Probe — the filters of a Windows firewall rule: reading and narrowing the addresses and ports of a rule without rewriting it.
 *
 * Measured before the change: Get-/Set-NetFirewallAddressFilter and Get-/Set-NetFirewallPortFilter were unknown commands and
 * `Get-NetFirewallRule -DisplayGroup` was refused.
 *
 * Authority: Microsoft Learn, NetSecurity module, pages of the four cmdlets and of Get-NetFirewallRule. Those pages carry no
 * sample output: the address is shown as it was typed, and the mask notation of a real machine is not attested here.
 *
 * Discrimination: 5 of the 6 cases fail before the change; the witness (New-NetFirewallRule alone) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const RULE = 'WebTest';

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const near = new WindowsPC('windows-pc', 'PC1');
  const far = new WindowsPC('windows-pc', 'PC2');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  [server, near, far].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPort(`FastEthernet0/${index + 1}`)!);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.95.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const srv = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  await srv('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv(`New-NetFirewallRule -Name ${RULE} -DisplayName "Web test" -Direction Inbound -Protocol TCP -LocalPort 3389 -RemoteAddress 192.168.95.11 -Action Block`);
  const reaches = (pc: WindowsPC): boolean => pc.getTcpStack().connect('192.168.95.10', 3389)?.state === 'established';
  return { srv, near, far, reaches };
}

describe('Get- and Set-NetFirewallAddressFilter / PortFilter', () => {
  beforeEach(() => restoreProductionDefaults());

  it('reads the addresses and ports of the rule received from the pipeline', async () => {
    const { srv } = await buildLab();
    expect(await srv(`(Get-NetFirewallRule -Name ${RULE} | Get-NetFirewallAddressFilter).RemoteAddress`)).toBe('192.168.95.11');
    expect(await srv(`(Get-NetFirewallRule -Name ${RULE} | Get-NetFirewallPortFilter).LocalPort`)).toBe('3389');
  });

  it('moves the block from one client to the other', async () => {
    const { srv, near, far, reaches } = await buildLab();
    expect([reaches(near), reaches(far)]).toEqual([false, true]);
    await srv(`Get-NetFirewallRule -Name ${RULE} | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -RemoteAddress 192.168.95.12`);
    expect([reaches(near), reaches(far)]).toEqual([true, false]);
  });

  it('moves the block to another port', async () => {
    const { srv, near, reaches } = await buildLab();
    await srv(`Get-NetFirewallRule -Name ${RULE} | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -LocalPort 8080`);
    expect(reaches(near)).toBe(true);
  });

  it('goes back from a filter to its rule', async () => {
    const { srv } = await buildLab();
    expect(await srv(`(Get-NetFirewallRule -Name ${RULE} | Get-NetFirewallPortFilter | Get-NetFirewallRule).Name`)).toBe(RULE);
  });

  it('finds the rules of a display group', async () => {
    const { srv } = await buildLab();
    expect(await srv('(Get-NetFirewallRule -DisplayGroup "Remote Desktop").Name')).toContain('RemoteDesktop-UserMode-In-TCP');
  });

  it('witness: the rule itself blocks only the address it names', async () => {
    const { near, far, reaches } = await buildLab();
    expect([reaches(near), reaches(far)]).toEqual([false, true]);
  });
});
