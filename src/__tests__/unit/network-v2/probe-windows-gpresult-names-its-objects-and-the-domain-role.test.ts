/**
 * Probe — `gpresult /r` says which objects received the policies, from which controller and over which link; the
 * role of a machine in its domain is one fact.
 *
 * Measured before the change: no `CN=` line, no slow link line, no site, the address of the controller instead of its
 * name, `/scope` accepted and ignored; `systeminfo` announced « Member Workstation » on a machine without a domain
 * and « Member Server » on a domain controller, for which Win32_ComputerSystem answered DomainRole 0 and
 * PartOfDomain False.
 *
 * Authority: published captures of `gpresult /r` on Windows 10 and 11 members and of `systeminfo` on standalone
 * servers and controllers; learn.microsoft.com, Win32_ComputerSystem (DomainRole 0 to 5) and the policy « Configure
 * Group Policy slow link detection » (GroupPolicyMinTransferRate, 500 kbps by default).
 *
 * Discrimination: 5 of the 6 cases fail before the change; the last one, the witness, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { gpo, joinIn, lab, POSTES, resetGpoWorld, run, type Lab } from './gpoLab';

describe('gpresult /r and the domain role', () => {
  let l: Lab;

  beforeEach(async () => {
    resetGpoWorld();
    l = await lab();
    await gpo(l.dc, 'PostesGpo', POSTES);
    await joinIn(l, POSTES);
    await l.client.executeCmdCommand('gpupdate /force');
  });

  it('names the computer object, the controller and the link', async () => {
    const report = await l.client.executeCmdCommand('gpresult /r');
    expect(report).toContain(`COMPUTER SETTINGS\n------------------\n    CN=PC01,${POSTES}\n    Last time Group Policy was applied: `);
    expect(report).toContain('    Group Policy was applied from:      DC01.corp.lab\n    Group Policy slow link threshold:   500 kbps\n    Domain Name:                        CORP\n    Domain Type:                        Windows 2008 or later');
    expect(report).toMatch(/^OS Configuration: {12}Member Workstation$/m);
    expect(report).toMatch(/^Site Name: {19}Default-First-Site-Name$/m);
    expect(report).toMatch(/^Connected over a slow link\?: No$/m);
  });

  it('honours /scope and refuses an unknown switch', async () => {
    const computer = await l.client.executeCmdCommand('gpresult /r /scope computer');
    expect(computer).toContain('RSOP data for  on PC01 : Logging Mode');
    expect(computer).not.toContain('USER SETTINGS');
    expect(await l.client.executeCmdCommand('gpresult /r /scope user')).not.toContain('COMPUTER SETTINGS');
    expect(await l.client.executeCmdCommand('gpresult /r /zorglub')).toContain("ERROR: Invalid argument/option - '/zorglub'.");
  });

  it('compares the link with the threshold the policy sets', async () => {
    await run(l.dc, 'Set-GPRegistryValue -Name PostesGpo -Key "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -ValueName GroupPolicyMinTransferRate -Type DWord -Value 20000000');
    await l.client.executeCmdCommand('gpupdate /force');
    const report = await l.client.executeCmdCommand('gpresult /r');
    expect(report).toContain('Group Policy slow link threshold:   20000000 kbps');
    expect(report).toMatch(/^Connected over a slow link\?: Yes$/m);
  });

  it('gives a controller its own object and role', async () => {
    await l.dc.executeCmdCommand('gpupdate /force');
    expect(await l.dc.executeCmdCommand('gpresult /r')).toContain('CN=DC01,OU=Domain Controllers,DC=corp,DC=lab');
    expect(await l.dc.executeCmdCommand('systeminfo')).toMatch(/^OS Configuration: {10}Primary Domain Controller$/m);
    expect(await run(l.dc, '(Get-CimInstance Win32_ComputerSystem).DomainRole')).toContain('5');
    expect(await run(l.dc, '(Get-CimInstance Win32_ComputerSystem).PartOfDomain')).toContain('True');
  });

  it('calls a machine without a domain standalone', async () => {
    expect(await new WindowsPC('windows-pc', 'ALONE').executeCmdCommand('systeminfo')).toContain('Standalone Workstation');
    const server = new WindowsServer('LONELY');
    expect(await server.executeCmdCommand('systeminfo')).toContain('Standalone Server');
    server.setCurrentUser('Administrator');
    expect(await run(server, '(Get-CimInstance Win32_ComputerSystem).DomainRole')).toContain('2');
  });

  it('lists the applied object (witness)', async () => {
    expect(await l.client.executeCmdCommand('gpresult /r')).toContain('        PostesGpo');
  });
});
