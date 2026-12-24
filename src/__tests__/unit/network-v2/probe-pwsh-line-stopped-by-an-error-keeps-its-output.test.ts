/*
 * Probe: a PowerShell line stopped by a terminating error, or by exit, still shows what it had already written, and the
 * failures of Send-SyslogMessage are terminating.
 *
 * Authority: PowerShell v7.6.0 writes each object to the host as the pipeline produces it (ConsoleHost, Out-Default), so a
 * later throw cannot take it back; about_Try_Catch_Finally and about_Throw (official_docs, PowerShell 7.6). Posh-SYSLOG
 * 4.1.5: Send-SyslogMessage.ps1 connects with [System.Net.Sockets.TcpClient]::Connect in a try whose catch rethrows, so a
 * refused server reaches the caller as a MethodInvocationException; a parameter refused by the binder is a
 * ParameterBindingException.
 *
 * Measured before the change: `'one'; throw 'two'` showed only the error, `'one'; exit` printed [object Object] and left
 * the shell open, and try/catch around Send-SyslogMessage never reached its catch. Discrimination (this probe alone on the
 * parent tree): 5 of 7 cases fall. Two pass either way: the line that fails before writing (WITNESS that errors
 * are shown) and the unparsable line that does not repeat the previous output (NON-REGRESSION of the kept output).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { installPoshSyslog } from '@/__tests__/support/poshSyslog';

let sub: PowerShellSubShell;
const ps = async (line: string): Promise<string> => (await sub.processLine(line)).output.join('\n');

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  const pc = new WindowsPC('windows-pc', 'WIN-OUT', 0, 0);
  pc.setCurrentUser('Administrator');
  sub = PowerShellSubShell.create(pc).subShell;
});

describe('a line stopped half-way', () => {
  it('keeps what it wrote before a throw', async () => {
    const lines = (await ps("'one'; throw 'two'; 'three'")).split('\n').filter((line) => line !== '');
    expect(lines[0]).toBe('one');
    expect(lines.join('\n')).toContain('two');
    expect(lines.join('\n')).not.toMatch(/^three$/m);
  });

  it('keeps what it wrote before exit, and exit still ends the shell', async () => {
    const result = await sub.processLine("'one'; exit");
    expect(result.output.join('\n').trim()).toBe('one');
    expect(result.exit).toBe(true);
  });

  it('does not repeat the output of the previous line when a line cannot be parsed', async () => {
    await ps("'one'");
    expect(await ps("if (")).not.toContain('one');
    expect(await ps("'two' }")).not.toContain('one');
  });

  it('a line that fails before writing shows only its error', async () => {
    expect(await ps("throw 'two'")).toContain('two');
  });
});

describe('Send-SyslogMessage fails with terminating errors', () => {
  beforeEach(() => installPoshSyslog(ps));

  it('an unreachable server is caught', async () => {
    expect((await ps("try { Send-SyslogMessage -Server 192.0.2.1 -Transport TCP -Message m -Severity Error -Facility local0; 'sent' } catch { 'caught' }")).trim()).toBe('caught');
  });

  it('stops the statements that follow it in the try block, not the loop around it', async () => {
    expect((await ps("foreach ($n in 1..2) { try { Send-SyslogMessage -Server 192.0.2.1 -Transport TCP -Message m -Severity Error -Facility local0; 'sent' } catch { \"failed $n\" } }")).trim()).toBe('failed 1\nfailed 2');
  });

  it('an unknown severity is caught', async () => {
    expect((await ps("try { Send-SyslogMessage -Server 192.0.2.1 -Message m -Severity Zorglub -Facility local0 } catch { 'caught' }")).trim()).toBe('caught');
  });
});
