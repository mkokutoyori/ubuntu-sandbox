/*
 * The Tab key after `2>`, `>`, `|`, `;`… Completion took everything since the last space as the word, so `2>/dev/nu` was looked up as a
 * file of that name and `| gre` listed files where bash lists commands. Every expected answer was typed in a real interactive bash 5.2.21
 * (a pty, --norc): the same lines, the same files in the directory.
 *
 * Discrimination: on the code before the fix 18 of the 22 cases fall. The ones that pass either way are the WITNESSES: a redirection followed
 * by a space, a plain argument after a redirection, an address-like word that completes nothing, and the whole terminal on a plain word.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const key = (name: string) => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });

describe('Tab after a shell operator', () => {
  let pc: LinuxPC;
  let shell: LinuxShellSession;
  const typed = (line: string): string[] => pc.getCompletionsForSession(line, shell);

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    shell = pc.openShellSession();
    await pc.executeCommandInSession('mkdir -p /tmp/w/dir1; cd /tmp/w; touch file1 grape.txt', shell);
  });

  it.each([
    ['find / -perm -4000 -type f 2>/dev/nu', ['2>/dev/null']],
    ['ls 2>fi', ['2>file1']], ['ls >fi', ['>file1']], ['ls >>fi', ['>>file1']], ['ls &>fi', ['&>file1']], ['cat <fi', ['<file1']],
    ['ls 2>&fi', ['2>&file1']], ['ls >|fi', ['>|file1']], ['>fi', ['>file1']], ['ls 2>', ['2>dir1/', '2>file1', '2>grape.txt']],
    ['sudo cat 2>fi', ['2>file1']], ['dd of=fi', ['of=file1']], ['X=/dev:/et', ['X=/dev:/etc/']], ['echo 2>$HOM', ['2>$HOME']],
    ['ls 2> fi', ['file1']], ['cat 2>/dev/null fi', ['file1']], ['cat a@fi', []],
  ])('%j proposes %j', (line, expected) => {
    expect(typed(line)).toEqual(expected);
  });

  it.each([['ls | gre', ''], ['ls |gre', '|'], ['echo $(gre', '$(']])('%j proposes commands, not files', (line, kept) => {
    expect(typed(line)).toContain(`${kept}grep`);
    expect(typed(line.replace(/gre$/, 'grap'))).not.toContain(`${kept}grape.txt`);
  });

  it.each([['find / -type f 2>/dev/nu', 'find / -type f 2>/dev/null'], ['cat /etc/hostn', 'cat /etc/hostname']])('the terminal turns %j into %j', (line, completed) => {
    const terminal = new LinuxTerminalSession('T', pc);
    terminal.setInput(line);
    terminal.handleKey(key('Tab') as never);
    expect(terminal.input.trimEnd()).toBe(completed);
  });
});
