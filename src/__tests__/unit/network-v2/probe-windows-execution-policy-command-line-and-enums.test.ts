/*
 * Probe: `powershell -ExecutionPolicy <p>` typed at cmd.exe sets the Process scope for that process only, and the
 * execution policies are the enums PowerShell returns.
 *
 * Authority: PowerShell v7.6.0. CommandLineParameterParser.cs: -ExecutionPolicy is matched by MatchSwitch(key,
 * "executionpolicy", "ex") or (key, "ep", "ep"), -File by (key, "file", "f"), -Command by (key, "command", "c"), any
 * prefix from the shortest form up; an unknown policy is SetCommandLineError(InvalidExecutionPolicyArgument, showHelp:
 * true) and a missing one MissingExecutionPolicyParameter, both followed by ManagedEntranceStrings.UsageHelp after an
 * empty line (ShowErrorHelpBanner). SecuritySupport.cs: ExecutionPolicy (Unrestricted 0 … Undefined 5, Default =
 * Restricted) and ExecutionPolicyScope (Process 0 … MachinePolicy 4) are enums. FormatViewManager.cs
 * DefaultScalarTypes.IsTypeInList: an enum is a scalar, so FormatViewGenerator_Table ComputeDefaultAlignment aligns it
 * right — the Get-ExecutionPolicy -List capture of about_Execution_Policies (official_docs, PowerShell 7.6) shows both
 * columns right-aligned.
 *
 * Measured before the change: cmd's powershell ignored -ExecutionPolicy (the script was refused under Restricted), knew
 * only -ex/-ep/-executionpolicy and -f/-file, said nothing about an invalid policy, Get-ExecutionPolicy returned strings
 * so -List was left-aligned and GetType() answered System.String, an enum held in a record overflowed the stack of the
 * table renderer, and an enum's GetType().FullName was its short name (DayOfWeek). Discrimination (git stash push -u of
 * everything but this probe): 8 of 10 cases fall. Two pass either way: the next call without -ExecutionPolicy is refused
 * (WITNESS that the process policy does not leak into the shared runspace, vacuous on a base that never set it) and
 * `(Get-ExecutionPolicy) -eq 'Restricted'` (WITNESS that the enum still compares with its name like the string did).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-EP', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
  await ps('Set-ExecutionPolicy Restricted');
  await ps("Set-Content C:\\s.ps1 -Value 'Write-Output ran'");
});

const REFUSED = 'cannot be loaded because running scripts is disabled on this system';
const USAGE_FIRST_LINE = 'Usage: pwsh[.exe] [-Login] [[-File] <filePath> [args]]';

describe('powershell -ExecutionPolicy at cmd.exe', () => {
  it('Bypass lets the -File script run under a Restricted machine policy', async () => {
    expect(await pc.executeCommand('powershell -ExecutionPolicy Bypass -File C:\\s.ps1')).toBe('ran');
  });

  it('matches the switches by prefix, as MatchSwitch does', async () => {
    expect(await pc.executeCommand('pwsh -ep bypass -fi C:\\s.ps1')).toBe('ran');
    expect(await pc.executeCommand('pwsh -exec Bypass -comm "& C:\\s.ps1"')).toBe('ran');
  });

  it('does not leave its policy to the next process', async () => {
    await pc.executeCommand('powershell -ExecutionPolicy Bypass -File C:\\s.ps1');
    expect(await pc.executeCommand('powershell -File C:\\s.ps1')).toContain(REFUSED);
  });

  it('refuses an unknown policy with the command-line error and the usage', async () => {
    const lines = (await pc.executeCommand('powershell -ExecutionPolicy Foo -File C:\\s.ps1')).split('\n');
    expect(lines.slice(0, 3)).toEqual(["Invalid ExecutionPolicy value 'Foo'.", '', USAGE_FIRST_LINE]);
    expect(lines.at(-1)).toBe('All parameters are case-insensitive.');
  });

  it('refuses a missing policy name', async () => {
    const lines = (await pc.executeCommand('powershell -ExecutionPolicy')).split('\n');
    expect(lines[0]).toBe('Cannot process the execution policy because of a missing policy name. A policy name must follow -ExecutionPolicy.');
    expect(lines[2]).toBe(USAGE_FIRST_LINE);
  });
});

describe('the execution policies are enums', () => {
  it('Get-ExecutionPolicy -List is the table of the documentation, both columns right-aligned', async () => {
    expect(await ps('Get-ExecutionPolicy -List')).toBe([
      '',
      '        Scope ExecutionPolicy',
      '        ----- ---------------',
      'MachinePolicy       Undefined',
      '   UserPolicy       Undefined',
      '      Process       Undefined',
      '  CurrentUser       Undefined',
      ' LocalMachine      Restricted',
      '',
    ].join('\n'));
  });

  it('Get-ExecutionPolicy answers a Microsoft.PowerShell.ExecutionPolicy', async () => {
    expect((await ps('(Get-ExecutionPolicy).GetType().FullName')).trim()).toBe('Microsoft.PowerShell.ExecutionPolicy');
  });

  it('still compares equal to the name of the policy', async () => {
    expect((await ps("(Get-ExecutionPolicy) -eq 'Restricted'")).trim()).toBe('True');
  });

  it('an enum held in a record renders in its cell', async () => {
    expect(await ps('[pscustomobject]@{Day=[DayOfWeek]::Monday}')).toBe(['', '   Day', '   ---', 'Monday', ''].join('\n'));
  });

  it("an enum's FullName carries its namespace", async () => {
    expect((await ps('[DayOfWeek]::Monday.GetType().FullName')).trim()).toBe('System.DayOfWeek');
  });
});
