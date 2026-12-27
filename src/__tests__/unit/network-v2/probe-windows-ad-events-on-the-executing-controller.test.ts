import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const DSRM = '-SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';
const PWD = '-AccountPassword (ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';
const ON_DC1 = '-Server "192.168.60.10" -AuthType Basic -Credential "Administrator:P@ssw0rd"';

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string): Promise<string> => (await sh.processLine(line)).output.join('\n').trim();

interface Lab { dc1: WindowsServer; dc2: WindowsServer; member: WindowsServer; sh1: Shell; sh2: Shell; shMember: Shell }

async function controller(name: string, domain: string): Promise<{ dc: WindowsServer; sh: Shell }> {
  const dc = new WindowsServer(name);
  dc.powerOn();
  dc.setCurrentUser('Administrator');
  const sh = PowerShellSubShell.create(dc).subShell;
  await run(sh, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(sh, `Install-ADDSForest -DomainName "${domain}" -Force ${DSRM}`);
  return { dc, sh };
}

async function lab(): Promise<Lab> {
  const { dc: dc1, sh: sh1 } = await controller('DC1', 'lab.local');
  const { dc: dc2, sh: sh2 } = await controller('DC2', 'autre.local');
  const member = new WindowsServer('SRV1');
  member.powerOn();
  member.setCurrentUser('Administrator');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  [dc1, dc2, member].forEach((machine, index) => {
    new Cable(`c-${index}`).connect(machine.getPorts()[0], sw.getPorts()[index]);
    machine.getPorts()[0].configureIP(new IPAddress(`192.168.60.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  await run(sh1, `New-ADUser -Name "carol" -SamAccountName "carol" ${PWD}`);
  await run(sh1, 'New-ADGroup -Name "Distants" -GroupScope Global');
  return { dc1, dc2, member, sh1, sh2, shMember: PowerShellSubShell.create(member).subShell };
}

const countOf = (sh: Shell, id: number): Promise<string> =>
  run(sh, `@(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=${id}} -ErrorAction SilentlyContinue).Count`);
const fieldOf = (sh: Shell, id: number, name: string): Promise<string> =>
  run(sh, `(([xml](Get-WinEvent -FilterHashtable @{LogName='Security'; Id=${id}} -MaxEvents 1).ToXml()).Event.EventData.Data | Where-Object Name -eq '${name}').'#text'`);
const joinDomain = (l: Lab): Promise<string> =>
  run(l.shMember, 'Add-Computer -DomainName lab.local -Credential "Administrator:P@ssw0rd" -Server 192.168.60.10');

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
});

describe('a change made on another controller', () => {
  it('witness: a local group creation is written once on the controller', async () => {
    const l = await lab();
    expect(await countOf(l.sh1, 4727)).toBe('1');
    expect(await countOf(l.sh2, 4727)).toBe('0');
  });

  it('New-ADGroup -Server writes 4727 on the target only', async () => {
    const l = await lab();
    expect(await run(l.sh2, `New-ADGroup -Name "Auditeurs" -GroupScope Global ${ON_DC1}`)).toBe('');
    expect(await countOf(l.sh2, 4727)).toBe('0');
    expect(await countOf(l.sh1, 4727)).toBe('2');
    expect(await fieldOf(l.sh1, 4727, 'TargetUserName')).toBe('Auditeurs');
    expect(await fieldOf(l.sh1, 4727, 'SubjectUserName')).toBe('Administrator');
  });

  it('Add-ADGroupMember then Remove-ADGroupMember -Server write 4728 and 4729 on the target only', async () => {
    const l = await lab();
    expect(await run(l.sh2, `Add-ADGroupMember -Identity "Distants" -Members "carol" ${ON_DC1}`)).toBe('');
    expect([await countOf(l.sh1, 4728), await countOf(l.sh2, 4728)]).toEqual(['1', '0']);
    expect(await fieldOf(l.sh1, 4728, 'MemberName')).toContain('carol');
    expect(await run(l.sh2, `Remove-ADGroupMember -Identity "Distants" -Members "carol" -Confirm:$false ${ON_DC1}`)).toBe('');
    expect([await countOf(l.sh1, 4729), await countOf(l.sh2, 4729)]).toEqual(['1', '0']);
  });

  it('Set-ADGroup -Server writes 4737 on the target only', async () => {
    const l = await lab();
    expect(await run(l.sh2, `Set-ADGroup -Identity "Distants" -Description "note" ${ON_DC1}`)).toBe('');
    expect([await countOf(l.sh1, 4737), await countOf(l.sh2, 4737)]).toEqual(['1', '0']);
  });

  it('a refused change writes nothing', async () => {
    const l = await lab();
    await run(l.sh2, `New-ADGroup -Name "Distants" -GroupScope Global ${ON_DC1}`);
    expect([await countOf(l.sh1, 4727), await countOf(l.sh2, 4727)]).toEqual(['1', '0']);
  });
});

describe('computer accounts', () => {
  it('a join writes 4741 on the controller, under the account that joined', async () => {
    const l = await lab();
    expect(await joinDomain(l)).toBe('');
    expect([await countOf(l.sh1, 4741), await countOf(l.shMember, 4741)]).toEqual(['1', '0']);
    expect(await fieldOf(l.sh1, 4741, 'TargetUserName')).toBe('SRV1$');
    expect(await fieldOf(l.sh1, 4741, 'SubjectUserName')).toBe('Administrator');
    expect(await fieldOf(l.sh1, 4741, 'PrimaryGroupId')).toBe('515');
  });

  it('the 4741 message has the headings of the Microsoft page', async () => {
    const l = await lab();
    await joinDomain(l);
    const text = await run(l.sh1, `(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4741}).Message`);
    for (const heading of ['A computer account was created.', 'New Computer Account:', 'DNS Host Name:', 'Service Principal Names:']) expect(text).toContain(heading);
  });

  it('a machine password change writes 4724 and 4742', async () => {
    const l = await lab();
    await joinDomain(l);
    const before = Number(await countOf(l.sh1, 4742));
    expect(await run(l.shMember, 'Reset-ComputerMachinePassword -Server 192.168.60.10 -Credential "Administrator:P@ssw0rd"')).toBe('');
    expect(Number(await countOf(l.sh1, 4742))).toBe(before + 1);
    expect(await fieldOf(l.sh1, 4724, 'TargetUserName')).toBe('SRV1$');
  });

  it('auditpol decides: the subcategory turned off, the join writes nothing', async () => {
    const l = await lab();
    await run(l.sh1, 'auditpol /set /subcategory:"Computer Account Management" /success:disable');
    expect(await joinDomain(l)).toBe('');
    expect(await countOf(l.sh1, 4741)).toBe('0');
  });
});
