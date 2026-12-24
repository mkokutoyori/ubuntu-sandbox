/*
 * Measured on the lab of the Windows Server book (chapters 20 and 21) before the change: the server shipped a handful of services with
 * invented images and accounts, a service whose program did not exist started anyway, an unquoted path with spaces was never misread, a
 * reboot kept the program that ran before it, a running program could be overwritten, Group-Object kept the input order and the case,
 * Export-Csv wrote a #TYPE line and lost the inner quotes, `cmd /c "a "b""` failed a task running `pwsh -Command` did nothing
 * and the scheduled tasks and the program of a service were lost by the export of the lab.
 *
 * Sources: Microsoft Learn "Guidance on disabling system services on Windows Server" (names, start types, descriptions), a public registry
 * capture of a real Windows (ImagePath), CreateProcess on Microsoft Learn (order of the candidates of an unquoted path), PowerShell v7.6.0
 * Service.cs, Group-Object.cs, CsvCommands.cs, WriteConsoleCmdlet.cs, MshObject.cs, `cmd /?` (quotes of /C).
 *
 * 18 cases, 17 fail on the previous commit. WITNESS passes either way: it proves that the service of the lab runs when its program is there.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { installServiceImages } from '../../support/serviceImages';

const TOOLS = 'C:\\Outils Cabinet';
const PROGRAM = `${TOOLS}\\copie nuit\\copie.exe`;
const INTRUDER = `${TOOLS}\\copie.exe`;

let server: WindowsServer;
let shell: PowerShellSubShell;

const run = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
const install = (path: string): Promise<string> => run(`New-Service -Name CopieNuit -BinaryPathName '${path}' -StartupType Automatic | Out-Null; Start-Service CopieNuit`);

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  server = installServiceImages(new WindowsServer('SRV', 0, 0), PROGRAM);
  server.setCurrentUser('Administrator');
  shell = PowerShellSubShell.create(server).subShell;
});

describe('services of a Windows Server', () => {
  it('ships the services of the Microsoft guide with their account and program', async () => {
    expect(await run('Get-Service MapsBroker,lfsvc,bthserv | Format-Table Name,Status,StartType')).toMatch(/MapsBroker\s+Running\s+Automatic[^]*lfsvc\s+Stopped\s+Manual/);
    expect(await run('(Get-Service Spooler).UserName')).toBe('LocalSystem');
    expect(await run('(Get-Service MSDTC).BinaryPathName')).toBe('C:\\Windows\\System32\\msdtc.exe');
  });

  it('sorts a status as an enumeration and aligns it right', async () => {
    const out = await run('Get-Service Spooler,bthserv | Group-Object Status | Format-Table Name,Count');
    expect(out.indexOf('Stopped')).toBeLessThan(out.indexOf('Running'));
    expect(await run('Get-Service Spooler | Format-Table Status,Name')).toMatch(/^Status Name\s*\n ------ ----/);
  });
});

describe('the program of a service', () => {
  it('WITNESS: a service whose program is there starts', async () => {
    expect(await install(`"${PROGRAM}"`)).toBe('');
    expect(await run('(Get-Service CopieNuit).Status')).toBe('Running');
  });

  it('refuses to start without its program and writes event 7000', async () => {
    expect(await install('C:\\absent.exe')).toMatch(/Cannot start service 'CopieNuit' on computer '\.'/);
    expect(await run("(Get-WinEvent -FilterHashtable @{LogName='System';Id=7000} -MaxEvents 1).Message")).toContain('The system cannot find the file specified.');
  });

  it('runs the first program that an unquoted path names', async () => {
    installServiceImages(server, INTRUDER);
    await install(PROGRAM);
    expect(await run('(Get-Process copie).Path')).toBe(INTRUDER);
  });

  it('runs the named program once the path is quoted', async () => {
    installServiceImages(server, INTRUDER);
    await install(PROGRAM);
    await run(`sc.exe config CopieNuit binPath= '"${PROGRAM}"'; Restart-Service CopieNuit`);
    expect(await run('(Get-Process copie).Path')).toBe(PROGRAM);
  });

  it('is chosen again when the machine restarts', async () => {
    await install(PROGRAM);
    installServiceImages(server, INTRUDER);
    expect(await run('(Get-Process copie).Path')).toBe(PROGRAM);
    server.powerOff();
    server.powerOn();
    expect(await run('(Get-Process copie).Path')).toBe(INTRUDER);
  });

  it('cannot be overwritten or deleted while it runs', async () => {
    await install(PROGRAM);
    expect(await run(`Copy-Item C:\\Windows\\System32\\snmptrap.exe "${PROGRAM}"`)).toContain('because it is being used by another process.');
    expect(await run(`Remove-Item "${PROGRAM}"`)).toContain('denied');
    await run('Stop-Service CopieNuit');
    expect(await run(`Remove-Item "${PROGRAM}"; Test-Path "${PROGRAM}"`)).toBe('False');
  });
});

describe('the tools that inventory them', () => {
  it('groups without regard to case, in the order of the values', async () => {
    expect(await run("'b','A','a' | Group-Object | ForEach-Object { \"$($_.Name)=$($_.Count)\" }")).toBe('A=2\nb=1');
  });

  it('keeps the quotes of a value through Export-Csv and Import-Csv', async () => {
    await install(`"${PROGRAM}"`);
    await run('Get-Service CopieNuit | Select-Object Name,BinaryPathName | Export-Csv C:\\s.csv');
    expect(await run('(Import-Csv C:\\s.csv).BinaryPathName')).toBe(`"${PROGRAM}"`);
  });

  it('writes no type line unless it is asked for', async () => {
    expect(await run('Get-Service Spooler | Select-Object Name | ConvertTo-Csv')).toBe('"Name"\n"Spooler"');
    expect(await run('Get-Service Spooler | Select-Object Name | ConvertTo-Csv -IncludeTypeInformation')).toMatch(/^#TYPE /);
  });

  it('strips the outer quotes of cmd /c when the line holds others', async () => {
    expect(await server.executeCommand('cmd /c "sc qc "Spooler""')).toContain('SERVICE_NAME: Spooler');
  });

  it('copies the size of a program', async () => {
    await run('Copy-Item C:\\Windows\\System32\\snmptrap.exe C:\\copy.exe');
    expect(await run('(Get-Item C:\\copy.exe).Length -eq (Get-Item C:\\Windows\\System32\\snmptrap.exe).Length')).toBe('True');
  });

  it('writes a date in a string with the invariant culture', async () => {
    expect(await run('"$([datetime]\'2027-01-13 08:15:29\')"')).toBe('01/13/2027 08:15:29');
  });

  it('writes a date on the screen and in a CSV file with the current culture', async () => {
    await run("$d = [datetime]'2027-01-13 08:15:29'");
    expect(await run('Write-Host $d')).toBe('1/13/2027 8:15:29 AM');
    expect(await run('[pscustomobject]@{A=$d} | ConvertTo-Csv')).toBe('"A"\n"1/13/2027 8:15:29 AM"');
    expect(await run('$d | Out-String')).toContain('Wednesday, January 13, 2027 8:15:29 AM');
  });

  it('runs the -Command of a scheduled task, redirection included', async () => {
    await run('Register-ScheduledTask -TaskName T -Action (New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command (Get-Service Spooler).Name > C:\\t.txt") -User SYSTEM | Out-Null; Start-ScheduledTask T');
    expect(await run('Get-Content C:\\t.txt')).toBe('Spooler');
  });
});

describe('a lab saved and opened again', () => {
  const reopen = async (): Promise<WindowsPC> => {
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const { deviceInstances } = await importTopology(saved);
    return [...deviceInstances.values()][0] as WindowsPC;
  };

  it('keeps its scheduled tasks and runs a daily one within a day, however far the clocks are apart', async () => {
    await run('Register-ScheduledTask -TaskName T -Action (New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command Get-Date > C:\\t.txt") -Trigger (New-ScheduledTaskTrigger -Daily -At 6am) -User SYSTEM | Out-Null');
    server.advanceTime(20 * 86_400_000);
    const reopened = await reopen();
    const task = reopened.scheduledTasks.get('t')!;
    expect(task.runAt!.getHours()).toBe(6);
    expect(task.runAt!.getTime() - reopened.simulatedDate().getTime()).toBeGreaterThan(0);
    expect(task.runAt!.getTime() - reopened.simulatedDate().getTime()).toBeLessThanOrEqual(86_400_000);
  });

  it('keeps the program of a service', async () => {
    installServiceImages(server, INTRUDER);
    await install(PROGRAM);
    const reopened = await reopen();
    const process = reopened.getProcessManager().getAllProcesses().find(({ name }) => name === 'copie.exe');
    expect(process?.imagePath).toBe(INTRUDER);
  });
});
