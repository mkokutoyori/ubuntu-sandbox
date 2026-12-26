/**
 * Windows Server: the object-access, process and share events of the Security log.
 * Layouts and field order come from the manifest of Microsoft-Windows-Security-Auditing
 * and from the Microsoft Learn page of each event (4656, 4660, 4663, 4670, 4688, 5140).
 *
 * Measured by stashing the source: 10 of the 13 cases fall before the change.
 * Passing either way: the two witnesses (no audit rule, default process policy) and the rule
 * without inheritance flags, a non-regression.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];

const run = async (shell: Shell, line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');

const AUDIT_FOLDER = [
  '$acl = Get-Acl C:\\Compta -Audit',
  '$acl.AddAuditRule((New-Object System.Security.AccessControl.FileSystemAuditRule("Everyone","ReadData,WriteData,Delete","@@FLAGS@@","None","Success,Failure")))',
  'Set-Acl C:\\Compta $acl',
].join('\n');

const inherited = AUDIT_FOLDER.replace('@@FLAGS@@', 'ContainerInherit,ObjectInherit');
const folderOnly = AUDIT_FOLDER.replace('@@FLAGS@@', 'None');

const events = (id: number, property: number) =>
  `Get-WinEvent -FilterHashtable @{LogName='Security'; Id=${id}} -ErrorAction SilentlyContinue | ForEach-Object { $_.Properties[1].Value + ' ' + $_.Properties[${property}].Value }`;

let server: WindowsServer;
let shell: Shell;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  server = new WindowsServer('SRV');
  shell = PowerShellSubShell.create(server).subShell;
  await run(shell, 'New-Item C:\\Compta -ItemType Directory');
  await run(shell, "Set-Content C:\\Compta\\clients.csv 'a;b'");
  await run(shell, 'auditpol /set /subcategory:"File System" /success:enable /failure:enable');
});

describe('4663 on files that existed before the audit rule', () => {
  it('witness: without an audit rule nothing is written', async () => {
    await run(shell, 'Get-Content C:\\Compta\\clients.csv');
    expect(await run(shell, events(4663, 6))).toBe('');
  });

  it('an inheritable rule reaches the existing file and is shown as inherited', async () => {
    await run(shell, inherited);
    expect(await run(shell, '(Get-Acl C:\\Compta\\clients.csv -Audit).Audit.IsInherited')).toBe('True');
    await run(shell, 'Get-Content C:\\Compta\\clients.csv');
    expect(await run(shell, events(4663, 6))).toBe('Administrator C:\\Compta\\clients.csv');
  });

  it('a rule without inheritance flags stays on the folder', async () => {
    await run(shell, folderOnly);
    await run(shell, 'Get-Content C:\\Compta\\clients.csv');
    expect(await run(shell, events(4663, 6))).toBe('');
  });

  it('a write carries WriteData and AppendData', async () => {
    await run(shell, inherited);
    await run(shell, "Set-Content C:\\Compta\\clients.csv 'c;d'");
    expect(await run(shell, events(4663, 9))).toBe('Administrator 0x6');
  });

  it('type and del typed in cmd are recorded like the cmdlets', async () => {
    await run(shell, inherited);
    await server.executeCmdCommand('type C:\\Compta\\clients.csv');
    await server.executeCmdCommand('del C:\\Compta\\clients.csv');
    expect((await run(shell, events(4663, 9))).split('\n')).toEqual(['Administrator 0x10000', 'Administrator 0x1']);
  });

  it('a deletion also writes 4660 with the handle of its 4663', async () => {
    await run(shell, inherited);
    await run(shell, 'Remove-Item C:\\Compta\\clients.csv');
    const used = await run(shell, events(4663, 7));
    expect(used).toMatch(/^Administrator 0x[0-9a-f]+$/);
    expect(await run(shell, events(4660, 5))).toBe(used);
  });

  it('a rename uses DELETE and writes no 4660', async () => {
    await run(shell, inherited);
    await run(shell, 'Rename-Item C:\\Compta\\clients.csv anciens.csv');
    expect(await run(shell, events(4663, 9))).toBe('Administrator 0x10000');
    expect(await run(shell, events(4660, 5))).toBe('');
  });

  it('the message has the layout of the manifest', async () => {
    await run(shell, inherited);
    await run(shell, 'Get-Content C:\\Compta\\clients.csv');
    const message = await run(shell, "(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4663}).Message");
    expect(message).toContain('Object:\n\tObject Server:\t\tSecurity\n\tObject Type:\t\tFile\n\tObject Name:\t\tC:\\Compta\\clients.csv\n');
    expect(message).toContain('Access Request Information:\n\tAccesses:\t\tReadData (or ListDirectory)\n\t\t\t\t\n\tAccess Mask:\t\t0x1');
  });
});

describe('refused access, permissions, processes, services', () => {
  it('a refused read is a 4656 failure of the account that tried', async () => {
    await run(shell, 'net user julien Motdepasse-1234 /add');
    await run(shell, 'icacls C:\\Compta /inheritance:d');
    await run(shell, 'icacls C:\\Compta /remove Users');
    await run(shell, 'icacls C:\\Compta /remove "Authenticated Users"');
    await run(shell, inherited);
    const answer = await server.runExecAs('julien', 'type C:\\Compta\\clients.csv');
    expect(answer.output).toContain('Access is denied.');
    expect(await run(shell, events(4656, 6))).toBe('julien C:\\Compta\\clients.csv');
    expect(await run(shell, events(4663, 6))).toBe('');
  });

  it('Set-Acl writes one 4670 with both descriptors, icacls too', async () => {
    await run(shell, inherited);
    await run(shell, 'icacls C:\\Compta /grant "Guests:(OI)(CI)R"');
    const written = (await run(shell, events(4670, 9))).split('\n');
    expect(written).toHaveLength(2);
    expect(written[0]).toContain('(A;OICI;FR;;;BG)');
    expect(written[1]).toContain('S:AI(AU;OICISAFA;0x10003;;;WD)');
  });

  it('a native program typed in PowerShell or cmd is a 4688 with its command line', async () => {
    await run(shell, 'auditpol /set /subcategory:"Process Creation" /success:enable');
    await run(shell, 'New-Item HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit -Force');
    await run(shell, 'Set-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit ProcessCreationIncludeCmdLine_Enabled 1 -Type DWord');
    await run(shell, 'net user essai Motdepasse-1234 /add');
    await run(shell, 'ping -n 1 127.0.0.1');
    await server.executeCmdCommand('ipconfig /all');
    const lines = (await run(shell, events(4688, 8))).split('\n').reverse();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('net.exe');
    expect(lines[0]).toContain('user essai Motdepasse-1234 /add');
    expect(lines[1]).toContain('127.0.0.1');
    expect(lines[2]).toContain('/all');
  });

  it('witness: the creation of a process stays silent with the default policy', async () => {
    await run(shell, 'net user essai Motdepasse-1234 /add');
    expect(await run(shell, events(4688, 5))).toBe('');
  });

  it('4697 and 4673 wait for their subcategory', async () => {
    expect(await run(shell, events(4697, 4))).toBe('');
    expect(await run(shell, events(4673, 5))).toBe('');
    await run(shell, 'auditpol /set /subcategory:"Security System Extension" /success:enable');
    await run(shell, "New-Service -Name Essai -BinaryPathName 'C:\\essai.exe'");
    expect(await run(shell, events(4697, 4))).toBe('Administrator Essai');
  });
});
