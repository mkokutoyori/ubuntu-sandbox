/**
 * Probe: a pipeline that produces one object hands that object, not a one-element Object[].
 *
 * References (rule 8): PowerShell v7.6.0. Compiler.cs CaptureStatementResultsHelper: a pure expression
 * (PipelineAst.GetPureExpression) is compiled as the expression itself, any other pipeline is captured into a list
 * and goes through MiscOps.cs PipelineOps.PipelineResult (0 results → AutomationNull, 1 → the item, more → object[]);
 * VisitParenExpression and VisitSubExpression capture the same way. Binders.cs (PSGetMemberBinder): a missing Count or
 * Length member is 1 for any object and 0 for $null outside strict mode. Binders.cs CannotIndexTarget and ArrayOps.cs
 * GetNonIndexable: $x[0] and $x[-1] of an object that cannot be indexed are $x, any other index is $null.
 *
 * Measured before the change: every single result of a command stayed a one-element array ($i = 5 | Sort-Object gave
 * System.Object[]), an empty filter left an empty array that was not $null, 'abc'.Count, $null.Count and (5).Length
 * printed nothing, a record answered its key count as Count, $h.Clone() was not a method, and $o[0] of a single
 * record looked up a key named 0 ((5)[0] was $null), the body of @(...) split its comma list before the pipe
 * (@('b','a' | Sort-Object) sorted 'a' alone) and dropped the record 2>&1 merged. 16 of the 27 cases fall on the
 * previous commit (git stash push -u of everything but this probe). Pass either way: the two-service
 * array, the unary-comma array and @(...) (witnesses that an array stays an array), the four rendering cases (the
 * one-element array rendered like its element before, they guard the unified rendering), $s.Count of one service
 * (1 from the array length before), the hashtable key count, $sv[1] and $e[0] of an event (key lookup and array
 * index before).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let shell: PowerShellSubShell;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  const pc = new WindowsPC('windows-pc', 'WIN-ONE');
  pc.setCurrentUser('Administrator');
  shell = PowerShellSubShell.create(pc).subShell;
});

async function run(line: string): Promise<string> {
  const result = await shell.processLine(line);
  return result.output.join('\n');
}

describe('a pipeline that produces one object hands the object (PipelineOps.PipelineResult)', () => {
  it('assigns the single Int32 Sort-Object passes on, not an Object[]', async () => {
    expect((await run('$i = 5 | Sort-Object; $i.GetType().FullName')).trim()).toBe('System.Int32');
  });

  it('assigns the one service Get-Service returns, which is not an array', async () => {
    expect((await run('$s = Get-Service -Name Dnscache; $s -is [array]')).trim()).toBe('False');
  });

  it('hands the one service of a parenthesised command, which is not an array', async () => {
    expect((await run('(Get-Service -Name Dnscache) -is [array]')).trim()).toBe('False');
  });

  it('assigns the one event of Get-WinEvent -MaxEvents 1, which is not an array', async () => {
    expect((await run('$e = Get-WinEvent -LogName System -MaxEvents 1; $e -is [array]')).trim()).toBe('False');
  });

  it('assigns the one file Get-ChildItem lists, which is not an array', async () => {
    expect((await run('$f = Get-ChildItem C:\\Windows\\win.ini; $f -is [array]')).trim()).toBe('False');
  });

  it('assigns $null when the pipeline produces nothing', async () => {
    expect((await run("$n = Get-Service -Name Dnscache | Where-Object { $_.Name -eq 'nope' }; $null -eq $n")).trim()).toBe('True');
  });

  it('keeps an array of two services (witness)', async () => {
    expect((await run('$x = Get-Service -Name Dnscache, Spooler; $x -is [array]; $x.Count')).split('\n').map(line => line.trim())).toEqual(['True', '2']);
  });

  it('keeps the one-element array a pure expression builds with the unary comma (witness)', async () => {
    expect((await run('$y = ,5; $y -is [array]; $y.Count')).split('\n').map(line => line.trim())).toEqual(['True', '1']);
  });

  it('keeps the array @(...) builds around one result (witness)', async () => {
    expect((await run('$z = @(Get-Service -Name Dnscache); $z -is [array]; $z.Count')).split('\n').map(line => line.trim())).toEqual(['True', '1']);
  });

  it.each([
    ['Get-WinEvent -LogName System -MaxEvents 1'],
    ['Get-Service -Name Dnscache'],
    ['Get-ChildItem C:\\Windows\\win.ini'],
    ['Get-Process -Id 4'],
  ])('renders the variable that holds the result of %s like the command itself', async command => {
    const direct = await run(command);
    const held = await run(`$held = ${command}; $held`);
    expect(direct.trim()).not.toBe('');
    expect(held).toBe(direct);
  });
});

describe('Count and Length of an object that does not declare them (PSGetMemberBinder)', () => {
  it("answers 1 for 'abc'.Count", async () => {
    expect((await run("'abc'.Count")).trim()).toBe('1');
  });

  it('answers 0 for $null.Count', async () => {
    expect((await run('$null.Count')).trim()).toBe('0');
  });

  it('answers 1 for (5).Length', async () => {
    expect((await run('(5).Length')).trim()).toBe('1');
  });

  it('answers 1 for the Count of one service', async () => {
    expect((await run('$s = Get-Service -Name Dnscache; $s.Count')).trim()).toBe('1');
  });

  it('answers 1 for the Count of a [pscustomobject] of two properties', async () => {
    expect((await run('$m = [pscustomobject]@{A=1;B=2}; $m.Count')).trim()).toBe('1');
  });

  it('keeps the key count of a hashtable (witness)', async () => {
    expect((await run('$h = @{A=1;B=2;C=3}; $h.Count')).trim()).toBe('3');
  });

  it('copies a hashtable with Clone(), which keeps its key count', async () => {
    expect((await run('$h = @{A=1;B=2;C=3}; $h.Clone().Count')).trim()).toBe('3');
  });
});

describe('indexing an object that cannot be indexed (ArrayOps.GetNonIndexable)', () => {
  it('answers the object itself for [0]', async () => {
    expect((await run("$sv = [pscustomobject]@{Name='a'}; $sv[0].Name")).trim()).toBe('a');
  });

  it('answers the object itself for [-1]', async () => {
    expect((await run("$sv = [pscustomobject]@{Name='a'}; $sv[-1].Name")).trim()).toBe('a');
  });

  it('answers $null for any other index', async () => {
    expect((await run("$sv = [pscustomobject]@{Name='a'}; $null -eq $sv[1]")).trim()).toBe('True');
  });

  it('answers the scalar itself for (5)[0]', async () => {
    expect((await run('(5)[0]')).trim()).toBe('5');
  });

  it('answers the event itself for $e[0] of a single event', async () => {
    expect((await run('$e = Get-WinEvent -LogName System -MaxEvents 1; $e[0].RecordId -eq $e.RecordId')).trim()).toBe('True');
  });
});

describe('the body of @(...) is a statement list (Compiler.cs VisitArrayExpression)', () => {
  it('binds the comma tighter than the pipe, as in any statement', async () => {
    expect((await run("$r = @('b', 'a' | Sort-Object); $r -join ','")).trim()).toBe('a,b');
  });

  it('keeps a record 2>&1 merges into the success stream where it was written', async () => {
    const lines = (await run("$r = @(& { 'a'; Write-Error 'e'; 'b' } 2>&1); $r.Count; $r[1] -is [System.Management.Automation.ErrorRecord]; $r[2]")).split('\n').map(line => line.trim());
    expect(lines).toEqual(['3', 'True', 'b']);
  });
});
