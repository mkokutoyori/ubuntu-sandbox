/*
 * Probe: `Set-NetFirewallProfile -Profile Domain -Enabled False` was accepted, did not read -Profile and switched
 * all three profiles off; `-Bogus 1` was swallowed by Get- and Set-NetFirewallProfile. PowerShell binds only declared
 * parameters and answers
 * "A parameter cannot be found that matches parameter name 'X'." (ParameterBindingException). The two cmdlets now declare a closed parameter set, the mechanism the runtime already offers.
 * PowerShell 7.6 ConciseView leads a binding error with the cmdlet (`Set-NetFirewallProfile: A parameter cannot be found ...`); the
 * runtime led it with `ParameterBindingException:` for every cmdlet, and now names the cmdlet that failed to bind.
 *
 * `-Profile` is the documented alias of `-Name` (the examples of Microsoft's Set-NetFirewallProfile page use it): it selects the
 * same profile, and no other.
 *
 * Discriminated with git stash on src: 6 of 7 fall before both changes (3 before the closed parameter set, 3 more before the
 * ConciseView lead, which alone fails the last three); one passes either way and is named: the witness (-Name Domain changes
 * exactly the Domain profile).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function shell() {
  const pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.powerOn();
  const sh = PowerShellSubShell.create(pc).subShell;
  return async (line: string) => (await sh.processLine(line)).output.join('\n').trim();
}

const enabled = (run: (line: string) => Promise<string>) => run('(Get-NetFirewallProfile | ForEach-Object { $_.Enabled }) -join ","');

describe('Get/Set-NetFirewallProfile bind only the parameters they declare', () => {
  it('witness: -Name Domain changes only the Domain profile', async () => {
    const run = shell();
    await run('Set-NetFirewallProfile -Name Domain -Enabled False');
    expect(await enabled(run)).toBe('False,True,True');
  });

  it('-Profile is the alias of -Name, and changes only the profile it names', async () => {
    const run = shell();
    expect(await run('Set-NetFirewallProfile -Profile Domain -Enabled False')).toBe('');
    expect(await enabled(run)).toBe('False,True,True');
  });

  it('an unknown parameter of Set-NetFirewallProfile is refused', async () => {
    const run = shell();
    expect(await run('Set-NetFirewallProfile -Bogus 1')).toContain("A parameter cannot be found that matches parameter name 'Bogus'.");
  });

  it('an unknown parameter of Get-NetFirewallProfile is refused', async () => {
    const run = shell();
    expect(await run('Get-NetFirewallProfile -Name Domain -Bogus 1')).toContain("A parameter cannot be found that matches parameter name 'Bogus'.");
  });

  it('the error is rendered in ConciseView form, led by the cmdlet that refused the parameter', async () => {
    const run = shell();
    expect(await run('Set-NetFirewallProfile -Bogus 1')).toMatch(/^Set-NetFirewallProfile: A parameter cannot be found that matches parameter name 'Bogus'\./);
  });

  it('the lead is the cmdlet, not the name that was typed', async () => {
    const run = shell();
    expect(await run('get-netfirewallprofile -bogus 1')).toMatch(/^Get-NetFirewallProfile: A parameter cannot be found/);
  });

  it('an ambiguous abbreviation is rendered the same way', async () => {
    const run = shell();
    expect(await run('Set-NetFirewallProfile -Log true')).toMatch(/^Set-NetFirewallProfile: Parameter cannot be processed because the parameter name 'Log' is ambiguous/);
  });
});
