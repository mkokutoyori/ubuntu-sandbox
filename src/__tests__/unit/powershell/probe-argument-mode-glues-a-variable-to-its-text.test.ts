/**
 * In argument mode a variable followed at once by other characters is one expandable-string argument, and a native program receives
 * its arguments in the order and with the boundaries typed.
 * AUTHORITY: PowerShell v7.6.0, src/System.Management.Automation/engine/parser/tokenizer.cs ScanVariable (lines 2975 and 3137): in
 * command mode, a variable name followed by a character that does not force a new token (CharTraits.cs: whitespace, newline, & ( ) , ;
 * { | }) and is not '.', '[' or '=' is rescanned as one generic token, which Parser.cs GetSingleCommandArgument turns into an
 * ExpandableStringExpressionAst. The about_Parsing page could not be reached from this environment.
 * Discriminated with git stash on src/powershell: 3 of the 5 cases fall. Before: `$HOME\.ssh\id` became two arguments; `$a+2` two;
 * `ssh-keygen -N 'deux mots'` reached the program through the shim's named-then-positional rebuild, which lost `-N`'s value and made
 * it ask for a passphrase. Pass either way: the WITNESS (the same path in double quotes) and two non-regressions, member access
 * `$s.Length` and index `$a[1]`, which stay expressions.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => { EquipmentRegistry.resetInstance(); });

const shell = () => {
  const pc = new WindowsPC('windows-pc', 'W', 0, 0);
  const sub = PowerShellSubShell.create(pc as never, { initialCwd: pc.getEnvVars().get('USERPROFILE') }).subShell;
  return async (line: string): Promise<string> => (await sub.processLine(line)).output.join('\n');
};

describe('argument mode glues a variable to the characters that touch it', () => {
  it('WITNESS: the path in double quotes is one string', async () => {
    expect(await shell()('Write-Output "$HOME\\.ssh\\id"')).toBe('C:\\Users\\User\\.ssh\\id');
  });

  it('$HOME\\.ssh\\id is one argument', async () => {
    expect(await shell()('Write-Output $HOME\\.ssh\\id')).toBe('C:\\Users\\User\\.ssh\\id');
  });

  it('$a+2 is the string 4+2', async () => {
    const ps = shell();
    await ps('$a = 4');
    expect(await ps('Write-Output $a+2')).toBe('4+2');
  });

  it('member access and indexing stay expressions', async () => {
    const ps = shell();
    await ps("$s = 'abc'; $t = @(1, 2)");
    expect(await ps('Write-Output $s.Length')).toBe('3');
    expect(await ps('Write-Output $t[1]')).toBe('2');
  });
});

describe('a native program receives the arguments as typed', () => {
  it("ssh-keygen -N 'deux mots' takes the passphrase and asks nothing", async () => {
    const ps = shell();
    const out = await ps("ssh-keygen -q -N 'deux mots' -f cle");
    expect(out).not.toMatch(/Enter passphrase/);
    expect(await ps('Test-Path cle.pub')).toBe('True');
  });
});
