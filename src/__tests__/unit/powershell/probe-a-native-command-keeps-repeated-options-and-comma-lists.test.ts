/*
 * The arguments PowerShell 7 gives a native program. Measured before: `ssh -o A=1 -o B=2 host` ran `ssh -o B=2 -o B=2 host`, each
 * option being kept in a table of parameters, and `a,b` reached the program as two words.
 * Authority: PowerShell v7.4.0, engine/NativeCommandParameterBinder.cs (AppendOneNativeArgument: the text of a comma list is cut at
 * its spaces and passed as written, an array held by a variable gives one argument per element).
 * Before the change 3 of the 5 cases fail. Passing either way: the array of a variable and the single option (witnesses).
 */
import { describe, it, expect } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

async function typed(...lines: string[]): Promise<string> {
  const pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.powerOn();
  const { subShell } = PowerShellSubShell.create(pc);
  let last = '';
  for (const line of lines) last = (await subShell.processLine(line)).output.join('\n').trimEnd();
  return last;
}

describe('the arguments of a native command', () => {
  it('an option given twice keeps both values', async () => {
    expect(await typed('cmd /c echo -o A=1 -o B=2 fin')).toBe('-o A=1 -o B=2 fin');
  });

  it('a comma list is passed as it is written', async () => {
    expect(await typed('cmd /c echo -J x@y,z@t a,b')).toBe('-J x@y,z@t a,b');
  });

  it('an array of a variable gives one argument per element', async () => {
    expect(await typed('$l = "a","b"', 'cmd /c echo $l fin')).toBe('a b fin');
  });

  it('a single option is unchanged', async () => {
    expect(await typed('cmd /c echo -o A=1 fin')).toBe('-o A=1 fin');
  });

  it('a literal list is cut at its spaces, quotes included, so a list of names with spaces is quoted as a whole', async () => {
    expect(await typed('auditpol /get /category:"Logon/Logoff","Object Access"')).toBe('The category was not found.');
    expect(await typed("auditpol /get '/category:Logon/Logoff,Object Access'")).toMatch(/^Object Access$/m);
  });
});
