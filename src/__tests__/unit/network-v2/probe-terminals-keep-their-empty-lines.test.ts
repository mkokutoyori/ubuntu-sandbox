/*
 * The terminals drew everything packed: an empty line had no height in the page (measured by
 * e2e/terminal-shows-empty-lines.spec.ts), and several sessions never recorded the empty lines a real machine prints.
 *
 * cmd.exe is closed; ReactOS base/shell/cmd/cmd.c (ReadLine) writes "\n" before every prompt except after `cls`, and
 * base/applications/network/ipconfig/lang/en-US.rc writes "\n... IP Configuration\n\n" then "\nEthernet Adapter X:\n\n".
 * PowerShell v7.6.0 FormatAndOutput/common/BaseOutputtingCommand.cs (ProcessFormatStart, ProcessFormatEnd) writes an empty
 * line before and after a formatted object, a DateTime being one (DotNetTypes_format_ps1xml.cs). An ssh login shows the
 * server's message as it is.
 *
 * Measured against the parent tree: 5 of 6 cases fall before the fix. Passing either way: "PowerShell puts no empty line
 * before its prompt" is non-regression.
 */
import { describe, it, expect } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { greetingLinesOf } from '@/terminal/ssh/loginGreeting';

const ENTER = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false } as KeyEvent;

async function typed(...commands: string[]): Promise<string[]> {
  const session = new WindowsTerminalSession('t1', new WindowsPC('windows-pc', 'PC1'));
  for (const command of commands) {
    if (session.currentInputMode.type === 'interactive-text') session.setInputBuf(command);
    else session.setInput(command);
    session.handleKey(ENTER);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  return session.lines.flatMap(({ text, promptText, followsEmptyLine }) => [...(followsEmptyLine ? [''] : []), `${promptText ?? ''}${text}`]);
}

describe('the terminals keep the empty lines of the real ones', () => {
  it('cmd leaves an empty line before each prompt but the first', async () => {
    expect(await typed('cd \\', 'echo hi', '', 'echo x')).toEqual([
      'C:\\Users\\User>cd \\', '', 'C:\\>echo hi', 'hi', '', 'C:\\>', '', 'C:\\>echo x', 'x',
    ]);
  });

  it('cmd starts at the top after cls', async () => {
    expect(await typed('cd \\', 'cls', 'echo x')).toEqual(['C:\\>echo x', 'x']);
  });

  it('PowerShell puts no empty line before its prompt', async () => {
    const lines = await typed('cd \\', 'powershell', '1+1', '2+2');
    expect(lines.slice(lines.indexOf('PS C:\\> 1+1'))).toEqual(['PS C:\\> 1+1', '2', 'PS C:\\> 2+2', '4']);
  });

  it('PowerShell shows a date between two empty lines', async () => {
    const lines = await typed('cd \\', 'powershell', 'Get-Date');
    const shown = lines.slice(lines.indexOf('PS C:\\> Get-Date') + 1);
    expect(shown).toHaveLength(3);
    expect([shown[0], shown[2]]).toEqual(['', '']);
    expect(shown[1]).toMatch(/^\w+, \w+ \d+, \d{4} \d+:\d\d:\d\d [AP]M$/);
  });

  it('ipconfig keeps its empty lines', async () => {
    const pc = new WindowsPC('windows-pc', 'PC1');
    const out = await pc.executeCommand('ipconfig');
    expect(out).toMatch(/^\nWindows IP Configuration\n\n\nEthernet adapter [^\n]+:\n\n {3}Connection-specific/);
    expect(out).not.toMatch(/\n$/);
  });

  it('the login message of an ssh server is shown as it was sent', () => {
    expect(greetingLinesOf({ initialMotd: () => 'Welcome\n\n * Help\n\n' })).toEqual(['Welcome', '', ' * Help', '']);
    expect(greetingLinesOf({ initialMotd: () => null })).toEqual([]);
  });
});
