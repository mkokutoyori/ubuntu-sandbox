/*
 * Probe: a scheduled task runs its action whatever the form of the command line, and its result is the exit code of the program.
 *
 * Authority: PowerShell v7.6.0, ConsoleHost.cs (exit code of `exit n`, 1 when $? is false at the end or on an exception, 64 for a
 * bad command line) and CommandLineParameterParser.cs (-Command joins the rest, -EncodedCommand is base64 of UTF-16LE). The code of
 * event 201 is the HRESULT of the exit code: 1 is written 2147942401 (0x80070001), as in the logs quoted on Microsoft Learn Q&A
 * 1143663 and 212464.
 *
 * Measured before: `pwsh -Command`, `-EncodedCommand` and `cmd.exe /c` ran nothing and stayed Running for ever, every event 201 said
 * "with return code 0", LastTaskResult was 0 after any run and `schtasks` printed 0x0.
 *
 * Of the 11 cases, 8 fall on the parent tree. Passing either way: `-Command` (it already ran there), the call without a name and the task
 * that never ran (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

beforeEach(async () => {
  pc = new WindowsPC('windows-pc', 'WIN-TASK', 0, 0);
  pc.powerOn();
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n').trim();
  await ps('New-Item -ItemType Directory C:\\Scripts -Force | Out-Null');
});

async function runTask(program: string, argument: string): Promise<void> {
  await ps(`Register-ScheduledTask -TaskName T -Action (New-ScheduledTaskAction -Execute '${program}' -Argument '${argument.replace(/'/g, "''")}') -User SYSTEM | Out-Null`);
  await ps('Start-ScheduledTask -TaskName T');
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

const result = (): Promise<string> => ps('(Get-ScheduledTaskInfo -TaskName T).LastTaskResult');
const completed = (): Promise<string> => ps(
  "(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TaskScheduler/Operational'; Id=201} -MaxEvents 1).Message");

describe('the action of a scheduled task', () => {
  it('runs -Command', async () => {
    await runTask('pwsh.exe', '-NoProfile -Command "Set-Content C:\\Scripts\\c.txt fait"');
    expect(await ps('Get-Content C:\\Scripts\\c.txt')).toBe('fait');
    expect(await result()).toBe('0');
    expect(await completed()).toMatch(/with return code 0\.$/);
  });

  it('runs -EncodedCommand', async () => {
    const encoded = Buffer.from('Set-Content C:\\Scripts\\e.txt code', 'utf16le').toString('base64');
    await runTask('pwsh.exe', `-EncodedCommand ${encoded}`);
    expect(await ps('Get-Content C:\\Scripts\\e.txt')).toBe('code');
  });

  it('runs cmd.exe /c', async () => {
    const consoles = await ps('(Get-Process cmd -ErrorAction SilentlyContinue | Measure-Object).Count');
    await runTask('cmd.exe', '/c echo bonjour> C:\\Scripts\\b.txt');
    expect(await ps('Get-Content C:\\Scripts\\b.txt')).toBe('bonjour');
    expect(await ps('(Get-Process cmd -ErrorAction SilentlyContinue | Measure-Object).Count')).toBe(consoles);
  });

  it('runs a native program inside a script', async () => {
    await ps("Set-Content C:\\Scripts\\n.ps1 'ping -n 1 127.0.0.1 | Out-File C:\\Scripts\\p.txt'");
    await runTask('pwsh.exe', '-ExecutionPolicy Bypass -File C:\\Scripts\\n.ps1');
    expect(await ps('Get-Content C:\\Scripts\\p.txt')).toContain('Reply from 127.0.0.1');
  });

  it.each([
    ['exit 3', 'exit 3', '3', '2147942403'],
    ['an exception', 'throw "non"', '1', '2147942401'],
    ['a script that ends well', '"ok" | Out-Null', '0', '0'],
  ])('returns the code of a script: %s', async (_label, script, code, logged) => {
    await ps(`Set-Content C:\\Scripts\\s.ps1 '${script}'`);
    await runTask('pwsh.exe', '-ExecutionPolicy Bypass -File C:\\Scripts\\s.ps1');
    expect(await result()).toBe(code);
    expect(await completed()).toContain(`with return code ${logged}.`);
    expect(await ps('schtasks /query /tn T /fo LIST /v')).toMatch(new RegExp(`^Last Result: +${code}$`, 'm'));
  });

  it('returns 1 when the last command failed and 64 for a bad command line', async () => {
    await runTask('pwsh.exe', '-Command Get-Item C:\\Absent');
    expect(await result()).toBe('1');
    await runTask('pwsh.exe', '-ExecutionPolicy Zorglub -Command 1');
    expect(await result()).toBe('64');
  });

  it('says once that the piped task does not exist', async () => {
    const lines = (await ps('Get-ScheduledTask -TaskName Absent | Get-ScheduledTaskInfo')).split('\n').filter((line) => line !== '');
    expect(lines.join('\n')).not.toContain('Get-ScheduledTaskInfo');
    expect(lines.join('\n')).toContain('Absent');
  });

  it('asks for a name when nothing is given', async () => {
    expect(await ps('Get-ScheduledTaskInfo')).toContain('TaskName');
  });

  it('a task that never ran answers 267011', async () => {
    await ps("Register-ScheduledTask -TaskName T -Action (New-ScheduledTaskAction -Execute 'pwsh.exe') | Out-Null");
    expect(await result()).toBe('267011');
  });
});
