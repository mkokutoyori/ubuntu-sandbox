/**
 * Probe: a promoted domain controller listens on 464, 593 and 9389, and owns the predefined firewall rules of its role.
 *
 * Reference (rule 8): Microsoft Learn, "Service overview and network port requirements for Windows" (troubleshoot/windows-server/networking/
 * service-overview-and-network-port-requirements): Kerberos password change 464, RPC over HTTPS endpoint mapper 593, AD DS Web Services 9389.
 * New-NetFirewallRule -LocalPort (NetSecurity module) names the keywords RPC and RPCEPMap. Microsoft's pages name the rule groups without listing
 * their rules, so names, display names, descriptions and ports come from the predefined rules of Windows Server as recorded in
 * github.com/MichaelGrafnetter/active-directory-firewall (ADDS/README.md, commit 7f0ddcf5), cross-checked with a listing of the display names of
 * Windows Server 2008. The rules `(TCP-Out)` and `(UDP-Out)` of that listing are left out: their internal names are not recorded there.
 *
 * Measured before the change: the controller opened 53, 88, 135, 389, 445, 636, 3268, 3269 and none of the three ports; Get-NetFirewallRule
 * -DisplayGroup 'Active Directory Domain Services' returned nothing, so blocking the profile by default cut the domain from its members, and the
 * keyword RPCEPMap was refused.
 *
 * Discrimination: against the base, 6 of 7 cases fall. The WITNESS passes either way: a server that is not a controller has none of it.
 *
 * Added later: a rule whose description holds brackets, `[TCP 389]`, was not found when it came through the pipeline (its description was read as a
 * wildcard pattern only), so 14 of the controller's rules stayed enabled. That case falls against the previous cimQuery.ts, alone of the file.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';

type Shell = (line: string) => Promise<string>;

let onDc: Shell;
let onPc: Shell;

const shellOf = (device: WindowsPC): Shell => {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
};

const promote = (): Promise<string> => onDc(
  'Install-ADDSForest -DomainName a.local -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force) -Force | Out-Null');

const LISTENING = '(Get-NetTCPConnection -State Listen).LocalPort | Sort-Object -Unique';
const GROUPS = "'Active Directory Domain Services','Active Directory Web Services','Kerberos Key Distribution Center'";

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear();
  resetForestRegistry();
  const dc = new WindowsServer('DC1');
  const pc = new WindowsPC('windows-pc', 'PC1');
  const hub = new GenericSwitch('switch-generic', 'SW1');
  [dc, pc].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], hub.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.95.${10 + index}`), new SubnetMask('255.255.255.0'));
    device.setCurrentUser('Administrator');
  });
  [onDc, onPc] = [dc, pc].map(shellOf);
  await onDc('Install-WindowsFeature AD-Domain-Services');
});

const reach = (port: number): Promise<string> =>
  onPc(`(Test-NetConnection 192.168.95.10 -Port ${port} -WarningAction SilentlyContinue).TcpTestSucceeded`);

describe('the ports of a domain controller', () => {
  it('WITNESS: a server that is not a controller opens none of them and has none of the rules', async () => {
    const ports = (await onDc(LISTENING)).split('\n').map((port) => port.trim());
    for (const port of ['88', '389', '464', '593', '9389']) expect(ports).not.toContain(port);
    expect(await onDc("(Get-NetFirewallRule | Where-Object Name -like 'ADDS-*' | Measure-Object).Count")).toBe('0');
  });

  it('listens on 464, 593 and 9389 once promoted, each under its own process', async () => {
    await promote();
    expect((await onDc(LISTENING)).split('\n').map((port) => port.trim())).toEqual(expect.arrayContaining(['464', '593', '9389']));
    const owner = (port: number): Promise<string> =>
      onDc(`(Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort ${port})[0].OwningProcess).ProcessName`);
    expect(await owner(464)).toBe('lsass');
    expect(await owner(593)).toBe('svchost');
    expect(await owner(9389)).toBe('Microsoft.ActiveDirectory.WebServices');
  });

  it('answers a connection from another machine on each of them', async () => {
    await promote();
    for (const port of [464, 593, 9389]) expect((await reach(port)).trim()).toBe('True');
  });

  it('closes 9389 with the ADWS service', async () => {
    await promote();
    expect((await reach(9389)).trim()).toBe('True');
    await onDc('Stop-Service ADWS');
    expect((await reach(9389)).trim()).toBe('False');
  });
});

describe('the predefined firewall rules of a domain controller', () => {
  it('come enabled with the promotion, in three groups', async () => {
    await promote();
    const rules = await onDc(`Get-NetFirewallRule -DisplayGroup ${GROUPS} | Sort-Object Name | ForEach-Object { "$($_.Name) $($_.Enabled) $($_.DisplayGroup)" }`);
    expect(rules).toContain('ADDS-LDAP-TCP-In True Active Directory Domain Services');
    expect(rules).toContain('ADDS-Kerberos-Password-TCP-In True Kerberos Key Distribution Center');
    expect(rules).toContain('ADWS-TCP-In True Active Directory Web Services');
    expect(rules.split('\n')).toHaveLength(18);
  });

  it('keep the domain reachable when the profile blocks by default, and stop doing so when disabled', async () => {
    await promote();
    await onDc('Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block');
    for (const port of [88, 135, 389, 445, 464, 593, 636, 3268, 9389]) expect(`${port} ${(await reach(port)).trim()}`).toBe(`${port} True`);
    await onDc(`Disable-NetFirewallRule -DisplayGroup ${GROUPS}`);
    for (const port of [88, 135, 389, 464, 593, 9389]) expect(`${port} ${(await reach(port)).trim()}`).toBe(`${port} False`);
  });

  it('are all disabled when they come through the pipeline, brackets in their description included', async () => {
    await promote();
    expect(await onDc('Get-NetFirewallRule | Where-Object Direction -eq Inbound | Disable-NetFirewallRule')).toBe('');
    expect(await onDc("(Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled } | Measure-Object).Count")).toBe('0');
  });

  it('the endpoint mapper rule carries the RPCEPMap keyword, which opens 135 and 593 and nothing else', async () => {
    await promote();
    expect(await onDc('(Get-NetFirewallRule -Name ADDS-RPCEPMAP-TCP-In | Get-NetFirewallPortFilter).LocalPort')).toBe('RPCEPMap');
    await onDc(`Disable-NetFirewallRule -DisplayGroup ${GROUPS}`);
    await onDc('Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block');
    await onDc('New-NetFirewallRule -DisplayName mappeur -Direction Inbound -Protocol TCP -LocalPort rpcepmap -Action Allow | Out-Null');
    expect((await reach(135)).trim()).toBe('True');
    expect((await reach(593)).trim()).toBe('True');
    expect((await reach(389)).trim()).toBe('False');
  });
});
