/**
 * A scheduled task and a service open a session of their own: type 4 (batch)
 * and type 5 (service). Each keeps the password of its account, and the rights
 * SeBatchLogonRight / SeServiceLogonRight and their Deny twins decide. Measured
 * before the fix: schtasks /rp, Register-ScheduledTask -Password, sc password=
 * and -Credential were read by nothing, a wrong password was accepted, a task
 * and a service started under any account, without a logon and whatever the
 * rights said.
 *
 * Authorities: official_docs windows-commands (schtasks create/change, sc
 * config), learn.microsoft.com for events 104 (dd363672), 332 (cc775003), 7041
 * (error-1069-service-cannot-start) and 4624 types 4 and 5; event 101 in Q&A
 * 760244; the refusals of schtasks and Register-ScheduledTask in the cygwin
 * mailing list. The warning schtasks writes when the batch right is missing at
 * creation is not reproduced: its place in the output is not attested.
 *
 * Discrimination (production files checked out before the fix): 11 cases of 14
 * fall. Passing either way: the two witnesses, and the saved machine, whose task
 * and service started before without any password (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { configureWindowsAddressing, staticAddressing } from '@/labs/hostAddressing';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { loadDevicePlatform } from '@/network';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SECRET = 'Velo-du-dimanche-42';
const BAD_LOGON = 'The user name or password is incorrect.';
const SCHEDULER = 'Microsoft-Windows-TaskScheduler/Operational';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  resetForestRegistry();
});

async function lab() {
  const server = new WindowsServer('SRV');
  server.powerOn();
  server.setCurrentUser('Administrator');
  await server.executeCommand(`net user julien ${SECRET} /add`);
  await server.executeCommand('auditpol /set /subcategory:"Logon" /success:enable /failure:enable');
  await server.executeCommand('mkdir C:\\Outils');
  await server.executeCommand('icacls C:\\Outils /grant "Everyone:(OI)(CI)F"');
  const cmd = async (line: string): Promise<string> => (await server.executeCommand(line)).trim();
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  const events = async (log: string, id: number): Promise<string> =>
    ps(`Get-WinEvent -FilterHashtable @{LogName='${log}'; Id=${id}} -ErrorAction SilentlyContinue | ForEach-Object Message`);
  const logons = async (type: number, id = 4624): Promise<number> => (await ps(
    `Get-WinEvent -FilterHashtable @{LogName='Security'; Id=${id}} -ErrorAction SilentlyContinue | ForEach-Object { '@@' + $_.Message }`,
  )).split('@@').filter((message) => new RegExp(`Logon Type:\\s+${type}\\b`).test(message) && /Account Name:\s+julien/.test(message)).length;
  const grant = (right: string, account: string): void => server.userRights.assign(right, [server.getUserManager().getUserSID(account)!]);
  return { server, cmd, ps, events, logons, grant };
}

const task = (extra: string): string => `schtasks /create /tn Export /tr "cmd.exe /c whoami > C:\\Outils\\qui.txt" /sc daily /st 03:00 ${extra}`;

describe('the batch logon of a scheduled task', () => {
  it('witness: a SYSTEM task needs no password and runs', async () => {
    const { cmd, server } = await lab();
    expect(await cmd(task('/ru SYSTEM'))).toContain('SUCCESS');
    await cmd('schtasks /run /tn Export');
    expect(server.getFileSystem().exists('C:\\Outils\\qui.txt')).toBe(true);
  });

  it('schtasks and Register-ScheduledTask refuse a wrong password', async () => {
    const { cmd, ps } = await lab();
    expect(await cmd(task('/ru julien /rp faux'))).toBe(`ERROR: ${BAD_LOGON}`);
    expect(await cmd('schtasks /query /tn Export')).toContain('ERROR');
    expect(await ps("Register-ScheduledTask -TaskName Export -Action (New-ScheduledTaskAction -Execute cmd.exe) -User julien -Password faux"))
      .toBe(`Register-ScheduledTask: ${BAD_LOGON}`);
  });

  it('schtasks asks for the password that /rp does not give', async () => {
    const { server } = await lab();
    const output = await server.executeCommand(task('/ru julien'), SECRET);
    expect(output).toContain('Please enter the run as password for julien:');
    expect(output).toContain('SUCCESS');
  });

  it('without SeBatchLogonRight the task does not run: 0x80070569, events 104 and 101, 4625 of type 4', async () => {
    const { cmd, ps, events, logons, server } = await lab();
    await cmd(task(`/ru julien /rp ${SECRET}`));
    await cmd('schtasks /run /tn Export');
    expect(server.getFileSystem().exists('C:\\Outils\\qui.txt')).toBe(false);
    expect(await ps('(Get-ScheduledTaskInfo Export).LastTaskResult')).toBe('2147943785');
    expect(await events(SCHEDULER, 104)).toBe('Task Scheduler failed to log on "SRV\\julien". The failure occurred in "LogonUserExEx". '
      + 'Ensure the credentials for the task are correctly specified. The error value is: 2147943785.');
    expect(await events(SCHEDULER, 101)).toBe('Task Scheduler failed to start "\\Export" task for user "SRV\\julien". Additional Data: Error Value: 2147943785.');
    expect(await logons(4, 4625)).toBe(1);
  });

  it('with the right it runs as its account, in a session of type 4', async () => {
    const { cmd, logons, grant, server } = await lab();
    grant('SeBatchLogonRight', 'julien');
    await cmd(task(`/ru julien /rp ${SECRET}`));
    await cmd('schtasks /run /tn Export');
    expect(server.getFileSystem().readFile('C:\\Outils\\qui.txt').content?.trim().toLowerCase()).toBe('srv\\julien');
    expect(await logons(4)).toBe(1);
    expect(server.getUserManager().currentUser).toBe('Administrator');
  });

  it('the right to deny wins, and a changed password makes the task fail until /change /rp', async () => {
    const { cmd, ps, grant, server } = await lab();
    grant('SeBatchLogonRight', 'julien');
    await cmd(task(`/ru julien /rp ${SECRET}`));
    grant('SeDenyBatchLogonRight', 'julien');
    await cmd('schtasks /run /tn Export');
    expect(await ps('(Get-ScheduledTaskInfo Export).LastTaskResult')).toBe('2147943785');
    server.userRights.assign('SeDenyBatchLogonRight', []);
    await cmd('net user julien Tandem-du-lundi-43');
    await cmd('schtasks /run /tn Export');
    expect(await ps('(Get-ScheduledTaskInfo Export).LastTaskResult')).toBe('2147943726');
    expect(await cmd('schtasks /change /tn Export /rp Tandem-du-lundi-43')).toContain('SUCCESS');
    await cmd('schtasks /run /tn Export');
    expect(await ps('(Get-ScheduledTaskInfo Export).LastTaskResult')).toBe('0');
  });

  it('S4U keeps no password, /it waits for its user, and the views say which', async () => {
    const { cmd, ps, events, grant, server } = await lab();
    grant('SeBatchLogonRight', 'julien');
    await cmd(task('/ru julien /np'));
    await cmd('schtasks /run /tn Export');
    expect(server.getFileSystem().exists('C:\\Outils\\qui.txt')).toBe(true);
    expect(await cmd('schtasks /query /tn Export /v /fo LIST')).toMatch(/Logon Mode:\s+Interactive\/Background/);
    await ps('Register-ScheduledTask -TaskName Accueil -Action (New-ScheduledTaskAction -Execute cmd.exe) -User julien');
    expect(await cmd('schtasks /query /tn Accueil /v /fo LIST')).toMatch(/Logon Mode:\s+Interactive only/);
    await cmd('schtasks /run /tn Accueil');
    expect(await events(SCHEDULER, 332)).toBe('Task Scheduler did not launch the "\\Accueil" task because user "SRV\\julien" was not logged on when the launching conditions were met. '
      + 'Ensure the user is logged on or change the task definition to allow the task to launch when the user is logged off.');
  });
});

describe('the service logon', () => {
  const create = (extra: string): string => `sc.exe create Relais binPath= C:\\Windows\\System32\\svchost.exe ${extra}`;

  it('witness: a LocalService service starts', async () => {
    const { cmd } = await lab();
    await cmd(create('obj= "NT AUTHORITY\\LocalService"'));
    expect(await cmd('net start Relais')).toBe('The Relais service was started successfully.');
  });

  it('an unknown account is refused with 1057', async () => {
    const { cmd } = await lab();
    expect(await cmd(create('obj= .\\personne password= x')))
      .toBe('[SC] CreateService FAILED 1057:\n\nThe account name is invalid or does not exist, or the password is invalid for the account name specified.');
  });

  it('without SeServiceLogonRight the service stays stopped: 1069, events 7041 and 7000, 4625 of type 5', async () => {
    const { cmd, events, logons } = await lab();
    expect(await cmd(create(`obj= .\\julien password= ${SECRET}`))).toBe('[SC] CreateService SUCCESS');
    expect(await cmd('sc.exe start Relais')).toBe('[SC] StartService FAILED 1069:\n\nThe service did not start due to a logon failure.');
    expect(await cmd('net start Relais')).toContain('System error 1069 has occurred.');
    expect(await events('System', 7041)).toContain('This service account does not have the required user right "Log on as a service."');
    expect(await events('System', 7000)).toContain('The service did not start due to a logon failure.');
    expect(await logons(5, 4625)).toBe(2);
    expect(await cmd('sc.exe query Relais')).toContain('STOPPED');
  });

  it('with the right it starts in a session of type 5, and a wrong password gives 7038', async () => {
    const { cmd, ps, events, logons, grant } = await lab();
    grant('SeServiceLogonRight', 'julien');
    await cmd(create(`obj= .\\julien password= ${SECRET}`));
    expect(await cmd('net start Relais')).toBe('The Relais service was started successfully.');
    expect(await logons(5)).toBe(1);
    await cmd('net stop Relais');
    await cmd('sc.exe config Relais obj= .\\julien password= faux');
    expect(await ps('Start-Service Relais')).toContain('cannot be started due to the following error');
    expect(await events('System', 7038)).toContain(`The Relais service was unable to log on as .\\julien with the currently configured password due to the following error: \n${BAD_LOGON}`);
  });

  it('New-Service -Credential and Set-Service -Credential set the account and its password', async () => {
    const { cmd, ps, grant } = await lab();
    grant('SeServiceLogonRight', 'julien');
    await ps(`$c = [pscredential]::new('.\\julien', (ConvertTo-SecureString '${SECRET}' -AsPlainText -Force))`);
    await ps('New-Service -Name Relais -BinaryPathName C:\\Windows\\System32\\svchost.exe -Credential $c');
    expect(await cmd('sc.exe qc Relais')).toMatch(/SERVICE_START_NAME : \.\\julien/);
    expect(await cmd('net start Relais')).toBe('The Relais service was started successfully.');
    await cmd('net stop Relais');
    await ps("$faux = [pscredential]::new('.\\julien', (ConvertTo-SecureString 'faux' -AsPlainText -Force))");
    await ps('Set-Service Relais -Credential $faux');
    expect(await cmd('net start Relais')).toContain('System error 1069 has occurred.');
  });
});

describe('what a task and a service keep', () => {
  it('a saved machine still knows both passwords once reopened', async () => {
    const { server, cmd, grant } = await lab();
    grant('SeBatchLogonRight', 'julien');
    grant('SeServiceLogonRight', 'julien');
    await cmd(task(`/ru julien /rp ${SECRET}`));
    await cmd(`sc.exe create Relais binPath= C:\\Windows\\System32\\svchost.exe obj= .\\julien password= ${SECRET}`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const reopened = [...(await importTopology(saved)).deviceInstances.values()][0] as WindowsServer;
    reopened.setCurrentUser('Administrator');
    expect(await reopened.executeCommand('net start Relais')).toContain('was started successfully');
    await reopened.executeCommand('schtasks /run /tn Export');
    expect(reopened.getFileSystem().exists('C:\\Outils\\qui.txt')).toBe(true);
  });

  it('a domain account goes to the controller, and its rights are read on the member', async () => {
    await Promise.all(['windows-server', 'switch-cisco'].map((kind) => loadDevicePlatform(kind as never)));
    const bench = new LabWorkbench();
    const sw = bench.place('switch-cisco', 'SW', 200, 200);
    const dc = bench.place('windows-server', 'DC', 100, 100) as unknown as WindowsServer;
    const files = bench.place('windows-server', 'FILES', 100, 300) as unknown as WindowsServer;
    bench.connect(dc as never, 'eth0', sw, 'FastEthernet0/1');
    bench.connect(files as never, 'eth0', sw, 'FastEthernet0/2');
    await configureWindowsAddressing(bench, dc as never, staticAddressing('10.0.0.10', 24, '10.0.0.1', ['10.0.0.10'], 'DC', []));
    await configureWindowsAddressing(bench, files as never, staticAddressing('10.0.0.30', 24, '10.0.0.1', ['10.0.0.10'], 'FILES', []));
    const run = async (server: WindowsServer, line: string): Promise<string> =>
      (await PowerShellSubShell.create(server).subShell.processLine(line)).output.join('\n').trim();
    const secure = `(ConvertTo-SecureString '${SECRET}' -AsPlainText -Force)`;
    dc.setCurrentUser('Administrator');
    files.setCurrentUser('Administrator');
    await run(dc, `Set-LocalUser -Name Administrator -Password ${secure}`);
    await run(dc, 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
    await run(dc, `Install-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -SafeModeAdministratorPassword ${secure} -Force`);
    await run(dc, `New-ADUser svc-export -AccountPassword ${secure} -Enabled $true`);
    await run(files, `Add-Computer -DomainName arpege.lan -Credential ([pscredential]::new('ARPEGE\\Administrator', ${secure})) -Force`);
    await run(files, 'mkdir C:\\Outils; icacls C:\\Outils /grant "Everyone:(OI)(CI)F"');
    const create = (password: string): string => task(`/ru ARPEGE\\svc-export /rp ${password} /f`);
    expect(await files.executeCommand(create('faux'))).toContain(BAD_LOGON);
    expect(await files.executeCommand(create(SECRET))).toContain('SUCCESS');
    await files.executeCommand('schtasks /run /tn Export');
    expect(files.getFileSystem().exists('C:\\Outils\\qui.txt')).toBe(false);
    await files.executeCommand('net localgroup "Backup Operators" ARPEGE\\svc-export /add');
    await files.executeCommand('schtasks /run /tn Export');
    expect(files.getFileSystem().readFile('C:\\Outils\\qui.txt').content?.trim().toLowerCase()).toBe('arpege\\svc-export');
  }, 60_000);
});
