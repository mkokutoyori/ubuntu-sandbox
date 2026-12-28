/*
 * Probe: a gallery module exists only once it sits in a folder of $env:PSModulePath, the PowerShell 7 module path,
 * the missing-mandatory message, and the tail of a pipeline.
 *
 * Authority: PowerShell v7.6.0. ModuleIntrinsics.cs GetModulePath / SetModulePath: the user folder
 * (Documents\PowerShell\Modules), the shared folder (Program Files\PowerShell\Modules) and $PSHOME\Modules come before
 * the inherited Windows PowerShell entries; command discovery (CommandDiscovery.cs, module auto-loading) looks for a
 * command only in the modules of those folders, so Send-SyslogMessage — a function of the Posh-SYSLOG gallery module
 * (src/network/devices/windows/modules/Posh-SYSLOG/4.1.5) — is "not recognized" on a machine
 * that no longer has the module there (every simulated Windows ships it, and the cases remove it).
 * ParameterBinderStrings.resx MissingMandatoryParameter "...missing mandatory parameters:{0}." with each name appended
 * after one space (CmdletParameterBinderController.cs). Parser.cs PipelineRule: after '|' only newlines are skipped, and
 * a ';' there is "An empty pipe element is not allowed."
 *
 * Measured before the change: Send-SyslogMessage was a built-in cmdlet known on every machine, PSModulePath was the
 * Windows PowerShell 5.1 one, Get-Command -Module Posh-SYSLOG listed nothing, the missing names were joined by ", ", a
 * ';' after '|' was skipped as if it were a newline, and an assignment did not continue a pipeline on the next line.
 * Discrimination (git stash push -u of everything but this probe and src/__tests__/support/poshSyslog.ts): 8 of 9 cases
 * fall. The case of a statement continued on the next line after '|' passes either way: it is the WITNESS that the
 * statement form already skipped newlines, which the assignment form now shares.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { PSInterpreter } from '@/powershell/interpreter/PSInterpreter';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let ps: (line: string) => Promise<string>;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  const pc = new WindowsPC('windows-pc', 'WIN-MOD', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
});

const REMOVE_MODULE = "Remove-Item 'C:\\Program Files\\PowerShell\\Modules\\Posh-SYSLOG' -Recurse";
const NOT_RECOGNIZED = "Send-SyslogMessage: The term 'Send-SyslogMessage' is not recognized as a name of a cmdlet, function, script file, or executable program.";

describe('a gallery module is found through $env:PSModulePath', () => {
  it('Send-SyslogMessage is not recognized once Posh-SYSLOG is removed', async () => {
    await ps(REMOVE_MODULE);
    expect(await ps('Send-SyslogMessage -Server 10.0.0.50 -Message x -Severity Error -Facility user')).toContain(NOT_RECOGNIZED);
  });

  it('a copy outside the module path stays unknown', async () => {
    await ps(REMOVE_MODULE);
    await ps("New-Item -ItemType Directory -Path 'C:\\Logiciels\\Posh-SYSLOG\\4.1.5' -Force | Out-Null");
    await ps("Set-Content -Path 'C:\\Logiciels\\Posh-SYSLOG\\4.1.5\\Posh-SYSLOG.psd1' -Value \"ModuleVersion = '4.1.5'\"");
    expect(await ps('Send-SyslogMessage -Server 10.0.0.50 -Message x -Severity Error -Facility user')).toContain(NOT_RECOGNIZED);
  });

  it('PSModulePath lists the PowerShell 7 folders before the Windows PowerShell ones', async () => {
    expect((await ps('$env:PSModulePath -split ";"')).split('\n')).toEqual([
      'C:\\Users\\Administrator\\Documents\\PowerShell\\Modules',
      'C:\\Program Files\\PowerShell\\Modules',
      'c:\\program files\\powershell\\7\\Modules',
      'C:\\Program Files\\WindowsPowerShell\\Modules',
      'C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules',
    ]);
  });

  it('Get-Command -Module lists the function with the version of the manifest', async () => {
    expect(await ps('Get-Command -Module Posh-SYSLOG')).toBe([
      '',
      'CommandType     Name                                               Version    Source',
      '-----------     ----                                               -------    ------',
      'Function        Send-SyslogMessage                                 4.1.5      Posh-SYSLOG',
      '',
    ].join('\n'));
  });
});

describe('the missing mandatory parameters are named one after the other', () => {
  it('for the module function', async () => {
    expect(await ps('Send-SyslogMessage -Server 10.0.0.50')).toBe(
      'Send-SyslogMessage: Cannot process command because of one or more missing mandatory parameters: Message Severity Facility.');
  });

  it('for a script function', () => {
    const interpreter = new PSInterpreter();
    expect(() => interpreter.execute('function f { param([Parameter(Mandatory)]$A, [Parameter(Mandatory)]$B) }; f'))
      .toThrow('Cannot process command because of one or more missing mandatory parameters: A B.');
  });
});

describe('the tail of a pipeline (Parser.cs PipelineRule)', () => {
  it("refuses ';' after '|' as an empty pipe element", () => {
    expect(() => new PSInterpreter().execute("'x' | ; 'y'")).toThrow('An empty pipe element is not allowed.');
  });

  it('lets an assignment continue its pipeline on the next line', () => {
    const interpreter = new PSInterpreter();
    interpreter.execute("$s = 'b','a' |\n  Sort-Object");
    expect(interpreter.getVariable('s')).toEqual(['a', 'b']);
  });

  it('lets a statement continue its pipeline on the next line (witness)', () => {
    const interpreter = new PSInterpreter();
    interpreter.execute("$t = $('b','a' |\n  Sort-Object)");
    expect(interpreter.getVariable('t')).toEqual(['a', 'b']);
  });
});
