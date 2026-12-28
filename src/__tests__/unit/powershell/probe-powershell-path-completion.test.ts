/*
 * Probe: Tab completes a path in PowerShell the way PowerShell 7.6 does, wherever the caret is.
 *
 * Authority: PowerShell v7.6.0 CompletionCompleters.cs (CompleteFilename, NormalizeRelativePath, EscapeCharIfNeeded, UNC share
 * completion) and CompletionAnalysis.cs; PSReadLine v2.4.5 Completion.cs (the caret goes before the closing quote of a completed
 * directory, the text after the caret is kept).
 *
 * Measured on the parent commit 5ff06267a: `sr` became `src\` without its `.\`, `~` and `$env:` stayed unexpanded, the caret went to
 * the end of the line (the next Tab then left the folder), the text after the caret was completed instead, no share was named and
 * the grey suggestion asked the network. Discrimination: 7 of 9 cases fall. Pass either way: the WITNESS (a full path without a
 * blank) and the path quoted from the start (NON-REGRESSION).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { SubShellCompletionControllers, driveSubShellTab } from '@/terminal/completion/subShellTab';

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];

let pc: WindowsPC;
let shell: Shell;

const run = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');

function press(line: string, times = 1, caret = line.length): { line: string; caret: number } {
  let buffer = line;
  let position = caret;
  const controllers = new SubShellCompletionControllers();
  const host = {
    readBuffer: () => buffer,
    applyTab: (input: string, _suggestions: readonly string[] | null, at?: number) => { buffer = input; position = at ?? input.length; },
    caret: () => position,
  };
  for (let i = 0; i < times; i += 1) driveSubShellTab(shell, host, controllers, false);
  return { line: buffer, caret: position };
}

const tab = (line: string, times = 1): string => press(line, times).line;

beforeEach(async () => {
  pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.setCurrentUser('Administrator');
  shell = PowerShellSubShell.create(pc).subShell;
  await run('mkdir C:\\lab\\src\\sub, "C:\\lab\\My Folder\\In Side" | Out-Null; Set-Content C:\\lab\\src\\one.txt 1; cd C:\\lab');
});

describe('a path is completed as PowerShell writes it', () => {
  it('WITNESS: a full path without a blank', () => {
    expect(tab('cd C:\\lab\\sr')).toBe('cd C:\\lab\\src\\');
  });

  it('a relative name gets .\\, and a name with a blank is quoted', () => {
    expect(tab('cd sr')).toBe('cd .\\src\\');
    expect(tab('cd My')).toBe("cd '.\\My Folder\\'");
  });

  it('goes on inside a quoted path, from one folder to the next', () => {
    expect(tab("cd '.\\My Folder\\'")).toBe("cd '.\\My Folder\\In Side\\'");
    expect(tab("cd '.\\My Folder\\I")).toBe("cd '.\\My Folder\\In Side\\'");
    expect(tab('cd "C:\\Program Files\\Power')).toBe('cd "C:\\Program Files\\PowerShell\\"');
  });

  it('expands ~ and the variables of the path', () => {
    expect(tab('cd ~\\Docu')).toBe('cd C:\\Users\\Administrator\\Documents\\');
    expect(tab('cd $env:USERPROFILE\\Docu')).toBe('cd C:\\Users\\Administrator\\Documents\\');
  });

  it('completes the arguments of Copy-Item, by position and by name', () => {
    expect(tab('Copy-Item .\\src\\o')).toBe('Copy-Item .\\src\\one.txt');
    expect(tab('Copy-Item -Recurse sr')).toBe('Copy-Item -Recurse .\\src\\');
    expect(tab('Copy-Item .\\src -Destination My')).toBe("Copy-Item .\\src -Destination '.\\My Folder\\'");
  });
});

describe('the caret', () => {
  it('keeps the text that follows it', () => {
    const line = 'Copy-Item .\\sr C:\\dest';
    expect(press(line, 1, 'Copy-Item .\\sr'.length)).toEqual({ line: 'Copy-Item .\\src\\ C:\\dest', caret: 'Copy-Item .\\src\\'.length });
  });
});

describe('one press after the other', () => {
  it('leaves the caret before the closing quote, so typing goes on inside the folder', () => {
    const folder = press('cd My');
    expect(folder).toEqual({ line: "cd '.\\My Folder\\'", caret: "cd '.\\My Folder\\".length });
    const typed = `${folder.line.slice(0, folder.caret)}In${folder.line.slice(folder.caret)}`;
    expect(press(typed, 1, folder.caret + 2).line).toBe("cd '.\\My Folder\\In Side\\'");
  });
});

describe('a network path', () => {
  let framesOut: () => number;

  beforeEach(async () => {
    const server = new WindowsServer('SRV');
    const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
    [server, pc].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    pc.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    server.setCurrentUser('Administrator');
    const remote = PowerShellSubShell.create(server).subShell;
    await remote.processLine('mkdir C:\\Compta\\Factures | Out-Null; New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Everyone');
    await run('net use \\\\10.0.0.1\\IPC$ /user:Administrator admin');
    framesOut = () => pc.getPorts()[0].getCounters().framesOut;
  });

  it('names the shares of the server, asked over the wire', () => {
    const before = framesOut();
    expect(tab('cd \\\\10.0.0.1\\Com')).toBe('cd \\\\10.0.0.1\\Compta\\');
    expect(framesOut()).toBeGreaterThan(before);
  });

  it('the grey suggestion never puts a frame on the wire', () => {
    const before = framesOut();
    shell.getGhostCompletions?.('cd \\\\10.0.0.1\\Com');
    shell.getGhostCompletions?.('cd \\\\10.0.0.1\\Compta\\F');
    expect(framesOut()).toBe(before);
    expect(shell.getGhostCompletions?.('cd C:\\lab\\sr')).toContain('C:\\lab\\src\\');
  });
});
